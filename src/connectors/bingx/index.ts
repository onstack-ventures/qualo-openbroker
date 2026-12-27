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

const BROKER_ID = 'BINGX';
const BASE_URL = 'https://open-api.bingx.com';
const CASH = new Set(['USDT', 'USDC', 'USD', 'EUR', 'BUSD', 'DAI']);

type BingxCredentials = { apiKey: string; apiSecret: string; symbol: string | null };

function normalizeCredentials(input: Credentials): BingxCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'BingX credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, symbol: optionalString(input.symbol)?.toUpperCase() ?? null };
}

async function bingxGet<T>(
  http: ConnectorContext['http'],
  credentials: BingxCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const params: Record<string, string> = { ...query, timestamp: String(now.getTime()) };
  const keys = Object.keys(params).sort();
  const signed = keys.map((key) => `${key}=${params[key] ?? ''}`).join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(signed).digest('hex');
  const queryString = keys.map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key] ?? '')}`).join('&');
  const response = await requestJson<Record<string, unknown>>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}&signature=${signature}`,
      headers: { 'X-BX-APIKEY': credentials.apiKey },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
  const code = optionalDecimalValue(response.code);
  if (code !== null && Number(code) !== 0) {
    throw new OpenBrokerError('BROKER_ERROR', optionalString(response.msg) ?? 'BingX rejected the request.', {
      brokerId: BROKER_ID,
      details: { bingxCode: String(code) },
    });
  }
  return response.data as T;
}

/** BingX Spot API connector, read only. New API keys are read-only by default. */
export class BingxConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'BingX',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://developers.bingx.com/api-docs?id=apikey-create&view=docs',
    icon: 'assets/icons/BINGX.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'BingX uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await bingxGet(request.http, credentials, '/openApi/spot/v1/account/balance', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'bingx-main', brokerId: BROKER_ID, name: 'BingX spot account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await bingxGet<{ balances?: unknown }>(
      context.http,
      credentials,
      '/openApi/spot/v1/account/balance',
      {},
      context.clock(),
    );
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
          marketValue: 'BingX spot balances do not include a market value.',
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
          currency: 'BingX spot balances do not give a quote currency; USDT is the default label.',
          price: 'BingX spot balances do not return a unit price.',
          averagePrice: 'BingX spot balances do not return an average cost.',
          costBasis: 'BingX spot balances do not return cost basis.',
          marketValue: 'BingX spot balances do not return a market value.',
          unrealizedPnl: 'BingX spot balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    if (credentials.symbol === null) return [];
    const limit = Math.min(normalizeLimit(query?.limit, 100), 1000);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { symbol: credentials.symbol, limit: String(limit) };
    if (range.fromMs !== null) params.startTime = String(range.fromMs);
    if (range.toMs !== null) params.endTime = String(range.toMs);
    const data = await bingxGet<{ fills?: unknown }>(context.http, credentials, '/openApi/spot/v1/trade/myTrades', params, context.clock());
    const rows = asArray(data?.fills) as Array<Record<string, unknown>>;
    const output: Transaction[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = isoFromUnix(raw.time, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = raw.isBuyer === true;
      const price = optionalDecimalValue(raw.price);
      const quantity = optionalDecimalValue(raw.qty) ?? '0';
      const quote = optionalDecimalValue(raw.quoteQty);
      const total = quote ?? (price === null ? null : multiplyDecimals(price, quantity));
      const symbol = optionalString(raw.symbol)?.toUpperCase() ?? credentials.symbol;
      const commission = optionalDecimalValue(raw.commission);
      output.push({
        id: `bingx-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: optionalString(raw.commissionAsset)?.toUpperCase() ?? 'USDT',
        quantity: absDecimal(quantity),
        price,
        costBasis: null,
        amount: total === null ? null : isBuy ? subtractDecimals('0', absDecimal(total)) : absDecimal(total),
        fee: commission === null ? null : absDecimal(commission),
        tradeDate,
        settlementDate: null,
        description: `BingX ${isBuy ? 'buy' : 'sell'} ${absDecimal(quantity)} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from isBuyer; true is buy, false is sell.',
          amount: 'Uses reported quoteQty, or price × qty when quoteQty is absent; buys are negative and sells positive.',
          fee: 'Reported commission as an absolute value; commissionAsset is used as the fee currency.',
          costBasis: 'BingX trade history does not report cost basis.',
          settlementDate: 'BingX trade history does not report a settlement date.',
          currency: 'Uses commissionAsset when present, otherwise USDT.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // BingX API keys are deleted by the user in API Management.
  }
}
