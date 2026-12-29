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
} from '../../core/types.js';
import {
  inRange,
  isoFromUnix,
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'PI42';
const BASE_URL = 'https://fapi.pi42.com';

type Pi42Credentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): Pi42Credentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Pi42 credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function pi42Get<T>(
  http: ConnectorContext['http'],
  credentials: Pi42Credentials,
  path: string,
  params: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const signedParams: Record<string, string> = { ...params, timestamp: String(now.getTime()) };
  const queryString = Object.keys(signedParams)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(signedParams[key] ?? '')}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}`,
      headers: { 'api-key': credentials.apiKey, signature, accept: '*/*' },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function unwrapObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.data !== null && typeof record.data === 'object' && !Array.isArray(record.data)) {
      return record.data as Record<string, unknown>;
    }
    return record;
  }
  return {};
}

function rowsOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['data', 'results', 'positions', 'trades', 'items']) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
  }
  return [];
}

/** Pi42 INR-margined crypto futures API connector, read only. A key without trade permission can read account data. */
export class Pi42Connector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Pi42',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.pi42.com/',
    icon: 'assets/icons/PI42.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Pi42 uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await pi42Get(request.http, credentials, '/v1/wallet/futures-wallet/details', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'pi42-main', brokerId: BROKER_ID, name: 'Pi42 futures account', type: 'crypto', currency: 'INR', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const futures = unwrapObject(await pi42Get<unknown>(context.http, credentials, '/v1/wallet/futures-wallet/details', {}, context.clock()));
    const funding = unwrapObject(await pi42Get<unknown>(context.http, credentials, '/v1/wallet/funding-wallet/details', {}, context.clock()));
    const cash = addDecimals(optionalDecimalValue(futures.walletBalance) ?? '0', optionalDecimalValue(funding.walletBalance) ?? '0');
    const buyingPower = addDecimals(
      optionalDecimalValue(futures.withdrawableBalance) ?? '0',
      optionalDecimalValue(funding.withdrawableBalance) ?? '0',
    );
    if (cash === '0' && buyingPower === '0') return [];
    const currency = (optionalString(futures.marginAsset) ?? optionalString(funding.marginAsset) ?? 'INR').toUpperCase();
    return [
      {
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower,
        marketValue: null,
        totalValue: cash,
        updatedAt: context.clock().toISOString(),
        fieldNotes: notes({
          cash: 'Sum of futures and funding walletBalance values.',
          buyingPower: 'Sum of futures and funding withdrawableBalance values.',
          marketValue: 'Pi42 wallet balances do not include a market value.',
          totalValue: 'Equal to the combined wallet balance.',
        }),
      },
    ];
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = rowsOf(
      await pi42Get<unknown>(context.http, credentials, '/v1/positions/OPEN', { sortOrder: 'desc', pageSize: '100' }, context.clock()),
    );
    const now = context.clock().toISOString();
    const output: Position[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const symbol = requireString(BROKER_ID, raw.contractPair, 'position.contractPair');
      const quantity = absDecimal(optionalDecimalValue(raw.quantity) ?? '0');
      if (quantity === '0') continue;
      const side: 'long' | 'short' = (optionalString(raw.positionType) ?? '').toUpperCase() === 'SHORT' ? 'short' : 'long';
      const averagePrice = optionalDecimalValue(raw.entryPrice);
      const marketValue = optionalDecimalValue(raw.positionSize);
      output.push({
        id: `${accountId}:${optionalString(raw.id === undefined ? undefined : String(raw.id)) ?? symbol}`,
        accountId,
        brokerId: BROKER_ID,
        symbol,
        name: symbol,
        assetClass: 'crypto',
        currency: (optionalString(raw.quoteAsset) ?? optionalString(raw.marginAsset) ?? 'INR').toUpperCase(),
        quantity,
        side,
        price: null,
        averagePrice,
        costBasis: averagePrice === null ? null : multiplyDecimals(averagePrice, quantity),
        marketValue,
        unrealizedPnl: null,
        asOf: now,
        fieldNotes: notes({
          side: 'Mapped from positionType (LONG or SHORT).',
          price: 'Pi42 positions response does not include a mark price.',
          costBasis: averagePrice === null ? 'Pi42 did not return entryPrice.' : 'Derived as entryPrice × quantity.',
          marketValue: 'Reported positionSize in the quote asset.',
          unrealizedPnl: 'Pi42 positions response does not report unrealized PnL.',
          currency: 'Reported quoteAsset, or marginAsset when absent.',
        }),
      });
    }
    return output;
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const params: Record<string, string> = {
      pageSize: String(Math.min(limit, 100)),
      sortOrder: 'desc',
    };
    if (range.fromMs !== null) params.startTimestamp = String(range.fromMs);
    if (range.toMs !== null) params.endTimestamp = String(range.toMs);
    const rows = rowsOf(await pi42Get<unknown>(context.http, credentials, '/v1/user-data/trade-history', params, context.clock()));
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.time, 'trade.time') ?? isoFromUnix(raw.time, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = (optionalString(raw.side) ?? '').toUpperCase() === 'BUY';
      const quantity = absDecimal(optionalDecimalValue(raw.quantity) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const symbol = optionalString(raw.symbol) ?? 'UNKNOWN';
      const gross = price === null ? null : multiplyDecimals(price, quantity);
      const fee = optionalDecimalValue(raw.fee);
      output.push({
        id: `pi42-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: (optionalString(raw.quoteAsset) ?? (symbol.endsWith('INR') ? 'INR' : 'USDT')).toUpperCase(),
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : isBuy ? subtractDecimals('0', absDecimal(gross)) : absDecimal(gross),
        fee: fee === null ? null : absDecimal(fee),
        tradeDate,
        settlementDate: null,
        description: `Pi42 ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from side; BUY is buy, SELL is sell.',
          amount: 'Derived as price × quantity; buys are negative and sells positive.',
          fee: 'Reported fee as an absolute value.',
          costBasis: 'Pi42 trade history does not report cost basis.',
          settlementDate: 'Pi42 perpetual trades do not report a settlement date.',
          currency: 'Reported quoteAsset, or parsed from the symbol with INR as fallback.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Pi42 API keys are deleted by the user on the Pi42 API management page.
  }
}
