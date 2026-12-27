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

const BROKER_ID = 'HOTCOIN';
const BASE_URL = 'https://api.hotcoinfin.com';
const HOST = 'api.hotcoinfin.com';
const CASH = new Set(['USDT', 'USDC', 'USD', 'EUR', 'TRY', 'BUSD', 'DAI']);

type HotcoinCredentials = { apiKey: string; apiSecret: string; symbol: string | null };

function normalizeCredentials(input: Credentials): HotcoinCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Hotcoin credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, symbol: optionalString(input.symbol)?.toLowerCase() ?? null };
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function hotcoinGet<T>(
  http: ConnectorContext['http'],
  credentials: HotcoinCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const params: Record<string, string> = {
    ...query,
    AccessKeyId: credentials.apiKey,
    SignatureMethod: 'HmacSHA256',
    SignatureVersion: '2',
    Timestamp: now.toISOString(),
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
  const code = optionalDecimalValue(response.code);
  if (code !== null && Number(code) !== 200) {
    throw new OpenBrokerError('BROKER_ERROR', optionalString(response.msg) ?? 'Hotcoin rejected the request.', {
      brokerId: BROKER_ID,
      details: { hotcoinCode: String(code) },
    });
  }
  return response.data as T;
}

/** Hotcoin Spot API connector, read only. API key with Read permission is self-serve in the account. */
export class HotcoinConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Hotcoin',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.hotcoin.com/en_US/docs',
    icon: 'assets/icons/HOTCOIN.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Hotcoin uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await hotcoinGet(request.http, credentials, '/v1/balance', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'hotcoin-main', brokerId: BROKER_ID, name: 'Hotcoin spot account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await hotcoinGet<{ wallet?: unknown }>(context.http, credentials, '/v1/balance', {}, context.clock());
    const rows = asArray(data?.wallet) as Array<Record<string, unknown>>;
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = (optionalString(raw.symbol) ?? optionalString(raw.shortName) ?? requireString(BROKER_ID, raw.symbol, 'balance.symbol')).toUpperCase();
      const available = optionalDecimalValue(raw.total) ?? '0';
      const frozen = optionalDecimalValue(raw.frozen) ?? '0';
      const cash = addDecimals(available, frozen);
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: available,
        marketValue: null,
        totalValue: cash,
        updatedAt,
        fieldNotes: notes({
          cash: 'Derived as total (available) plus frozen.',
          buyingPower: 'Reported total (available) balance.',
          marketValue: 'Hotcoin balances do not include a market value.',
          totalValue: 'Equal to available plus frozen.',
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
          currency: 'Hotcoin spot balances do not give a quote currency; USDT is the default label.',
          price: 'Hotcoin spot balances do not return a unit price.',
          averagePrice: 'Hotcoin spot balances do not return an average cost.',
          costBasis: 'Hotcoin spot balances do not return cost basis.',
          marketValue: 'Hotcoin spot balances do not return a market value.',
          unrealizedPnl: 'Hotcoin spot balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    if (credentials.symbol === null) return [];
    const limit = Math.min(normalizeLimit(query?.limit, 100), 100);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { symbol: credentials.symbol, size: String(limit) };
    if (range.fromMs !== null) params.startDate = new Date(range.fromMs).toISOString().slice(0, 10);
    if (range.toMs !== null) params.endDate = new Date(range.toMs).toISOString().slice(0, 10);
    const data = await hotcoinGet<{ entrustdetail?: unknown }>(context.http, credentials, '/v1/order/matchresults', params, context.clock());
    const rows = asArray(data?.entrustdetail) as Array<Record<string, unknown>>;
    const output: Transaction[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id)) ??
        optionalString(raw.matchId === undefined ? undefined : String(raw.matchId));
      const tradeDate = isoFromUnix(raw.createdAt, 'ms');
      if (id === null || tradeDate === null) continue;
      const typeText = String(raw.type ?? '').toLowerCase();
      const isBuy = typeText === '0' || typeText === 'buy' || typeText === 'bid';
      const price = optionalDecimalValue(raw.price);
      const quantity = optionalDecimalValue(raw.filledAmount) ?? '0';
      const total = price === null ? null : multiplyDecimals(price, quantity);
      const symbol = credentials.symbol.toUpperCase();
      output.push({
        id: `hotcoin-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: 'USDT',
        quantity: absDecimal(quantity),
        price,
        costBasis: null,
        amount: total === null ? null : isBuy ? subtractDecimals('0', absDecimal(total)) : absDecimal(total),
        fee: optionalDecimalValue(raw.filledFees),
        tradeDate,
        settlementDate: null,
        description: `Hotcoin ${isBuy ? 'buy' : 'sell'} ${absDecimal(quantity)} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from type; 0 or buy is buy, other values are sell.',
          amount: 'Derived as price × filled amount; buys are negative and sells positive.',
          fee: 'Reported filledFees; the fee currency is not stated, USDT is the default label.',
          costBasis: 'Hotcoin match results do not report cost basis.',
          settlementDate: 'Hotcoin match results do not report a settlement date.',
          currency: 'Hotcoin match results do not state a quote currency; USDT is the default label.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Hotcoin API keys are deleted by the user in API Management.
  }
}
