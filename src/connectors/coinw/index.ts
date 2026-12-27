import { createHmac, randomUUID } from 'node:crypto';
import { absDecimal, multiplyDecimals, subtractDecimals } from '../../core/decimal.js';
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

const BROKER_ID = 'COINW';
const BASE_URL = 'https://api.coinw.com';
const CASH = new Set(['USDT', 'USDC', 'USD', 'EUR', 'CWT', 'BUSD', 'DAI']);

type CoinwCredentials = { apiKey: string; apiSecret: string; pair: string | null };

function normalizeCredentials(input: Credentials): CoinwCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'CoinW credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  const pair = optionalString(input.currencyPair) ?? optionalString(input.symbol);
  return { apiKey, apiSecret, pair: pair?.toUpperCase() ?? null };
}

async function coinwPrivate<T>(
  http: ConnectorContext['http'],
  credentials: CoinwCredentials,
  command: string,
  params: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const all: Record<string, string> = {
    ...params,
    api_key: credentials.apiKey,
    nonce: randomUUID(),
    timestamp: String(now.getTime()),
  };
  const signPairs: Array<[string, string]> = [...Object.entries(all), ['command', command]];
  signPairs.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  const payload = signPairs.map(([key, value]) => `${key}=${value}`).join('&');
  const sign = createHmac('sha256', credentials.apiSecret).update(payload).digest('hex').toUpperCase();
  const queryString = new URLSearchParams(all).toString();
  const response = await requestJson<Record<string, unknown>>(
    http,
    {
      url: `${BASE_URL}/api/v1/private?command=${encodeURIComponent(command)}&sign=${sign}&${queryString}`,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, sign],
  );
  const code = response.code;
  const codeText = typeof code === 'string' ? code : typeof code === 'number' ? String(code) : null;
  if (codeText !== null && codeText !== '200') {
    throw new OpenBrokerError('BROKER_ERROR', optionalString(response.msg) ?? 'CoinW rejected the request.', {
      brokerId: BROKER_ID,
      details: { coinwCode: codeText },
    });
  }
  return response.data as T;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function mapStatus(value: string | null): TransactionStatus {
  if (value === '3') return 'settled';
  if (value === '1' || value === '2') return 'pending';
  if (value === '4') return 'cancelled';
  return 'unknown';
}

/** CoinW Spot API connector, read only. Self-serve API key with read-only access by default. */
export class CoinwConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'CoinW',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.coinw.com/api-doc/en/spot-trading/account/get-spot-account-balance',
    icon: 'assets/icons/COINW.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'CoinW uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await coinwPrivate(request.http, credentials, 'returnBalances', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'coinw-main', brokerId: BROKER_ID, name: 'CoinW spot account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = asRecord(await coinwPrivate<unknown>(context.http, credentials, 'returnBalances', {}, context.clock()));
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const [currencyRaw, raw] of Object.entries(data)) {
      const currency = currencyRaw.toUpperCase();
      const amount = optionalDecimalValue(raw) ?? '0';
      if (amount === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: amount,
        buyingPower: amount,
        marketValue: null,
        totalValue: amount,
        updatedAt,
        fieldNotes: notes({
          cash: 'Reported spot balance.',
          buyingPower: 'Reported spot balance.',
          marketValue: 'CoinW spot balances do not include a market value.',
          totalValue: 'Equal to the reported spot balance.',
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
          currency: 'CoinW spot balances do not give a quote currency; USDT is the default label.',
          price: 'CoinW spot balances do not return a unit price.',
          averagePrice: 'CoinW spot balances do not return an average cost.',
          costBasis: 'CoinW spot balances do not return cost basis.',
          marketValue: 'CoinW spot balances do not return a market value.',
          unrealizedPnl: 'CoinW spot balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    if (credentials.pair === null) return [];
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { currencyPair: credentials.pair };
    if (range.fromMs !== null) params.startAt = String(range.fromMs);
    if (range.toMs !== null) params.endAt = String(range.toMs);
    const data = await coinwPrivate<unknown>(context.http, credentials, 'returnUTradeHistory', params, context.clock());
    const rows = asArray(data) as Array<Record<string, unknown>>;
    const output: Transaction[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.tradeID === undefined ? undefined : String(raw.tradeID));
      const tradeDate = isoFromUnix(raw.date, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = (optionalString(raw.type) ?? '').toLowerCase() === 'buy' || (optionalString(raw.type) ?? '') === '0';
      const price = optionalDecimalValue(raw.prize) ?? optionalDecimalValue(raw.price);
      const quantity = optionalDecimalValue(raw.success_count) ?? optionalDecimalValue(raw.successCount) ?? '0';
      const total = price === null ? null : multiplyDecimals(price, quantity);
      const symbolRaw = credentials.pair;
      output.push({
        id: `coinw-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: mapStatus(optionalString(raw.status === undefined ? undefined : String(raw.status))),
        symbol: symbolRaw,
        name: symbolRaw,
        currency: 'USDT',
        quantity: absDecimal(quantity),
        price,
        costBasis: null,
        amount: total === null ? null : isBuy ? subtractDecimals('0', absDecimal(total)) : absDecimal(total),
        fee: optionalDecimalValue(raw.fee),
        tradeDate,
        settlementDate: null,
        description: `CoinW ${isBuy ? 'buy' : 'sell'} ${absDecimal(quantity)} ${symbolRaw}`,
        fieldNotes: notes({
          type: 'Mapped from type; buy or 0 is buy, other values are sell.',
          amount: 'Derived as prize × success_count; buys are negative and sells positive.',
          fee: 'Reported fee; the fee currency is not stated, USDT is the default label.',
          costBasis: 'CoinW trade history does not report cost basis.',
          settlementDate: 'CoinW trade history does not report a settlement date.',
          currency: 'CoinW trade history does not state a quote currency; USDT is the default label.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // CoinW API keys are deleted by the user in API Management.
  }
}
