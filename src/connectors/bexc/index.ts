import { createHmac } from 'node:crypto';
import { absDecimal, addDecimals, multiplyDecimals, subtractDecimals } from '../../core/decimal.js';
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
  firstString,
  inRange,
  isoFromUnix,
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BEXC';
const ORIGIN = 'https://api.bexc.io';
const API_PREFIX = '/api/v1';

type BexcCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): BexcCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'ByteExchange credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function bexcGet<T>(
  http: ConnectorContext['http'],
  credentials: BexcCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const search = new URLSearchParams(query).toString();
  const fullPath = `${API_PREFIX}${path}${search.length > 0 ? `?${search}` : ''}`;
  const timestamp = String(now.getTime());
  const signature = createHmac('sha256', credentials.apiSecret).update(`${timestamp}GET${fullPath}`).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${ORIGIN}${fullPath}`,
      headers: {
        'X-BEXC-API-KEY': credentials.apiKey,
        'X-BEXC-TIMESTAMP': timestamp,
        'X-BEXC-SIGNATURE': signature,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function rowsOf(value: unknown, keys: string[]): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of keys) {
      const candidate = record[key];
      if (Array.isArray(candidate)) return candidate;
      if (candidate !== null && typeof candidate === 'object') {
        return Object.entries(candidate as Record<string, unknown>).map(([name, item]) =>
          item !== null && typeof item === 'object' ? { currency: name, ...(item as Record<string, unknown>) } : { currency: name, amount: item },
        );
      }
    }
  }
  return [];
}

function dateFromAny(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return isoFromUnix(value, value > 1e11 ? 'ms' : 's');
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const num = Number(value);
    return isoFromUnix(num, num > 1e11 ? 'ms' : 's');
  }
  return optionalIsoTimestamp(BROKER_ID, value, 'timestamp');
}

function mapStatus(raw: unknown): TransactionStatus {
  const text = (optionalString(raw) ?? '').toLowerCase();
  if (text === 'filled' || text === 'closed' || text === 'done' || text === 'completed') return 'settled';
  if (text === 'canceled' || text === 'cancelled' || text === 'rejected' || text === 'expired') return 'cancelled';
  if (text === 'open' || text === 'new' || text === 'pending' || text === 'partially_filled') return 'pending';
  return 'settled';
}

/** ByteExchange (BEXC) REST API connector, read only. Keys can be created with the Read Only permission. */
export class BexcConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'ByteExchange',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://bexc.io/help/api-getting-started',
    icon: 'assets/icons/BEXC.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'ByteExchange uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await bexcGet(request.http, credentials, '/wallet/balances', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'bexc-main', brokerId: BROKER_ID, name: 'ByteExchange account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await bexcGet<unknown>(context.http, credentials, '/wallet/balances', {}, context.clock());
    const rows = rowsOf(data, ['balances', 'data']);
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = firstString(raw.currency, raw.asset, raw.code, raw.symbol)?.toUpperCase();
      if (currency === null || currency === undefined) continue;
      const available =
        optionalDecimalValue(raw.available) ??
        optionalDecimalValue(raw.free) ??
        optionalDecimalValue(raw.balance) ??
        optionalDecimalValue(raw.amount) ??
        '0';
      const locked =
        optionalDecimalValue(raw.locked) ??
        optionalDecimalValue(raw.frozen) ??
        optionalDecimalValue(raw.in_orders) ??
        optionalDecimalValue(raw.locked_amount) ??
        '0';
      if (available === '0' && locked === '0') continue;
      const cash = addDecimals(available, locked);
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: available,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of available and locked balances.',
          buyingPower: 'Reported available balance.',
          marketValue: 'ByteExchange balances do not include a market value.',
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
    const data = await bexcGet<unknown>(
      context.http,
      credentials,
      '/order/history',
      { limit: String(Math.min(limit, 100)) },
      context.clock(),
    );
    const rows = rowsOf(data, ['orders', 'items', 'trades', 'data']);
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = firstString(raw.order_id, raw.id, raw.trade_id);
      const tradeDate =
        dateFromAny(raw.filled_at) ??
        dateFromAny(raw.updated_at) ??
        dateFromAny(raw.created_at) ??
        dateFromAny(raw.timestamp) ??
        dateFromAny(raw.time);
      if (id === null || tradeDate === null) continue;
      const isBuy = (optionalString(raw.side) ?? '').toLowerCase() === 'buy';
      const quantity = absDecimal(
        optionalDecimalValue(raw.executed_quantity) ??
          optionalDecimalValue(raw.filled_quantity) ??
          optionalDecimalValue(raw.quantity) ??
          optionalDecimalValue(raw.qty) ??
          '0',
      );
      if (quantity === '0') continue;
      const price =
        optionalDecimalValue(raw.average_price) ??
        optionalDecimalValue(raw.avg_price) ??
        optionalDecimalValue(raw.price);
      const gross = price === null ? null : multiplyDecimals(price, quantity);
      const symbol = optionalString(raw.symbol) ?? 'UNKNOWN';
      const fee = optionalDecimalValue(raw.fee);
      output.push({
        id: `bexc-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: mapStatus(raw.status),
        symbol,
        name: symbol,
        currency: optionalString(raw.fee_currency)?.toUpperCase() ?? symbol.split('_')[1] ?? 'USDT',
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : isBuy ? subtractDecimals('0', absDecimal(gross)) : absDecimal(gross),
        fee: fee === null ? null : absDecimal(fee),
        tradeDate,
        settlementDate: null,
        description: `ByteExchange ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from side; buy is buy, sell is sell.',
          quantity: 'Uses executed or filled quantity when present, otherwise the order quantity.',
          amount: 'Derived as price × quantity; buys are negative and sells positive.',
          fee: 'Reported fee as an absolute value.',
          costBasis: 'ByteExchange order history does not report cost basis.',
          settlementDate: 'ByteExchange order history does not report a settlement date.',
          currency: 'Uses fee_currency when present, otherwise the quote part of the pair or USDT.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // ByteExchange API keys are deleted by the user on the ByteExchange API keys page.
  }
}
