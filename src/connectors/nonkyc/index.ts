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
  HttpClient,
  Position,
  Transaction,
  TransactionQuery,
  TransactionStatus,
  TransactionType,
} from '../../core/types.js';
import {
  asArray,
  inRange,
  isoFromUnix,
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'NONKYC';
const BASE_URL = 'https://api.nonkyc.io/api/v2';

type NonKycCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): NonKycCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'NonKYC credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function nonKycGet<T>(
  http: HttpClient,
  credentials: NonKycCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.append(key, value);
  }
  const fullUrl = url.toString();
  const nonce = String(now.getTime());
  const signature = createHmac('sha256', credentials.apiSecret)
    .update(`${credentials.apiKey}${fullUrl}${''}${nonce}`)
    .digest('hex');
  return requestJson<T>(
    http,
    {
      url: fullUrl,
      headers: {
        'X-API-KEY': credentials.apiKey,
        'X-API-NONCE': nonce,
        'X-API-SIGN': signature,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function mapDepositStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'posted') return 'settled';
  if (text === 'pending') return 'pending';
  if (text === 'reversed') return 'cancelled';
  return 'unknown';
}

function mapWithdrawalStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'processed' || text === 'confirmed') return 'settled';
  if (text === 'error' || text === 'cancelled') return 'cancelled';
  if (text === 'validating' || text === 'processing' || text === 'batching' || text === 'cancelpending') return 'pending';
  return 'unknown';
}

function quoteCurrencyFromSymbol(symbol: string | null): string {
  if (symbol === null) return 'USD';
  const parts = symbol.split('/');
  const quote = parts.length > 1 ? parts[parts.length - 1] ?? '' : '';
  return quote.trim().length > 0 ? quote.trim().toUpperCase() : 'USD';
}

/** NonKYC spot API connector, read only. API keys are created in Account > API with read, trade and withdraw permissions enabled separately. */
export class NonKycConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'NonKYC',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.nonkyc.io',
    icon: 'assets/icons/NONKYC.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'NonKYC uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await nonKycGet(request.http, credentials, '/balances', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'nonkyc-main', brokerId: BROKER_ID, name: 'NonKYC account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await nonKycGet<unknown>(context.http, credentials, '/balances', {}, context.clock());
    const merged = new Map<string, { available: string; held: string }>();
    for (const raw of asArray(data)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = requireString(BROKER_ID, row.asset, 'balance.asset').toUpperCase();
      const available = optionalDecimalValue(row.available) ?? '0';
      const held = optionalDecimalValue(row.held) ?? '0';
      if (available === '0' && held === '0') continue;
      const current = merged.get(currency);
      merged.set(currency, {
        available: addDecimals(current?.available ?? '0', available),
        held: addDecimals(current?.held ?? '0', held),
      });
    }
    const now = context.clock().toISOString();
    return Array.from(merged.entries()).map(([currency, values]) => {
      const total = addDecimals(values.available, values.held);
      return {
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: total,
        buyingPower: values.available,
        marketValue: null,
        totalValue: total,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of available balance and balance held in open orders; pending deposits are excluded.',
          buyingPower: 'Available balance only.',
          marketValue: 'NonKYC spot balances do not include a market value.',
          totalValue: 'Equal to the available plus held balance.',
        }),
      };
    });
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange({ from: query?.from, to: query?.to });
    const limit = normalizeLimit(query?.limit, 100);
    const now = context.clock();
    const pageLimit = String(Math.min(Math.max(limit, 1), 500));
    const common: Record<string, string> = { limit: pageLimit, skip: '0' };
    if (range.fromMs !== null) common.since = String(range.fromMs);

    const deposits = await nonKycGet<unknown>(context.http, credentials, '/getdeposits', common, now);
    const withdrawals = await nonKycGet<unknown>(context.http, credentials, '/getwithdrawals', common, now);
    const trades = await nonKycGet<unknown>(context.http, credentials, '/account/trades', common, now);
    const output: Transaction[] = [];

    for (const raw of asArray(deposits)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = optionalString(row.id);
      const tradeDate = isoFromUnix(row.postedat, 'ms') ?? isoFromUnix(row.firstseenat, 'ms');
      if (id === null || tradeDate === null) continue;
      const currency = (optionalString(row.ticker) ?? 'UNKNOWN').toUpperCase();
      const quantity = optionalDecimalValue(row.quantity);
      output.push({
        id: `nonkyc-d-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: mapDepositStatus(row.status),
        symbol: null,
        name: optionalString(row.childticker),
        currency,
        quantity,
        price: null,
        costBasis: null,
        amount: quantity,
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `NonKYC deposit of ${currency}`,
        fieldNotes: notes({
          symbol: 'NonKYC deposit rows have no trading symbol.',
          name: 'Holds the network ticker when reported.',
          amount: 'Deposit amounts are positive.',
          fee: 'NonKYC deposit rows do not report a fee.',
          settlementDate: 'NonKYC deposit rows report one credit time.',
        }),
      });
    }

    for (const raw of asArray(withdrawals)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = optionalString(row.id);
      const tradeDate = isoFromUnix(row.requestedat, 'ms') ?? isoFromUnix(row.sentat, 'ms');
      if (id === null || tradeDate === null) continue;
      const currency = (optionalString(row.ticker) ?? 'UNKNOWN').toUpperCase();
      const quantity = optionalDecimalValue(row.quantity);
      output.push({
        id: `nonkyc-w-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapWithdrawalStatus(row.status),
        symbol: null,
        name: optionalString(row.childticker),
        currency,
        quantity,
        price: null,
        costBasis: null,
        amount: quantity === null ? null : subtractDecimals('0', quantity),
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `NonKYC withdrawal of ${currency}`,
        fieldNotes: notes({
          symbol: 'NonKYC withdrawal rows have no trading symbol.',
          name: 'Holds the network ticker when reported.',
          amount: 'Withdrawal amounts are negative.',
          fee: 'Reported withdrawal fee.',
          settlementDate: 'NonKYC withdrawal rows report one request time.',
        }),
      });
    }

    for (const raw of asArray(trades)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = optionalString(row.id);
      const tradeDate = isoFromUnix(row.timestamp, 'ms');
      if (id === null || tradeDate === null) continue;
      const market = row.market !== null && typeof row.market === 'object' ? (row.market as Record<string, unknown>) : null;
      const pool = row.pool !== null && typeof row.pool === 'object' ? (row.pool as Record<string, unknown>) : null;
      const symbol = optionalString(market?.symbol) ?? optionalString(pool?.symbol);
      const side = (optionalString(row.side) ?? '').toLowerCase();
      const type: TransactionType = side.includes('sell') ? 'sell' : 'buy';
      const total = optionalDecimalValue(row.totalWithFee);
      const amount = total === null ? null : type === 'sell' ? total : subtractDecimals('0', total);
      output.push({
        id: `nonkyc-t-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: 'settled',
        symbol,
        name: null,
        currency: quoteCurrencyFromSymbol(symbol),
        quantity: optionalDecimalValue(row.quantity),
        price: optionalDecimalValue(row.price),
        costBasis: null,
        amount,
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `NonKYC ${type} ${symbol ?? ''}`.trim(),
        fieldNotes: notes({
          amount: 'Derived from totalWithFee in the quote currency; negative for buys and positive for sells.',
          costBasis: 'NonKYC trades do not report a cost basis.',
          settlementDate: 'NonKYC trades report one fill time.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // NonKYC API keys are deleted by the user in Account > API.
  }
}
