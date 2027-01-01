import { absDecimal, addDecimals, multiplyDecimals } from '../../core/decimal.js';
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
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'COINJAR';
const BASE_URL = 'https://api.exchange.coinjar.com';
const QUOTES = ['USDT', 'USDC', 'AUD', 'USD', 'EUR', 'GBP', 'NZD', 'SGD'];

type CoinJarCredentials = { accessToken: string };

function normalizeCredentials(input: Credentials): CoinJarCredentials {
  const accessToken = (typeof input.accessToken === 'string' ? input.accessToken : typeof input.apiKey === 'string' ? input.apiKey : '').trim();
  if (accessToken.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'CoinJar requires an API token with read scope.', { brokerId: BROKER_ID });
  }
  return { accessToken };
}

async function coinjarGet<T>(http: HttpClient, credentials: CoinJarCredentials, path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}`,
      headers: { Authorization: `Bearer ${credentials.accessToken}`, accept: 'application/json' },
      query,
    },
    BROKER_ID,
    [credentials.accessToken],
  );
}

function splitProduct(product: string): { symbol: string; base: string; quote: string } {
  const upper = product.toUpperCase();
  for (const quote of QUOTES) {
    if (upper.endsWith(quote) && upper.length > quote.length) {
      const base = upper.slice(0, -quote.length);
      return { symbol: `${base}/${quote}`, base, quote };
    }
  }
  return { symbol: upper, base: upper, quote: 'USD' };
}

function mapTransferType(value: unknown): TransactionType {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text.includes('deposit')) return 'deposit';
  if (text.includes('withdraw')) return 'withdrawal';
  return 'other';
}

function mapStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'settled' || text === 'completed' || text === 'processed') return 'settled';
  if (text === 'pending' || text === 'processing') return 'pending';
  if (text === 'cancelled' || text === 'failed') return 'cancelled';
  return 'unknown';
}

/** CoinJar Exchange connector, read only. API tokens are created in CoinJar Exchange settings with read scope; a read-only token is enough. */
export class CoinJarConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'CoinJar',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.exchange.coinjar.com/reference/getting-started-trading-api',
    icon: 'assets/icons/COINJAR.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'CoinJar uses a Bearer API token.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    await coinjarGet(request.http, credentials, '/accounts');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'coinjar-main', brokerId: BROKER_ID, name: 'CoinJar Exchange account', type: 'crypto', currency: 'AUD', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = await coinjarGet<unknown>(context.http, credentials, '/accounts');
    const merged = new Map<string, { cash: string; available: string }>();
    for (const raw of asArray(rows)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = requireString(BROKER_ID, row.asset_code, 'account.asset_code').toUpperCase();
      const cash = optionalDecimalValue(row.balance) ?? '0';
      const available = optionalDecimalValue(row.available) ?? cash;
      const current = merged.get(currency) ?? { cash: '0', available: '0' };
      merged.set(currency, { cash: addDecimals(current.cash, cash), available: addDecimals(current.available, available) });
    }
    const now = context.clock().toISOString();
    return Array.from(merged.entries()).map(([currency, values]) => ({
      accountId,
      brokerId: BROKER_ID,
      currency,
      cash: values.cash,
      buyingPower: values.available,
      marketValue: null,
      totalValue: values.cash,
      updatedAt: now,
      fieldNotes: notes({
        cash: 'Reported account balance, summed across CoinJar accounts in the same asset.',
        buyingPower: 'Reported available balance.',
        marketValue: 'CoinJar accounts report asset quantities without a quote-currency market value.',
        totalValue: 'Equal to the reported balance.',
      }),
    }));
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const balances = await this.getBalances(context, accountId);
    const now = context.clock().toISOString();
    return balances.map((balance) => ({
      id: `${accountId}:${balance.currency}`,
      accountId,
      brokerId: BROKER_ID,
      symbol: balance.currency,
      name: balance.currency,
      assetClass: 'crypto' as const,
      currency: balance.currency,
      quantity: absDecimal(balance.cash),
      side: 'long' as const,
      price: null,
      averagePrice: null,
      costBasis: null,
      marketValue: null,
      unrealizedPnl: null,
      asOf: now,
      fieldNotes: notes({
        currency: 'CoinJar spot holdings use the asset itself as currency.',
        price: 'CoinJar accounts do not return a price per unit.',
        averagePrice: 'CoinJar accounts do not return an average cost.',
        costBasis: 'CoinJar accounts do not return cost basis.',
        marketValue: 'CoinJar accounts do not return a quote-currency market value.',
        unrealizedPnl: 'CoinJar accounts do not return unrealized profit and loss.',
      }),
    }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const fills = await coinjarGet<unknown>(context.http, credentials, '/fills');
    const transfers = await coinjarGet<unknown>(context.http, credentials, '/transfers');
    const output: Transaction[] = [];
    for (const raw of asArray(fills)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const tid = requireString(BROKER_ID, row.tid === undefined ? undefined : String(row.tid), 'fill.tid');
      const product = requireString(BROKER_ID, row.product_id, 'fill.product_id');
      const pair = splitProduct(product);
      const side = (optionalString(row.side) ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
      const quantity = absDecimal(optionalDecimalValue(row.size) ?? '0');
      const price = optionalDecimalValue(row.price);
      const value = optionalDecimalValue(row.value) ?? (price === null ? null : multiplyDecimals(price, quantity));
      const tradeDate = requireString(BROKER_ID, row.timestamp, 'fill.timestamp');
      output.push({
        id: `coinjar-fill-${tid}`,
        accountId,
        brokerId: BROKER_ID,
        type: side,
        status: 'settled',
        symbol: pair.symbol,
        name: pair.symbol,
        currency: pair.quote,
        quantity,
        price,
        costBasis: null,
        amount: value === null ? null : side === 'sell' ? absDecimal(value) : `-${absDecimal(value)}`,
        fee: optionalDecimalValue(row.estimated_fee),
        tradeDate,
        settlementDate: null,
        description: `CoinJar ${side} ${quantity} ${pair.symbol}`,
        fieldNotes: notes({
          symbol: 'Parsed from product_id using the documented quote assets.',
          amount: 'Reported fill value, negative for buys and positive for sells.',
          fee: 'Reported estimated_fee; the final fee may differ.',
          costBasis: 'CoinJar fills do not report cost basis.',
          settlementDate: 'CoinJar fills do not report a settlement date.',
        }),
      });
    }
    for (const raw of asArray(transfers)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.uuid, 'transfer.uuid');
      const tradeDate = optionalString(row.created_at) ?? optionalString(row.processed_at);
      if (tradeDate === null) continue;
      const type = mapTransferType(row.type);
      const currency = requireString(BROKER_ID, row.asset_code, 'transfer.asset_code').toUpperCase();
      const amount = optionalDecimalValue(row.amount) ?? '0';
      output.push({
        id: `coinjar-transfer-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: mapStatus(optionalString(row.status) ?? 'settled'),
        symbol: null,
        name: null,
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: type === 'withdrawal' ? `-${absDecimal(amount)}` : absDecimal(amount),
        fee: null,
        tradeDate,
        settlementDate: optionalString(row.processed_at),
        description: `CoinJar ${type} ${amount} ${currency}`,
        fieldNotes: notes({
          symbol: 'CoinJar transfers do not include a traded symbol.',
          quantity: 'CoinJar transfers report the asset amount in amount.',
          price: 'CoinJar transfers do not report a unit price.',
          costBasis: 'CoinJar transfers do not report cost basis.',
          fee: 'CoinJar transfers do not report a fee.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // CoinJar API tokens are revoked in CoinJar Exchange settings.
  }
}
