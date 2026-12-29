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
  TransactionType,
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

const BROKER_ID = 'FOXBIT';
const BASE_URL = 'https://api.foxbit.com.br';

type FoxbitCredentials = { apiKey: string; apiSecret: string; currency: string | null };

function normalizeCredentials(input: Credentials): FoxbitCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Foxbit credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  const currency = optionalString(input.currency)?.trim().toLowerCase() ?? null;
  return { apiKey, apiSecret, currency };
}

async function foxbitGet<T>(
  http: ConnectorContext['http'],
  credentials: FoxbitCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const entries = Object.entries(query).filter(([, value]) => value !== undefined) as Array<[string, string]>;
  const rawQuery = entries.map(([key, value]) => `${key}=${value}`).join('&');
  const encodedQuery = entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  const timestamp = String(now.getTime());
  const prehash = `${timestamp}GET${path}${rawQuery}`;
  const signature = createHmac('sha256', credentials.apiSecret).update(prehash).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${encodedQuery.length > 0 ? `?${encodedQuery}` : ''}`,
      headers: {
        'X-FB-ACCESS-KEY': credentials.apiKey,
        'X-FB-ACCESS-TIMESTAMP': timestamp,
        'X-FB-ACCESS-SIGNATURE': signature,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function rowsOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data;
  }
  return [];
}

function mapType(reason: string | null): TransactionType {
  const text = (reason ?? '').toUpperCase();
  if (text.includes('DEPOSIT')) return 'deposit';
  if (text.includes('WITHDRAW')) return 'withdrawal';
  if (text.includes('TRADE') || text.includes('ORDER')) return 'other';
  if (text.includes('TRANSFER')) return 'transfer';
  if (text.includes('FEE')) return 'fee';
  return 'other';
}

/** Foxbit REST API v3 connector, read only. Self-serve API keys have separate read, trade, deposit and withdrawal permissions. */
export class FoxbitConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Foxbit',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.foxbit.com.br/rest/v3/',
    icon: 'assets/icons/FOXBIT.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Foxbit uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await foxbitGet(request.http, credentials, '/rest/v3/accounts', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'foxbit-main', brokerId: BROKER_ID, name: 'Foxbit account', type: 'crypto', currency: 'BRL', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = rowsOf(await foxbitGet<unknown>(context.http, credentials, '/rest/v3/accounts', {}, context.clock()));
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.currency_symbol, 'balance.currency_symbol').toUpperCase();
      const cash = optionalDecimalValue(raw.balance) ?? '0';
      const available = optionalDecimalValue(raw.balance_available) ?? '0';
      const locked = optionalDecimalValue(raw.balance_locked) ?? '0';
      if (cash === '0' && available === '0' && locked === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: cash === '0' ? addDecimals(available, locked) : cash,
        buyingPower: available,
        marketValue: null,
        totalValue: cash === '0' ? addDecimals(available, locked) : cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported total balance.',
          buyingPower: 'Reported balance_available (funds ready for trading or withdrawal).',
          marketValue: 'Foxbit accounts do not include a market value.',
          totalValue: 'Equal to the reported balance.',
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
    if (credentials.currency === null) return [];
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const params: Record<string, string> = {
      page_size: String(Math.min(limit, 100)),
      page: '1',
    };
    if (range.fromMs !== null) params.start_time = new Date(range.fromMs).toISOString();
    if (range.toMs !== null) params.end_time = new Date(range.toMs).toISOString();
    const path = `/rest/v3/accounts/${encodeURIComponent(credentials.currency)}/transactions`;
    const rows = rowsOf(await foxbitGet<unknown>(context.http, credentials, path, params, context.clock()));
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.uuid);
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.created_at, 'transaction.created_at');
      if (id === null || tradeDate === null) continue;
      const reason = optionalString(raw.reason_type);
      const type = mapType(reason);
      const amount = optionalDecimalValue(raw.amount);
      const signedAmount =
        amount === null
          ? null
          : type === 'withdrawal' || type === 'fee' || type === 'transfer'
            ? amount.startsWith('-')
              ? amount
              : subtractDecimals('0', amount)
            : amount;
      output.push({
        id: `foxbit-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: 'settled',
        symbol: null,
        name: reason,
        currency: (optionalString(raw.currency_symbol) ?? credentials.currency).toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount: signedAmount,
        fee: optionalDecimalValue(raw.fee),
        tradeDate,
        settlementDate: null,
        description: `Foxbit ${reason ?? 'account movement'}`,
        fieldNotes: notes({
          type: 'Mapped from reason_type; trades, deposits, withdrawals and transfers are reported as account movements.',
          symbol: 'Foxbit account transactions have no trading symbol.',
          amount: 'Outgoing movements are negative; incoming movements use the reported sign.',
          fee: 'Reported movement fee.',
          settlementDate: 'Foxbit account transactions do not report a settlement date.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Foxbit API keys are deleted by the user on the Foxbit API key page.
  }
}
