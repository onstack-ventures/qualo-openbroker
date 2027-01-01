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

const BROKER_ID = 'WALLBIT';
const BASE_URL = 'https://api.wallbit.io';

type WallbitCredentials = { apiKey: string };

function normalizeCredentials(input: Credentials): WallbitCredentials {
  const apiKey = (typeof input.apiKey === 'string' ? input.apiKey : typeof input.accessToken === 'string' ? input.accessToken : '').trim();
  if (apiKey.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Wallbit requires an API key with the read permission.', { brokerId: BROKER_ID });
  }
  return { apiKey };
}

async function wallbitGet<T>(http: HttpClient, credentials: WallbitCredentials, path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}`,
      headers: { 'X-API-Key': credentials.apiKey, accept: 'application/json' },
      query,
    },
    BROKER_ID,
    [credentials.apiKey],
  );
}

function mapType(value: unknown): TransactionType {
  const text = (optionalString(value) ?? '').toUpperCase();
  if (text.includes('BUY')) return 'buy';
  if (text.includes('SELL')) return 'sell';
  if (text.includes('DEPOSIT') || text.includes('RECEIVE') || text.includes('INFLOW')) return 'deposit';
  if (text.includes('WITHDRAW') || text.includes('SEND') || text.includes('OUTFLOW')) return 'withdrawal';
  if (text.includes('FEE') || text.includes('COMMISSION')) return 'fee';
  if (text.includes('DIVIDEND')) return 'dividend';
  if (text.includes('TRANSFER')) return 'transfer';
  return 'other';
}

function mapStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toUpperCase();
  if (text === 'COMPLETED' || text === 'SETTLED' || text === 'SUCCESS' || text === 'APPROVED') return 'settled';
  if (text === 'PENDING' || text === 'PROCESSING' || text === 'IN_PROGRESS') return 'pending';
  if (text === 'CANCELLED' || text === 'CANCELED' || text === 'FAILED' || text === 'REJECTED') return 'cancelled';
  return 'unknown';
}

function currencyCode(value: unknown): string | null {
  if (value !== null && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return optionalString(row.code) ?? optionalString(row.currency);
  }
  return optionalString(value);
}

/** Wallbit Public API connector, read only. API agents are created self-serve in the Wallbit dashboard with the read permission. */
export class WallbitConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Wallbit',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://developer.wallbit.io/docs/quickstart',
    icon: 'assets/icons/WALLBIT.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'Wallbit uses an X-API-Key.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    await wallbitGet(request.http, credentials, '/api/public/v1/balance/checking');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'wallbit-main', brokerId: BROKER_ID, name: 'Wallbit account', type: 'other', currency: 'USD', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await wallbitGet<unknown>(context.http, credentials, '/api/public/v1/balance/checking');
    const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of asArray(root.data)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = requireString(BROKER_ID, row.currency, 'balance.currency').toUpperCase();
      const cash = optionalDecimalValue(row.balance) ?? '0';
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: cash,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Available checking account balance reported by Wallbit.',
          buyingPower: 'Equal to the available checking balance.',
          marketValue: 'Wallbit checking balances do not include a market value.',
          totalValue: 'Equal to the checking balance.',
        }),
      });
    }
    return output;
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const params: Record<string, string | number | undefined> = { page: 1, limit: Math.min(limit, 50) };
    if (range.fromMs !== null) params.from_date = new Date(range.fromMs).toISOString().slice(0, 10);
    if (range.toMs !== null) params.to_date = new Date(range.toMs).toISOString().slice(0, 10);
    const response = await wallbitGet<unknown>(context.http, credentials, '/api/public/v1/transactions', params);
    const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
    const data = root.data !== null && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : {};
    const output: Transaction[] = [];
    for (const raw of asArray(data.data)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.uuid, 'transaction.uuid');
      const tradeDate = optionalString(row.created_at);
      if (tradeDate === null) continue;
      const type = mapType(row.type);
      const sourceCurrency = currencyCode(row.source_currency) ?? 'USD';
      const destCurrency = currencyCode(row.dest_currency) ?? sourceCurrency;
      const sourceAmount = optionalDecimalValue(row.source_amount);
      const destAmount = optionalDecimalValue(row.dest_amount);
      const currency = type === 'deposit' ? destCurrency : type === 'withdrawal' ? sourceCurrency : destCurrency;
      let amount: string | null = null;
      if (type === 'deposit' || type === 'dividend') amount = destAmount ?? sourceAmount;
      else if (type === 'withdrawal' || type === 'fee') amount = sourceAmount === null ? null : sourceAmount.startsWith('-') ? sourceAmount : `-${sourceAmount}`;
      else amount = sourceAmount === null ? destAmount : sourceAmount.startsWith('-') ? sourceAmount : `-${sourceAmount}`;
      output.push({
        id: `wallbit-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: mapStatus(row.status),
        symbol: null,
        name: optionalString(row.external_address),
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate,
        settlementDate: null,
        description: optionalString(row.comment) ?? optionalString(row.type),
        fieldNotes: notes({
          symbol: 'Wallbit transactions do not include a traded symbol.',
          quantity: 'Wallbit transactions report currency amounts, not asset quantities.',
          price: 'Wallbit transactions do not report a unit price.',
          costBasis: 'Wallbit transactions do not report cost basis.',
          fee: 'Wallbit transactions do not report a separate fee.',
          settlementDate: 'Wallbit transactions report one creation time; use tradeDate.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Wallbit API keys are revoked in the Wallbit dashboard.
  }
}
