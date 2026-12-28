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
  firstString,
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

const BROKER_ID = 'LATOKEN';
const BASE_URL = 'https://api.latoken.com';
const CASH = new Set(['USDT', 'USDC', 'USD', 'EUR', 'TRY', 'BUSD', 'DAI']);

type LatokenCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): LatokenCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'LATOKEN credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function latokenSignedGet<T>(
  http: ConnectorContext['http'],
  credentials: LatokenCredentials,
  path: string,
  query: Record<string, string> = {},
): Promise<T> {
  const queryString = Object.keys(query)
    .sort()
    .map((key) => `${key}=${query[key] ?? ''}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret)
    .update(`GET${path}${queryString}`)
    .digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${queryString.length > 0 ? `?${queryString}` : ''}`,
      headers: { 'X-LA-APIKEY': credentials.apiKey, 'X-LA-SIGNATURE': signature },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

async function latokenCurrencyTags(http: ConnectorContext['http']): Promise<Map<string, string>> {
  const response = await requestJson<unknown>(http, { url: `${BASE_URL}/v2/currency` }, BROKER_ID, []);
  const map = new Map<string, string>();
  for (const raw of asArray(response) as Array<Record<string, unknown>>) {
    if (raw === null || typeof raw !== 'object') continue;
    const id = firstString(raw.id, raw.currencyId);
    const tag = firstString(raw.tag, raw.symbol, raw.name);
    if (id !== null && tag !== null) map.set(id, tag.toUpperCase());
  }
  return map;
}

function currencyTag(map: Map<string, string>, value: unknown): string {
  const id = requireString(BROKER_ID, value, 'currency');
  return map.get(id) ?? id.toUpperCase();
}

/** LATOKEN API v2 connector, read only. Read-only keys are available for all users. */
export class LatokenConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'LATOKEN',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.latoken.com/doc/v2',
    icon: 'assets/icons/LATOKEN.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'LATOKEN uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await latokenSignedGet(request.http, credentials, '/v2/auth/account', { zeros: 'false' });
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'latoken-main', brokerId: BROKER_ID, name: 'LATOKEN account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const [accounts, tags] = await Promise.all([
      latokenSignedGet<unknown>(context.http, credentials, '/v2/auth/account', { zeros: 'false' }),
      latokenCurrencyTags(context.http),
    ]);
    const updatedAt = context.clock().toISOString();
    const totals = new Map<string, { available: string; blocked: string }>();
    for (const raw of asArray(accounts) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const status = optionalString(raw.status);
      if (status !== null && status !== 'ACCOUNT_STATUS_ACTIVE') continue;
      const currency = currencyTag(tags, raw.currency);
      const current = totals.get(currency) ?? { available: '0', blocked: '0' };
      current.available = addDecimals(current.available, optionalDecimalValue(raw.available) ?? '0');
      current.blocked = addDecimals(current.blocked, optionalDecimalValue(raw.blocked) ?? '0');
      totals.set(currency, current);
    }
    const output: Balance[] = [];
    for (const [currency, total] of [...totals.entries()].sort(([left], [right]) => left.localeCompare(right))) {
      const cash = addDecimals(total.available, total.blocked);
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: total.available,
        marketValue: null,
        totalValue: cash,
        updatedAt,
        fieldNotes: notes({
          cash: 'Sum of available and blocked across the active accounts for this currency.',
          buyingPower: 'Sum of available balances across the active accounts.',
          marketValue: 'LATOKEN balances do not include a market value.',
          totalValue: 'Equal to available plus blocked.',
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
          currency: 'LATOKEN balances do not give a quote currency; USDT is the default label.',
          price: 'LATOKEN balances do not return a unit price.',
          averagePrice: 'LATOKEN balances do not return an average cost.',
          costBasis: 'LATOKEN balances do not return cost basis.',
          marketValue: 'LATOKEN balances do not return a market value.',
          unrealizedPnl: 'LATOKEN balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = Math.min(normalizeLimit(query?.limit, 100), 1000);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { limit: String(limit) };
    if (range.fromMs !== null) params.from = String(range.fromMs);
    const [rows, tags] = await Promise.all([
      latokenSignedGet<unknown>(context.http, credentials, '/v2/auth/trade', params),
      latokenCurrencyTags(context.http),
    ]);
    const output: Transaction[] = [];
    for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id);
      const tradeDate = isoFromUnix(raw.timestamp, 'ms');
      if (id === null || tradeDate === null) continue;
      const direction = (optionalString(raw.direction) ?? '').toUpperCase();
      const isBuy = direction.includes('BUY');
      const quantity = absDecimal(optionalDecimalValue(raw.quantity) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const cost = optionalDecimalValue(raw.cost) ?? (price === null ? null : multiplyDecimals(price, quantity));
      const base = currencyTag(tags, raw.baseCurrency);
      const quote = currencyTag(tags, raw.quoteCurrency);
      const symbol = `${base}/${quote}`;
      const fee = optionalDecimalValue(raw.fee);
      output.push({
        id: `latoken-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: quote,
        quantity,
        price,
        costBasis: null,
        amount: cost === null ? null : isBuy ? subtractDecimals('0', absDecimal(cost)) : absDecimal(cost),
        fee: fee === null ? null : absDecimal(fee),
        tradeDate,
        settlementDate: null,
        description: `LATOKEN ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from direction; TRADE_DIRECTION_BUY is buy, TRADE_DIRECTION_SELL is sell.',
          amount: 'Uses the reported cost, signed negative for buys and positive for sells.',
          fee: 'Reported fee as an absolute value.',
          costBasis: 'LATOKEN trades do not report cost basis.',
          settlementDate: 'LATOKEN trades do not report a settlement date.',
          currency: 'Quote currency from the trade pair.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // LATOKEN API keys are revoked by the user in Profile > API Keys.
  }
}
