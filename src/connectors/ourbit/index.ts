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

const BROKER_ID = 'OURBIT';
const BASE_URL = 'https://api.ourbit.com';

type OurbitCredentials = { apiKey: string; apiSecret: string; symbol?: string };

function normalizeCredentials(input: Credentials): OurbitCredentials {
  const apiKey = (typeof input.apiKey === 'string' ? input.apiKey : '').trim();
  const apiSecret = (typeof input.apiSecret === 'string' ? input.apiSecret : '').trim();
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Ourbit credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, symbol: optionalString(input.symbol) ?? undefined };
}

async function ourbitGet<T>(
  http: HttpClient,
  credentials: OurbitCredentials,
  path: string,
  query: Record<string, string | number | undefined>,
  now: Date,
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.append(key, String(value));
  }
  search.append('recvWindow', '5000');
  search.append('timestamp', String(now.getTime()));
  const queryString = search.toString();
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}&signature=${signature}`,
      headers: { 'X-OURBIT-APIKEY': credentials.apiKey, accept: 'application/json' },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function mapStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (['1', '2', 'completed', 'success', 'credited', 'sent'].includes(text)) return 'settled';
  if (['0', 'pending', 'processing', 'confirming', 'credited_but_frozen'].includes(text)) return 'pending';
  if (['failed', 'cancelled', 'canceled', 'rejected'].includes(text)) return 'cancelled';
  return 'unknown';
}

/** Ourbit spot API connector, read only. Personal API keys are created in API Management with read-only permissions. */
export class OurbitConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Ourbit',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.ourbit.com/support/articles/17827791513175',
    icon: 'assets/icons/OURBIT.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'Ourbit uses an API key and secret.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    await ourbitGet(request.http, credentials, '/api/v3/account', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'ourbit-main', brokerId: BROKER_ID, name: 'Ourbit account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await ourbitGet<unknown>(context.http, credentials, '/api/v3/account', {}, context.clock());
    const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of asArray(root.balances)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = requireString(BROKER_ID, row.asset, 'balance.asset').toUpperCase();
      const free = optionalDecimalValue(row.free) ?? '0';
      const locked = optionalDecimalValue(row.locked) ?? '0';
      const total = addDecimals(free, locked);
      if (total === '0' && free === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: total,
        buyingPower: free,
        marketValue: null,
        totalValue: total,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Derived as free plus locked balance.',
          buyingPower: 'Reported free balance.',
          marketValue: 'Ourbit spot balances do not include a quote-currency market value.',
          totalValue: 'Equal to free plus locked balance.',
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
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const output: Transaction[] = [];
    const timeQuery: Record<string, string | number | undefined> = { limit: Math.min(limit, 1000) };
    if (range.fromMs !== null) timeQuery.startTime = range.fromMs;
    if (range.toMs !== null) timeQuery.endTime = range.toMs;
    const deposits = await ourbitGet<unknown>(context.http, credentials, '/api/v3/capital/deposit/hisrec', timeQuery, context.clock());
    for (const raw of asArray(deposits)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'deposit.id');
      const tradeDate = isoFromUnix(row.insertTime ?? row.timestamp, 'ms');
      if (tradeDate === null) continue;
      const currency = requireString(BROKER_ID, row.coin, 'deposit.coin').toUpperCase();
      const amount = optionalDecimalValue(row.amount) ?? '0';
      output.push({
        id: `ourbit-deposit-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: mapStatus(row.status),
        symbol: null,
        name: optionalString(row.network),
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: absDecimal(amount),
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Ourbit deposit ${amount} ${currency}`,
        fieldNotes: notes({
          symbol: 'Ourbit deposits do not include a traded symbol.',
          quantity: 'Ourbit deposits report the asset amount in amount.',
          price: 'Ourbit deposits do not report a unit price.',
          costBasis: 'Ourbit deposits do not report cost basis.',
          fee: 'Ourbit deposits do not report a separate fee.',
        }),
      });
    }
    const withdrawals = await ourbitGet<unknown>(context.http, credentials, '/api/v3/capital/withdraw/history', timeQuery, context.clock());
    for (const raw of asArray(withdrawals)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'withdrawal.id');
      const tradeDate = isoFromUnix(row.applyTime ?? row.timestamp, 'ms');
      if (tradeDate === null) continue;
      const currency = requireString(BROKER_ID, row.coin, 'withdrawal.coin').toUpperCase();
      const amount = optionalDecimalValue(row.amount) ?? '0';
      output.push({
        id: `ourbit-withdraw-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapStatus(row.status),
        symbol: null,
        name: optionalString(row.address),
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: `-${absDecimal(amount)}`,
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `Ourbit withdrawal ${amount} ${currency}`,
        fieldNotes: notes({
          symbol: 'Ourbit withdrawals do not include a traded symbol.',
          quantity: 'Ourbit withdrawals report the asset amount in amount.',
          price: 'Ourbit withdrawals do not report a unit price.',
          costBasis: 'Ourbit withdrawals do not report cost basis.',
        }),
      });
    }
    if (credentials.symbol !== undefined) {
      const trades = await ourbitGet<unknown>(
        context.http,
        credentials,
        '/api/v3/myTrades',
        { symbol: credentials.symbol, limit: Math.min(limit, 1000) },
        context.clock(),
      );
      for (const raw of asArray(trades)) {
        if (raw === null || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'trade.id');
        const tradeDate = isoFromUnix(row.time, 'ms');
        if (tradeDate === null) continue;
        const symbol = requireString(BROKER_ID, row.symbol, 'trade.symbol');
        const isBuy = row.isBuyer === true;
        const quantity = absDecimal(optionalDecimalValue(row.qty) ?? '0');
        const price = optionalDecimalValue(row.price);
        const quote = optionalDecimalValue(row.quoteQty) ?? (price === null ? null : multiplyDecimals(price, quantity));
        output.push({
          id: `ourbit-trade-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: isBuy ? 'buy' : 'sell',
          status: 'settled',
          symbol,
          name: symbol,
          currency: optionalString(row.commissionAsset)?.toUpperCase() ?? 'USDT',
          quantity,
          price,
          costBasis: null,
          amount: quote === null ? null : isBuy ? subtractDecimals('0', absDecimal(quote)) : absDecimal(quote),
          fee: optionalDecimalValue(row.commission),
          tradeDate,
          settlementDate: null,
          description: `Ourbit ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
          fieldNotes: notes({
            amount: 'Derived from quoteQty or price times quantity, negative for buys.',
            costBasis: 'Ourbit trades do not report cost basis.',
            settlementDate: 'Ourbit trades do not report a settlement date.',
            currency: 'Uses commissionAsset as the transaction currency.',
          }),
        });
      }
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Ourbit API keys are deleted in API Management.
  }
}
