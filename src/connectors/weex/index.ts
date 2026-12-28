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

const BROKER_ID = 'WEEX';
const BASE_URL = 'https://api-spot.weex.com';
const CASH = new Set(['USDT', 'USDC', 'USD', 'EUR', 'BUSD', 'DAI']);

type WeexCredentials = { apiKey: string; apiSecret: string; passphrase: string; symbol: string | null };

function normalizeCredentials(input: Credentials): WeexCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  const passphrase = typeof input.passphrase === 'string' ? input.passphrase.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0 || passphrase.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'WEEX credentials require apiKey, apiSecret and passphrase.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, passphrase, symbol: optionalString(input.symbol)?.toUpperCase() ?? null };
}

async function weexGet<T>(
  http: ConnectorContext['http'],
  credentials: WeexCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const timestamp = String(now.getTime());
  const queryString = Object.keys(query)
    .sort()
    .map((key) => `${key}=${query[key] ?? ''}`)
    .join('&');
  const payload = `${timestamp}GET${path}${queryString.length > 0 ? `?${queryString}` : ''}`;
  const signature = createHmac('sha256', credentials.apiSecret).update(payload).digest('base64');
  const response = await requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${queryString.length > 0 ? `?${queryString}` : ''}`,
      headers: {
        'ACCESS-KEY': credentials.apiKey,
        'ACCESS-SIGN': signature,
        'ACCESS-TIMESTAMP': timestamp,
        'ACCESS-PASSPHRASE': credentials.passphrase,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, credentials.passphrase, signature],
  );
  const record = response as unknown as Record<string, unknown>;
  const code = optionalString(record.code);
  if (code !== null && code !== '0' && code !== '200') {
    throw new OpenBrokerError('BROKER_ERROR', optionalString(record.msg) ?? optionalString(record.message) ?? 'WEEX rejected the request.', {
      brokerId: BROKER_ID,
      details: { weexCode: code },
    });
  }
  return (record.data !== undefined && record.data !== null ? record.data : response) as T;
}

/** WEEX spot API connector, read only. New API keys default to Read Only. */
export class WeexConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'WEEX',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.weex.com/api-doc/products/spot/QuickStart/GeneralInformation',
    icon: 'assets/icons/WEEX.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'WEEX uses an API key, secret and passphrase.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await weexGet(request.http, credentials, '/api/v3/account', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'weex-main', brokerId: BROKER_ID, name: 'WEEX spot account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await weexGet<{ balances?: unknown }>(context.http, credentials, '/api/v3/account', {}, context.clock());
    const rows = asArray(data?.balances) as Array<Record<string, unknown>>;
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.asset, 'balance.asset').toUpperCase();
      const free = optionalDecimalValue(raw.free) ?? '0';
      const locked = optionalDecimalValue(raw.locked) ?? '0';
      const cash = addDecimals(free, locked);
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: free,
        marketValue: null,
        totalValue: cash,
        updatedAt,
        fieldNotes: notes({
          cash: 'Derived as free plus locked.',
          buyingPower: 'Reported free balance.',
          marketValue: 'WEEX spot balances do not include a market value.',
          totalValue: 'Equal to free plus locked.',
        }),
      });
    }
    return output;
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const balances = await this.getBalances(context, accountId);
    const now = context.clock().toISOString();
    return balances
      .filter((balance) => !CASH.has(balance.currency))
      .map((balance) => ({
        id: `${accountId}:${balance.currency}`,
        accountId,
        brokerId: BROKER_ID,
        symbol: balance.currency,
        name: balance.currency,
        assetClass: 'crypto' as const,
        currency: 'USDT',
        quantity: absDecimal(balance.cash),
        side: 'long' as const,
        price: null,
        averagePrice: null,
        costBasis: null,
        marketValue: null,
        unrealizedPnl: null,
        asOf: now,
        fieldNotes: notes({
          currency: 'WEEX spot balances do not give a quote currency; USDT is the default label.',
          price: 'WEEX spot balances do not return a unit price.',
          averagePrice: 'WEEX spot balances do not return an average cost.',
          costBasis: 'WEEX spot balances do not return cost basis.',
          marketValue: 'WEEX spot balances do not return a market value.',
          unrealizedPnl: 'WEEX spot balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = Math.min(normalizeLimit(query?.limit, 100), 200);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { limit: String(limit) };
    if (credentials.symbol !== null) params.symbol = credentials.symbol;
    if (range.fromMs !== null) params.startTime = String(range.fromMs);
    if (range.toMs !== null) params.endTime = String(range.toMs);
    const rows = await weexGet<unknown>(context.http, credentials, '/api/v3/myTrades', params, context.clock());
    const output: Transaction[] = [];
    for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = isoFromUnix(raw.time, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = raw.isBuyer === true || (optionalString(raw.side) ?? '').toUpperCase() === 'BUY';
      const quantity = absDecimal(optionalDecimalValue(raw.qty) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const quoteQty = optionalDecimalValue(raw.quoteQty) ?? (price === null ? null : multiplyDecimals(price, quantity));
      const symbol = optionalString(raw.symbol)?.toUpperCase() ?? credentials.symbol ?? 'UNKNOWN';
      const commission = optionalDecimalValue(raw.commission);
      output.push({
        id: `weex-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: optionalString(raw.commissionAsset)?.toUpperCase() ?? 'USDT',
        quantity,
        price,
        costBasis: null,
        amount: quoteQty === null ? null : isBuy ? subtractDecimals('0', absDecimal(quoteQty)) : absDecimal(quoteQty),
        fee: commission === null ? null : absDecimal(commission),
        tradeDate,
        settlementDate: null,
        description: `WEEX ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from isBuyer; true is buy, false is sell.',
          amount: 'Uses reported quoteQty, or price × qty when quoteQty is absent; buys are negative and sells positive.',
          fee: 'Reported commission as an absolute value.',
          costBasis: 'WEEX trade history does not report cost basis.',
          settlementDate: 'WEEX trade history does not report a settlement date.',
          currency: 'Uses commissionAsset when present, otherwise USDT.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // WEEX API keys are deleted by the user in API Management.
  }
}
