import { createHmac } from 'node:crypto';
import { addDecimals, subtractDecimals } from '../../core/decimal.js';
import { OpenBrokerError } from '../../core/errors.js';
import { requestJson } from '../../core/http.js';
import type {
  Account,
  Balance,
  Connector,
  ConnectorContext,
  ConnectorMetadata,
  ConnectRequest,
  ConnectResponse,
  Credentials,
  Position,
  Transaction,
  TransactionQuery,
  TransactionStatus,
} from '../../core/types.js';
import {
  asArray,
  inRange,
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'INDODAX';
const BASE_URL = 'https://api.indodax.com';

type IndodaxCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): IndodaxCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Indodax credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function indodaxGet<T>(
  http: ConnectorContext['http'],
  credentials: IndodaxCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const params: Record<string, string> = { ...query, timestamp: String(now.getTime()), recvWindow: '5000' };
  const queryString = Object.keys(params)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key] ?? '')}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}`,
      headers: { Accept: 'application/json', 'X-APIKEY': credentials.apiKey, Sign: signature },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function parseIndodaxTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return optionalIsoTimestamp(BROKER_ID, `${trimmed.replace(' ', 'T')}+07:00`, 'date');
  }
  return optionalIsoTimestamp(BROKER_ID, trimmed, 'date');
}

function mapTransferStatus(raw: unknown): TransactionStatus {
  const text = (optionalString(raw) ?? '').toLowerCase();
  if (text === 'success' || text === 'completed') return 'settled';
  if (text === 'failed' || text === 'cancelled' || text === 'rejected') return 'cancelled';
  if (text === 'pending' || text === 'processing') return 'pending';
  return 'unknown';
}

/** Indodax Trade API v2 connector, read only. Keys can be created self-serve with the Reading (View Only) permission. */
export class IndodaxConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Indodax',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://github.com/btcid/indodax-official-api-docs',
    icon: 'assets/icons/INDODAX.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Indodax uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await indodaxGet(request.http, credentials, '/api/v2/account', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'indodax-main', brokerId: BROKER_ID, name: 'Indodax account', type: 'crypto', currency: 'IDR', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await indodaxGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/api/v2/account',
      { omitZeroBalances: 'false' },
      context.clock(),
    );
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of asArray(data?.balances) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.asset, 'balance.asset').toUpperCase();
      const free = optionalDecimalValue(raw.free) ?? '0';
      const locked = optionalDecimalValue(raw.locked) ?? '0';
      if (free === '0' && locked === '0') continue;
      const cash = addDecimals(free, locked);
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: free,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of reported free and locked balances.',
          buyingPower: 'Reported free balance.',
          marketValue: 'Indodax balances do not include a market value.',
          totalValue: 'Equal to the wallet balance.',
        }),
      });
    }
    return output;
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const rangeParams: Record<string, string> = { limit: String(Math.min(limit, 100)) };
    if (range.fromMs !== null) rangeParams.startTime = String(range.fromMs);
    if (range.toMs !== null) rangeParams.endTime = String(range.toMs);
    const output: Transaction[] = [];

    const deposits = asArray(
      await indodaxGet<unknown>(context.http, credentials, '/api/v2/capital/deposit/hisrec', rangeParams, context.clock()),
    );
    for (const raw of deposits as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = parseIndodaxTime(raw.insertTime);
      if (id === null || tradeDate === null) continue;
      const amount = optionalDecimalValue(raw.amount);
      output.push({
        id: `indodax-d-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: mapTransferStatus(raw.depositStatus),
        symbol: null,
        name: optionalString(raw.network),
        currency: (optionalString(raw.coin) ?? 'UNKNOWN').toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Indodax deposit${optionalString(raw.network) ? ` (${optionalString(raw.network)})` : ''}`,
        fieldNotes: notes({
          symbol: 'Indodax deposit history has no trading symbol.',
          amount: 'Deposits are positive.',
          fee: 'Indodax deposit history does not report a fee.',
          settlementDate: 'Indodax deposit history does not report a settlement date.',
        }),
      });
    }

    const withdraws = asArray(
      await indodaxGet<unknown>(context.http, credentials, '/api/v2/capital/withdraw/history', rangeParams, context.clock()),
    );
    for (const raw of withdraws as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = parseIndodaxTime(raw.applyTime);
      if (id === null || tradeDate === null) continue;
      const amount = optionalDecimalValue(raw.amount);
      output.push({
        id: `indodax-w-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapTransferStatus(raw.withdrawStatus),
        symbol: null,
        name: optionalString(raw.network),
        currency: (optionalString(raw.coin) ?? 'UNKNOWN').toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount: amount === null ? null : subtractDecimals('0', amount),
        fee: optionalDecimalValue(raw.transactionFee),
        tradeDate,
        settlementDate: null,
        description: `Indodax withdrawal${optionalString(raw.network) ? ` (${optionalString(raw.network)})` : ''}`,
        fieldNotes: notes({
          symbol: 'Indodax withdrawal history has no trading symbol.',
          amount: 'Withdrawals are negative.',
          fee: 'Reported transactionFee.',
          settlementDate: 'Indodax withdrawal history does not report a settlement date.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Indodax API keys are deleted by the user on the Indodax Trade API page.
  }
}
