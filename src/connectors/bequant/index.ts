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

const BROKER_ID = 'BEQUANT';
const BASE_URL = 'https://api.bequant.io/api/3';

type BequantCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): BequantCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Bequant credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

function basicHeader(credentials: BequantCredentials): string {
  return `Basic ${Buffer.from(`${credentials.apiKey}:${credentials.apiSecret}`).toString('base64')}`;
}

async function bequantGet<T>(
  http: ConnectorContext['http'],
  credentials: BequantCredentials,
  path: string,
  query: Record<string, string> = {},
): Promise<T> {
  const search = new URLSearchParams(query).toString();
  const authorization = basicHeader(credentials);
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${search.length > 0 ? `?${search}` : ''}`,
      headers: { Authorization: authorization },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, authorization],
  );
}

function mapStatus(raw: unknown): TransactionStatus {
  const text = (optionalString(raw) ?? '').toUpperCase();
  if (text === 'SUCCESS') return 'settled';
  if (text === 'FAILED' || text === 'ROLLED_BACK') return 'cancelled';
  if (text === 'CREATED' || text === 'PENDING') return 'pending';
  return 'unknown';
}

function mapType(raw: unknown): TransactionType {
  const text = (optionalString(raw) ?? '').toUpperCase();
  if (text === 'DEPOSIT') return 'deposit';
  if (text === 'WITHDRAW') return 'withdrawal';
  if (text === 'TRANSFER') return 'transfer';
  return 'other';
}

/** Bequant REST API v3 connector, read only. Key rights are selected per key; read rights cover balances and history. */
export class BequantConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Bequant',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.bequant.io/',
    icon: 'assets/icons/BEQUANT.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Bequant uses an API key and secret with Basic authentication.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await bequantGet(request.http, credentials, '/spot/balance');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'bequant-main', brokerId: BROKER_ID, name: 'Bequant account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const merged = new Map<string, { cash: string; buyingPower: string }>();
    let firstError: unknown = null;
    let succeeded = 0;
    for (const path of ['/spot/balance', '/wallet/balance', '/futures/balance']) {
      try {
        const rows = asArray(await bequantGet<unknown>(context.http, credentials, path));
        succeeded += 1;
        for (const raw of rows as Array<Record<string, unknown>>) {
          if (raw === null || typeof raw !== 'object') continue;
          const currency = requireString(BROKER_ID, raw.currency, 'balance.currency').toUpperCase();
          const available = optionalDecimalValue(raw.available) ?? '0';
          const reserved = optionalDecimalValue(raw.reserved) ?? '0';
          const marginReserved = optionalDecimalValue(raw.reserved_margin) ?? '0';
          const totalReserved = addDecimals(reserved, marginReserved);
          if (available === '0' && totalReserved === '0') continue;
          const current = merged.get(currency);
          merged.set(currency, {
            cash: addDecimals(current?.cash ?? '0', addDecimals(available, totalReserved)),
            buyingPower: addDecimals(current?.buyingPower ?? '0', available),
          });
        }
      } catch (error) {
        if (firstError === null) firstError = error;
      }
    }
    if (succeeded === 0 && firstError !== null) throw firstError;
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const [currency, values] of merged) {
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: values.cash,
        buyingPower: values.buyingPower,
        marketValue: null,
        totalValue: values.cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of spot, wallet and futures available and reserved balances for the currency.',
          buyingPower: 'Sum of available balances across spot, wallet and futures accounts.',
          marketValue: 'Bequant balances do not include a market value.',
          totalValue: 'Equal to the combined balance.',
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
    const params: Record<string, string> = {
      limit: String(Math.min(limit, 100)),
      offset: '0',
      sort: 'desc',
    };
    if (range.fromMs !== null) params.from = new Date(range.fromMs).toISOString();
    if (range.toMs !== null) params.till = new Date(range.toMs).toISOString();
    const data = await bequantGet<unknown>(context.http, credentials, '/wallet/transactions', params);
    const rows = Array.isArray(data) ? data : asArray((data as Record<string, unknown> | null)?.data);
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.created_at, 'transaction.created_at');
      if (id === null || tradeDate === null) continue;
      const native = raw.native !== null && typeof raw.native === 'object' ? (raw.native as Record<string, unknown>) : {};
      const currency = (optionalString(native.currency) ?? optionalString(raw.currency) ?? 'UNKNOWN').toUpperCase();
      const amount = optionalDecimalValue(native.amount) ?? optionalDecimalValue(raw.amount);
      const fee = optionalDecimalValue(native.fee) ?? optionalDecimalValue(raw.fee);
      const type = mapType(raw.type);
      const signedAmount = amount === null ? null : type === 'withdrawal' ? subtractDecimals('0', amount) : amount;
      output.push({
        id: `bequant-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: mapStatus(raw.status),
        symbol: null,
        name: optionalString(raw.subtype),
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: signedAmount,
        fee,
        tradeDate,
        settlementDate: null,
        description: `Bequant ${optionalString(raw.type) ?? 'transaction'}${optionalString(raw.subtype) ? ` ${optionalString(raw.subtype)}` : ''}`,
        fieldNotes: notes({
          symbol: 'Bequant wallet transactions are deposits, withdrawals and transfers; no trading symbol is reported.',
          amount: 'Reported native amount; withdrawals are negative.',
          fee: 'Reported native fee.',
          settlementDate: 'Bequant wallet transactions do not report a settlement date.',
          currency: 'Reported native currency code.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Bequant API keys are deleted by the user on the Bequant API settings page.
  }
}
