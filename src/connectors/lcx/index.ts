import { createHmac } from 'node:crypto';
import { multiplyDecimals } from '../../core/decimal.js';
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

const BROKER_ID = 'LCX';
const BASE_URL = 'https://exchange-api.lcx.com';

type LcxCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): LcxCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'LCX credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

function splitPair(pair: string): { symbol: string; base: string; quote: string } {
  const parts = pair.split('/');
  if (parts.length === 2 && parts[0] && parts[1]) {
    const base = parts[0].toUpperCase();
    const quote = parts[1].toUpperCase();
    return { symbol: `${base}/${quote}`, base, quote };
  }
  return { symbol: pair.toUpperCase(), base: pair.toUpperCase(), quote: 'USD' };
}

function mapSide(value: unknown): TransactionType {
  return (optionalString(value) ?? '').toUpperCase() === 'SELL' ? 'sell' : 'buy';
}

function mapStatus(value: unknown): TransactionStatus {
  const status = (optionalString(value) ?? '').toUpperCase();
  if (status === 'CLOSED' || status === 'FILLED' || status === 'COMPLETED') return 'settled';
  if (status === 'CANCEL' || status === 'CANCELLED' || status === 'REJECTED') return 'cancelled';
  if (status.length > 0) return 'pending';
  return 'unknown';
}

function secondsToIso(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  const ms = value > 1e12 ? value : value * 1000;
  return new Date(ms).toISOString();
}

/** LCX Exchange API connector, read only. API keys are created in the LCX dashboard with Read and/or Write permission; choose Read only. */
export class LcxConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'LCX',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.lcx.com/',
    icon: 'assets/icons/LCX.png',
  };

  private async get<T>(
    http: HttpClient,
    credentials: LcxCredentials,
    path: string,
    query: Record<string, string>,
    now: Date,
  ): Promise<T> {
    const url = new URL(`${BASE_URL}${path}`);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.append(key, value);
    }
    const timestamp = String(now.getTime());
    const signData = `GET${path}{}`;
    const signature = createHmac('sha256', credentials.apiSecret).update(signData).digest('base64');
    const response = await requestJson<T>(
      http,
      {
        url: url.toString(),
        headers: {
          'x-access-key': credentials.apiKey,
          'x-access-sign': signature,
          'x-access-timestamp': timestamp,
        },
      },
      BROKER_ID,
      [credentials.apiKey, credentials.apiSecret, signature],
    );
    if (response !== null && typeof response === 'object') {
      const root = response as Record<string, unknown>;
      const status = optionalString(root.status);
      if (status !== null && status.toLowerCase() !== 'success') {
        const message = optionalString(root.message) ?? 'LCX rejected the request.';
        throw new OpenBrokerError('BROKER_ERROR', message.slice(0, 300), { brokerId: BROKER_ID });
      }
    }
    return response;
  }

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'LCX uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await this.get(request.http, credentials, '/api/balances', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'lcx-main', brokerId: BROKER_ID, name: 'LCX account', type: 'crypto', currency: 'USD', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await this.get<unknown>(context.http, credentials, '/api/balances', {}, context.clock());
    const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
    const rows = asArray(root.data);
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = optionalString(row.coin);
      if (currency === null) continue;
      const balance = row.balance !== null && typeof row.balance === 'object' ? (row.balance as Record<string, unknown>) : {};
      const total = optionalDecimalValue(balance.totalBalance);
      const free = optionalDecimalValue(balance.freeBalance);
      const occupied = optionalDecimalValue(balance.occupiedBalance) ?? '0';
      const cash = total ?? (free !== null ? multiplyDecimals(free, '1') : null);
      if (cash === null || (cash === '0' && (free ?? '0') === '0' && occupied === '0')) continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency: currency.toUpperCase(),
        cash,
        buyingPower: free,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported totalBalance (free plus occupied).',
          buyingPower: 'Reported freeBalance only.',
          marketValue: 'LCX spot balances do not include a market value.',
          totalValue: 'Equal to the reported totalBalance.',
        }),
      });
    }
    return output;
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const maxPages = normalizeMaxPages(query?.maxPages, 5);
    const baseQuery: Record<string, string> = {};
    if (range.fromMs !== null) baseQuery.fromDate = String(range.fromMs);
    if (range.toMs !== null) baseQuery.toDate = String(range.toMs);
    const output: Transaction[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const response = await this.get<unknown>(
        context.http,
        credentials,
        '/api/uHistory',
        { ...baseQuery, offset: String(page) },
        context.clock(),
      );
      const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
      const rows = asArray(root.data);
      for (const raw of rows) {
        if (raw === null || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const id = requireString(BROKER_ID, row.Id, 'trade.Id');
        const tradeDate = secondsToIso(row.CreatedAt);
        if (tradeDate === null) continue;
        const pair = splitPair(optionalString(row.Pair) ?? '');
        const side = mapSide(row.Side);
        const quantity = optionalDecimalValue(row.Amount);
        const price = optionalDecimalValue(row.Price);
        const gross = quantity !== null && price !== null ? multiplyDecimals(quantity, price) : null;
        const amount = gross === null ? null : side === 'sell' ? gross : `-${gross}`;
        output.push({
          id: `lcx-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: side,
          status: mapStatus(row.Status),
          symbol: pair.symbol,
          name: null,
          currency: pair.quote,
          quantity,
          price,
          costBasis: null,
          amount,
          fee: optionalDecimalValue(row.Fee),
          tradeDate,
          settlementDate: null,
          description: `LCX ${side} ${pair.symbol}`,
          fieldNotes: notes({
            name: 'LCX trade history rows do not include an asset name.',
            amount: 'Derived as Amount times Price; negative for buys and positive for sells.',
            costBasis: 'LCX trade history does not report a cost basis.',
            fee: 'Reported in FeeCoin; see feeCurrency note in the response mapping.',
            settlementDate: 'LCX trade history does not report a separate settlement time; use tradeDate.',
          }),
        });
      }
      const totalCount = Number(root.totalCount ?? 0);
      if (rows.length < 100 || (Number.isFinite(totalCount) && page * 100 >= totalCount)) break;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // LCX API keys are managed in the LCX Exchange dashboard.
  }
}
