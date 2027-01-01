import { createHash, createHmac } from 'node:crypto';
import { addDecimals, multiplyDecimals } from '../../core/decimal.js';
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
  normalizeMaxPages,
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BIT2ME';
const BASE_URL = 'https://gateway.bit2me.com';

type Bit2MeCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): Bit2MeCredentials {
  const apiKey = (typeof input.apiKey === 'string' ? input.apiKey : typeof input.accessKey === 'string' ? input.accessKey : '').trim();
  const apiSecret = (typeof input.apiSecret === 'string' ? input.apiSecret : typeof input.secretKey === 'string' ? input.secretKey : '').trim();
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Bit2Me credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function bit2meGet<T>(
  http: HttpClient,
  credentials: Bit2MeCredentials,
  path: string,
  query: Record<string, string | number | undefined>,
  now: Date,
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.append(key, String(value));
  }
  const suffix = search.toString();
  const pathWithQuery = `${path}${suffix.length > 0 ? `?${suffix}` : ''}`;
  const nonce = String(now.getTime());
  const digest = createHash('sha256').update(`${nonce}:${pathWithQuery}`).digest();
  const signature = createHmac('sha512', credentials.apiSecret).update(digest).digest('base64');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${pathWithQuery}`,
      headers: {
        'x-api-key': credentials.apiKey,
        'x-nonce': nonce,
        'api-signature': signature,
        accept: 'application/json',
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function mapType(value: unknown, subtype: unknown): TransactionType {
  const text = `${optionalString(value) ?? ''} ${optionalString(subtype) ?? ''}`.toLowerCase();
  if (text.includes('purchase') || text.includes('buy')) return 'buy';
  if (text.includes('sale') || text.includes('sell')) return 'sell';
  if (text.includes('deposit')) return 'deposit';
  if (text.includes('withdraw')) return 'withdrawal';
  if (text.includes('fee') || text.includes('commission')) return 'fee';
  if (text.includes('transfer') || text.includes('swap')) return 'transfer';
  return 'other';
}

function mapStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'completed' || text === 'finished' || text === 'settled') return 'settled';
  if (text === 'pending' || text === 'processing' || text === 'open') return 'pending';
  if (text === 'cancelled' || text === 'canceled' || text === 'failed' || text === 'rejected') return 'cancelled';
  return 'unknown';
}

function objectOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/** Bit2Me Wallet API connector, read only. API keys are created self-serve with the Read permission only. */
export class Bit2MeConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Bit2Me',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.bit2me.com/docs/wallet/rest-overview',
    icon: 'assets/icons/BIT2ME.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'Bit2Me uses an API key and secret.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    await bit2meGet(request.http, credentials, '/v1/wallet/pocket', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'bit2me-main', brokerId: BROKER_ID, name: 'Bit2Me wallet', type: 'crypto', currency: 'EUR', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = await bit2meGet<unknown>(context.http, credentials, '/v1/wallet/pocket', {}, context.clock());
    const merged = new Map<string, { cash: string; available: string }>();
    for (const raw of asArray(rows)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = requireString(BROKER_ID, row.currency, 'pocket.currency').toUpperCase();
      const available = optionalDecimalValue(row.balance) ?? '0';
      const blocked = optionalDecimalValue(row.blockedBalance) ?? '0';
      const total = addDecimals(available, blocked);
      const current = merged.get(currency) ?? { cash: '0', available: '0' };
      merged.set(currency, { cash: addDecimals(current.cash, total), available: addDecimals(current.available, available) });
    }
    const now = context.clock().toISOString();
    return Array.from(merged.entries()).filter(([, values]) => values.cash !== '0' || values.available !== '0').map(([currency, values]) => ({
      accountId,
      brokerId: BROKER_ID,
      currency,
      cash: values.cash,
      buyingPower: values.available,
      marketValue: null,
      totalValue: values.cash,
      updatedAt: now,
      fieldNotes: notes({
        cash: 'Sum of pocket balance and blockedBalance across pockets of the same currency.',
        buyingPower: 'Sum of unblocked pocket balances.',
        marketValue: 'Bit2Me pockets report asset quantities without a quote-currency market value.',
        totalValue: 'Equal to balance plus blockedBalance.',
      }),
    }));
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const maxPages = normalizeMaxPages(query?.maxPages, 5);
    const output: Transaction[] = [];
    let cursor: string | undefined;
    for (let page = 1; page <= maxPages; page += 1) {
      const response = await bit2meGet<unknown>(context.http, credentials, '/v3/wallet/transaction', { limit: Math.min(limit, 100), cursor }, context.clock());
      const root = objectOf(response);
      const rows = asArray(root.data);
      for (const raw of rows) {
        if (raw === null || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const id = requireString(BROKER_ID, row.id, 'transaction.id');
        const tradeDate = optionalString(row.date) ?? optionalString(row.createdAt) ?? optionalString(row.updatedAt);
        if (tradeDate === null) continue;
        const type = mapType(row.type, row.subtype);
        const origin = objectOf(row.origin);
        const destination = objectOf(row.destination);
        const denomination = objectOf(row.denomination);
        const fee = objectOf(row.fee);
        const flip = objectOf(fee.flip);
        const originCurrency = optionalString(origin.currency)?.toUpperCase() ?? null;
        const destCurrency = optionalString(destination.currency)?.toUpperCase() ?? null;
        const currency = type === 'buy' || type === 'withdrawal' ? originCurrency ?? destCurrency ?? 'EUR' : destCurrency ?? originCurrency ?? 'EUR';
        const quantity = type === 'buy' ? optionalDecimalValue(destination.amount) : type === 'sell' ? optionalDecimalValue(origin.amount) : null;
        const price = optionalDecimalValue(objectOf(destination.rate).value) ?? optionalDecimalValue(objectOf(origin.rate).value);
        const sourceAmount = optionalDecimalValue(origin.amount) ?? optionalDecimalValue(denomination.amount);
        const destAmount = optionalDecimalValue(destination.amount);
        const amount = type === 'buy' || type === 'withdrawal' || type === 'fee'
          ? (sourceAmount === null ? null : `-${sourceAmount.replace(/^-/, '')}`)
          : destAmount ?? sourceAmount;
        output.push({
          id: `bit2me-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type,
          status: mapStatus(row.status),
          symbol: originCurrency !== null && destCurrency !== null && originCurrency !== destCurrency ? `${originCurrency}/${destCurrency}` : destCurrency ?? originCurrency,
          name: optionalString(row.concept),
          currency,
          quantity,
          price,
          costBasis: null,
          amount,
          fee: optionalDecimalValue(flip.amount),
          tradeDate,
          settlementDate: optionalString(row.completedAt),
          description: optionalString(row.method) ?? optionalString(row.subtype) ?? optionalString(row.type),
          fieldNotes: notes({
            symbol: 'Built from origin and destination currencies when they differ.',
            quantity: 'Uses destination amount for buys and origin amount for sells.',
            price: 'Uses the reported destination or origin rate value.',
            costBasis: 'Bit2Me wallet transactions do not report cost basis.',
            amount: 'Uses origin amount for buys and withdrawals, destination amount for inflows.',
            fee: 'Uses fee.flip.amount when present.',
          }),
        });
      }
      const pageInfo = objectOf(root.pageInfo);
      const endCursor = optionalString(pageInfo.endCursor);
      if (pageInfo.hasNextPage !== true || endCursor === null) break;
      cursor = endCursor;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Bit2Me API keys are managed in the Bit2Me account security settings.
  }
}
