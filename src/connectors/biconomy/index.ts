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

const BROKER_ID = 'BICONOMY';
const BASE_URL = 'https://api.biconomy.com';
const CASH = new Set(['USDT', 'USDC', 'USD', 'EUR', 'BUSD', 'DAI']);

type BiconomyCredentials = { apiKey: string; apiSecret: string; symbol: string | null };

function normalizeCredentials(input: Credentials): BiconomyCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Biconomy credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, symbol: optionalString(input.symbol)?.toUpperCase() ?? null };
}

async function biconomyGet<T>(
  http: ConnectorContext['http'],
  credentials: BiconomyCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const timestamp = String(now.getTime());
  const sorted = Object.keys(query)
    .sort()
    .map((key) => `${key}=${query[key] ?? ''}`)
    .join('&');
  const payload = sorted.length > 0 ? `${sorted}&timestamp=${timestamp}` : `timestamp=${timestamp}`;
  const signature = createHmac('sha256', credentials.apiSecret).update(payload).digest('hex');
  const search = new URLSearchParams(query).toString();
  const response = await requestJson<Record<string, unknown>>(
    http,
    {
      url: `${BASE_URL}${path}${search.length > 0 ? `?${search}` : ''}`,
      headers: {
        'X-API-KEY': credentials.apiKey,
        'X-API-SIGN': signature,
        'X-API-TIMESTAMP': timestamp,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
  const code = optionalDecimalValue(response.code);
  if (code !== null && Number(code) !== 0) {
    throw new OpenBrokerError('BROKER_ERROR', optionalString(response.message) ?? 'Biconomy rejected the request.', {
      brokerId: BROKER_ID,
      details: { biconomyCode: String(code) },
    });
  }
  return response.data as T;
}

/** Biconomy V3 spot API connector, read only. Keys can be limited to asset.read and spot.read. */
export class BiconomyConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Biconomy',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://github.com/BiconomyOfficial/APIDocs',
    icon: 'assets/icons/BICONOMY.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Biconomy uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await biconomyGet(request.http, credentials, '/api/v3/account/assets', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'biconomy-main', brokerId: BROKER_ID, name: 'Biconomy spot account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = await biconomyGet<unknown>(context.http, credentials, '/api/v3/account/assets', {}, context.clock());
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.coin, 'asset.coin').toUpperCase();
      const available = optionalDecimalValue(raw.available) ?? '0';
      const freeze = optionalDecimalValue(raw.freeze) ?? '0';
      const cash = addDecimals(available, freeze);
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
          cash: 'Derived as available plus freeze.',
          buyingPower: 'Reported available balance.',
          marketValue: 'Biconomy spot balances do not include a market value.',
          totalValue: 'Equal to available plus freeze.',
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
          currency: 'Biconomy spot balances do not give a quote currency; USDT is the default label.',
          price: 'Biconomy spot balances do not return a unit price.',
          averagePrice: 'Biconomy spot balances do not return an average cost.',
          costBasis: 'Biconomy spot balances do not return cost basis.',
          marketValue: 'Biconomy spot balances do not return a market value.',
          unrealizedPnl: 'Biconomy spot balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = Math.min(normalizeLimit(query?.limit, 100), 100);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { page: '1', pageSize: String(limit) };
    if (credentials.symbol !== null) params.symbol = credentials.symbol;
    if (range.fromMs !== null) params.startTime = String(range.fromMs);
    if (range.toMs !== null) params.endTime = String(range.toMs);
    const rows = await biconomyGet<unknown>(context.http, credentials, '/api/v3/trade/myTrades', params, context.clock());
    const output: Transaction[] = [];
    for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = isoFromUnix(raw.time, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = (optionalString(raw.side) ?? '').toUpperCase() === 'BUY';
      const quantity = absDecimal(optionalDecimalValue(raw.amount) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const total = optionalDecimalValue(raw.total) ?? (price === null ? null : multiplyDecimals(price, quantity));
      const symbol = optionalString(raw.symbol)?.toUpperCase() ?? credentials.symbol ?? 'UNKNOWN';
      const fee = optionalDecimalValue(raw.fee);
      output.push({
        id: `biconomy-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: symbol.split('_')[1] ?? 'USDT',
        quantity,
        price,
        costBasis: null,
        amount: total === null ? null : isBuy ? subtractDecimals('0', absDecimal(total)) : absDecimal(total),
        fee: fee === null ? null : absDecimal(fee),
        tradeDate,
        settlementDate: null,
        description: `Biconomy ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from side; BUY is buy, SELL is sell.',
          amount: 'Uses the reported total, or price × amount when total is absent; buys are negative and sells positive.',
          fee: 'Reported fee as an absolute value.',
          costBasis: 'Biconomy trade history does not report cost basis.',
          settlementDate: 'Biconomy trade history does not report a settlement date.',
          currency: 'Quote asset from the symbol (BTC_USDT gives USDT).',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Biconomy API keys are deleted by the user in API Management.
  }
}
