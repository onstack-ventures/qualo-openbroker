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

const BROKER_ID = 'BITTRADE';
const BASE_URL = 'https://api-cloud.bittrade.co.jp';
const HOST = 'api-cloud.bittrade.co.jp';
const CASH = new Set(['JPY', 'USD', 'EUR', 'GBP', 'USDT', 'USDC', 'BUSD', 'TUSD', 'DAI']);

type BittradeCredentials = { apiKey: string; apiSecret: string; accountId: string | null; symbol: string | null };

function normalizeCredentials(input: Credentials): BittradeCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'BitTrade credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return {
    apiKey,
    apiSecret,
    accountId: optionalString(input.accountId),
    symbol: optionalString(input.symbol)?.toLowerCase() ?? null,
  };
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function bittradeGet<T>(
  http: ConnectorContext['http'],
  credentials: BittradeCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const params: Record<string, string> = {
    ...query,
    AccessKeyId: credentials.apiKey,
    SignatureMethod: 'HmacSHA256',
    SignatureVersion: '2',
    Timestamp: now.toISOString().slice(0, 19),
  };
  const encoded = Object.keys(params)
    .sort()
    .map((key) => `${encodeRfc3986(key)}=${encodeRfc3986(params[key] ?? '')}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret)
    .update(`GET\n${HOST}\n${path}\n${encoded}`)
    .digest('base64');
  const response = await requestJson<Record<string, unknown>>(
    http,
    { url: `${BASE_URL}${path}?${encoded}&Signature=${encodeURIComponent(signature)}` },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
  if (typeof response.status === 'string' && response.status !== 'ok') {
    throw new OpenBrokerError('BROKER_ERROR', optionalString(response['err-msg']) ?? 'BitTrade rejected the request.', {
      brokerId: BROKER_ID,
      details: { bittradeCode: optionalString(response['err-code']) ?? 'unknown' },
    });
  }
  return response.data as T;
}

/** BitTrade Japan API connector, read only. Self-serve API key with read permission by default. */
export class BittradeConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'BitTrade',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api-doc.bittrade.co.jp/',
    icon: 'assets/icons/BITTRADE.png',
  };

  private async resolveAccountId(
    http: ConnectorContext['http'],
    credentials: BittradeCredentials,
    now: Date,
  ): Promise<string> {
    if (credentials.accountId !== null) return credentials.accountId;
    const rows = asArray(await bittradeGet<unknown>(http, credentials, '/v1/account/accounts', {}, now)) as Array<Record<string, unknown>>;
    const spot = rows.find((row) => row !== null && typeof row === 'object' && row.type === 'spot') ?? rows[0];
    if (spot === undefined) {
      throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'BitTrade returned no spot account.', { brokerId: BROKER_ID });
    }
    return requireString(BROKER_ID, spot.id === undefined ? undefined : String(spot.id), 'account.id');
  }

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'BitTrade uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await bittradeGet(request.http, credentials, '/v1/account/accounts', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'bittrade-spot', brokerId: BROKER_ID, name: 'BitTrade spot account', type: 'crypto', currency: 'JPY', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const accountKey = await this.resolveAccountId(context.http, credentials, context.clock());
    const data = await bittradeGet<{ list?: unknown }>(
      context.http,
      credentials,
      `/v1/account/accounts/${encodeURIComponent(accountKey)}/balance`,
      {},
      context.clock(),
    );
    const rows = asArray(data?.list) as Array<Record<string, unknown>>;
    const totals = new Map<string, { trade: string; frozen: string }>();
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.currency, 'balance.currency').toUpperCase();
      const type = (optionalString(raw.type) ?? 'trade').toLowerCase();
      const amount = optionalDecimalValue(raw.balance) ?? '0';
      const entry = totals.get(currency) ?? { trade: '0', frozen: '0' };
      if (type === 'frozen') entry.frozen = addDecimals(entry.frozen, amount);
      else entry.trade = addDecimals(entry.trade, amount);
      totals.set(currency, entry);
    }
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const [currency, entry] of totals) {
      const cash = addDecimals(entry.trade, entry.frozen);
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: entry.trade,
        marketValue: null,
        totalValue: cash,
        updatedAt,
        fieldNotes: notes({
          cash: 'Derived as trade balance plus frozen balance.',
          buyingPower: 'Reported trade (available) balance.',
          marketValue: 'BitTrade spot balances do not include a market value.',
          totalValue: 'Equal to trade plus frozen balance.',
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
        currency: 'JPY',
        quantity: absDecimal(balance.cash),
        side: 'long' as const,
        price: null,
        averagePrice: null,
        costBasis: null,
        marketValue: null,
        unrealizedPnl: null,
        asOf: now,
        fieldNotes: notes({
          currency: 'BitTrade spot balances do not give a quote currency; JPY is the default label.',
          price: 'BitTrade spot balances do not return a unit price.',
          averagePrice: 'BitTrade spot balances do not return an average cost.',
          costBasis: 'BitTrade spot balances do not return cost basis.',
          marketValue: 'BitTrade spot balances do not return a market value.',
          unrealizedPnl: 'BitTrade spot balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    if (credentials.symbol === null) return [];
    const limit = Math.min(normalizeLimit(query?.limit, 100), 100);
    const range = parseQueryRange(query);
    const rows = asArray(
      await bittradeGet<unknown>(
        context.http,
        credentials,
        '/v1/order/matchresults',
        { symbol: credentials.symbol, size: String(limit) },
        context.clock(),
      ),
    ) as Array<Record<string, unknown>>;
    const output: Transaction[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id)) ??
        optionalString(raw['trade-id'] === undefined ? undefined : String(raw['trade-id']));
      const tradeDate = isoFromUnix(raw['created-at'], 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = (optionalString(raw.type) ?? '').toLowerCase().startsWith('buy');
      const price = optionalDecimalValue(raw.price);
      const quantity = optionalDecimalValue(raw['filled-amount']) ?? '0';
      const total = price === null ? null : multiplyDecimals(price, quantity);
      const symbolRaw = optionalString(raw.symbol) ?? credentials.symbol;
      const symbol = symbolRaw.toUpperCase();
      output.push({
        id: `bittrade-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: optionalString(raw['fee-currency'])?.toUpperCase() ?? (isBuy ? symbol.replace(credentials.symbol.toUpperCase(), '') || 'JPY' : 'JPY'),
        quantity: absDecimal(quantity),
        price,
        costBasis: null,
        amount: total === null ? null : isBuy ? subtractDecimals('0', absDecimal(total)) : absDecimal(total),
        fee: optionalDecimalValue(raw['filled-fees']),
        tradeDate,
        settlementDate: null,
        description: `BitTrade ${isBuy ? 'buy' : 'sell'} ${absDecimal(quantity)} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from the order type; buy-* is buy, all other values are sell.',
          amount: 'Derived as price × filled amount; buys are negative and sells positive.',
          fee: 'Reported filled-fees; fee-currency is used as the fee currency.',
          costBasis: 'BitTrade match results do not report cost basis.',
          settlementDate: 'BitTrade match results do not report a settlement date.',
          currency: 'Uses fee-currency when present, otherwise JPY.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // BitTrade API keys are deleted by the user in My Page > API.
  }
}
