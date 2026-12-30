import { createHash, createHmac } from 'node:crypto';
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

const BROKER_ID = 'XBO';
const BASE_URL = 'https://api.xbo.com';

type XboCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): XboCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'XBO credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function xboGet<T>(
  http: ConnectorContext['http'],
  credentials: XboCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const entries = Object.entries(query);
  const queryString = entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  const timestamp = String(now.getTime());
  const contentHash = createHash('sha256').update('').digest('base64');
  const signatureString = `${timestamp}GET${path}${contentHash}`;
  const signature = createHmac('sha256', Buffer.from(credentials.apiSecret, 'base64')).update(signatureString, 'utf8').digest('base64');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${queryString.length > 0 ? `?${queryString}` : ''}`,
      headers: {
        'XBO-API-KEY': credentials.apiKey,
        'XBO-API-SIGN': signature,
        'XBO-API-TIMESTAMP': timestamp,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function rowsFrom(value: unknown, key: string): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') return asArray((value as Record<string, unknown>)[key]);
  return [];
}

function mapXboStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'completed') return 'settled';
  if (text === 'pending' || text === 'awaitingconfirmation' || text === 'processing') return 'pending';
  if (text === 'declined' || text === 'failed') return 'cancelled';
  return 'unknown';
}

function mapFiatType(value: unknown): TransactionType {
  const text = (optionalString(value) ?? '').toLowerCase();
  return text === 'deposit' ? 'deposit' : text === 'withdrawal' ? 'withdrawal' : 'other';
}

function mapCryptoType(value: unknown): TransactionType {
  const text = (optionalString(value) ?? '').toLowerCase();
  return text === 'receive' ? 'deposit' : text === 'send' ? 'withdrawal' : 'other';
}

/** XBO Client API connector, read only. API keys are created in the Client Area API Hub with Custom permissions; Read alone is enough for balances and history. */
export class XboConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'XBO',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.xbo.com/',
    icon: 'assets/icons/XBO.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'XBO uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await xboGet(request.http, credentials, '/v1/wallet/accounts', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'xbo-main', brokerId: BROKER_ID, name: 'XBO account', type: 'crypto', currency: 'USD', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = rowsFrom(await xboGet<unknown>(context.http, credentials, '/v1/wallet/accounts', {}, context.clock()), 'data');
    const now = context.clock().toISOString();
    const merged = new Map<string, { cash: string; available: string }>();
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.currency, 'wallet.currency').toUpperCase();
      const total = optionalDecimalValue(raw.totalBalance) ?? '0';
      const available = optionalDecimalValue(raw.availableBalance) ?? '0';
      if (total === '0' && available === '0') continue;
      const current = merged.get(currency);
      merged.set(currency, {
        cash: addDecimals(current?.cash ?? '0', total),
        available: addDecimals(current?.available ?? '0', available),
      });
    }
    return Array.from(merged.entries()).map(([currency, values]) => ({
      accountId,
      brokerId: BROKER_ID,
      currency,
      cash: values.cash,
      buyingPower: values.available,
      marketValue: null,
      totalValue: values.cash,
      updatedAt: now,
      fieldNotes: notes({
        cash: 'Sum of totalBalance across XBO wallets in this currency.',
        buyingPower: 'Sum of availableBalance across XBO wallets in this currency.',
        marketValue: 'XBO wallet accounts do not include a market value.',
        totalValue: 'Equal to the summed wallet totalBalance.',
      }),
    }));
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const count = String(Math.min(limit, 500));
    const range = parseQueryRange(query);
    const rangeParams: Record<string, string> = {};
    if (range.fromMs !== null) rangeParams.dateFrom = new Date(range.fromMs).toISOString();
    if (range.toMs !== null) rangeParams.dateTo = new Date(range.toMs).toISOString();
    const output: Transaction[] = [];

    const crypto = await xboGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/v1/transactions',
      { page: '1', count, ...rangeParams },
      context.clock(),
    );
    for (const raw of rowsFrom(crypto, 'data') as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id);
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.createdOn, 'transaction.createdOn');
      if (id === null || tradeDate === null) continue;
      const type = mapCryptoType(raw.type);
      const amount = optionalDecimalValue(raw.totalAmount);
      const currency = (optionalString(raw.currency) ?? 'UNKNOWN').toUpperCase();
      const network = optionalString(raw.networkName) ?? optionalString(raw.networkCode);
      output.push({
        id: `xbo-c-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: mapXboStatus(raw.status),
        symbol: null,
        name: network,
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount:
          amount === null
            ? null
            : type === 'withdrawal'
              ? amount.startsWith('-')
                ? amount
                : subtractDecimals('0', amount)
              : amount,
        fee: optionalDecimalValue(raw.fee),
        tradeDate,
        settlementDate: null,
        description: `XBO crypto ${optionalString(raw.type) ?? 'transaction'}${network ? ` (${network})` : ''}`,
        fieldNotes: notes({
          symbol: 'XBO crypto transactions have no trading symbol.',
          amount: 'Send amounts are negative; Receive amounts are positive.',
          fee: 'Reported transaction fee.',
          settlementDate: 'XBO transaction history does not report a settlement date.',
        }),
      });
    }

    const fiat = await xboGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/v1/fiat/transactions',
      { page: '1', count, ...rangeParams },
      context.clock(),
    );
    for (const raw of rowsFrom(fiat, 'data') as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id);
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.createdOn, 'fiat.createdOn');
      if (id === null || tradeDate === null) continue;
      const type = mapFiatType(raw.type);
      const amount = optionalDecimalValue(raw.totalAmount);
      const currency = (optionalString(raw.currency) ?? 'USD').toUpperCase();
      const method = optionalString(raw.paymentMethod);
      output.push({
        id: `xbo-f-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: mapXboStatus(raw.status),
        symbol: null,
        name: method,
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount:
          amount === null
            ? null
            : type === 'withdrawal'
              ? amount.startsWith('-')
                ? amount
                : subtractDecimals('0', amount)
              : amount,
        fee: optionalDecimalValue(raw.fee),
        tradeDate,
        settlementDate: null,
        description: `XBO fiat ${optionalString(raw.type) ?? 'transaction'}${method ? ` (${method})` : ''}`,
        fieldNotes: notes({
          symbol: 'XBO fiat transactions have no trading symbol.',
          amount: 'Withdrawal amounts are negative; Deposit amounts are positive.',
          fee: 'Reported transaction fee.',
          settlementDate: 'XBO fiat transaction history does not report a settlement date.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // XBO API keys are deleted by the user in Client Area API Hub.
  }
}
