import { createHmac } from 'node:crypto';
import { absDecimal, addDecimals, subtractDecimals } from '../../core/decimal.js';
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
  TransactionType,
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

const BROKER_ID = 'COINSPH';
const BASE_URL = 'https://api.pro.coins.ph';
const CASH = new Set(['PHP', 'USD', 'USDT', 'USDC', 'BUSD', 'DAI']);

type CoinsphCredentials = { apiKey: string; apiSecret: string; token: string | null };

function normalizeCredentials(input: Credentials): CoinsphCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Coins.ph credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, token: optionalString(input.token)?.toUpperCase() ?? null };
}

async function coinsphGet<T>(
  http: ConnectorContext['http'],
  credentials: CoinsphCredentials,
  path: string,
  query: Array<[string, string]> = [],
  now: Date = new Date(),
): Promise<T> {
  const entries: Array<[string, string]> = [
    ...query,
    ['recvWindow', '5000'],
    ['timestamp', String(now.getTime())],
  ];
  const queryString = entries.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}&signature=${signature}`,
      headers: { 'X-COINS-APIKEY': credentials.apiKey },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function mapStatus(value: string | null): TransactionStatus {
  const text = (value ?? '').toLowerCase();
  if (text === 'success' || text === 'settled' || text === 'completed' || text === 'done') return 'settled';
  if (text === 'pending' || text === 'processing') return 'pending';
  if (text === 'failed' || text === 'cancel' || text === 'cancelled' || text === 'canceled') return 'cancelled';
  return 'unknown';
}

function mapType(value: string | null, changed: string | null): TransactionType {
  const text = (value ?? '').toLowerCase();
  if (text.includes('deposit')) return 'deposit';
  if (text.includes('withdraw')) return 'withdrawal';
  if (text.includes('trade') || text.includes('convert')) return 'other';
  if (text.includes('fee')) return 'fee';
  if (text.includes('transfer')) return 'transfer';
  if (changed !== null && changed.startsWith('-')) return 'withdrawal';
  return 'other';
}

/** Coins.ph REST API connector, read only. Self-serve API key with selectable Read only permission. */
export class CoinsphConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Coins.ph',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.coins.ph/rest-api/',
    icon: 'assets/icons/COINSPH.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Coins.ph uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await coinsphGet(request.http, credentials, '/openapi/v1/account', [], request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'coinsph-main', brokerId: BROKER_ID, name: 'Coins.ph spot account', type: 'crypto', currency: 'PHP', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await coinsphGet<{ balances?: unknown; token?: unknown }>(
      context.http,
      credentials,
      '/openapi/v1/account',
      [],
      context.clock(),
    );
    const rows = asArray(data?.balances) as Array<Record<string, unknown>>;
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.asset, 'account.balances.asset').toUpperCase();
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
          marketValue: 'Coins.ph balances do not include a market value.',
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
        currency: 'PHP',
        quantity: absDecimal(balance.cash),
        side: 'long' as const,
        price: null,
        averagePrice: null,
        costBasis: null,
        marketValue: null,
        unrealizedPnl: null,
        asOf: now,
        fieldNotes: notes({
          currency: 'Coins.ph balances do not give a quote currency; PHP is the default label.',
          price: 'Coins.ph balances do not return a unit price.',
          averagePrice: 'Coins.ph balances do not return an average cost.',
          costBasis: 'Coins.ph balances do not return cost basis.',
          marketValue: 'Coins.ph balances do not return a market value.',
          unrealizedPnl: 'Coins.ph balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    if (credentials.token === null) return [];
    const limit = Math.min(normalizeLimit(query?.limit, 100), 100);
    const range = parseQueryRange(query);
    const params: Array<[string, string]> = [
      ['tokenId', credentials.token],
      ['pageNum', '1'],
      ['pageSize', String(limit)],
    ];
    if (range.fromMs !== null) params.push(['startTime', String(range.fromMs)]);
    if (range.toMs !== null) params.push(['endTime', String(range.toMs)]);
    const data = await coinsphGet<{ transfers?: unknown }>(
      context.http,
      credentials,
      '/openapi/v1/asset/transaction/history',
      params,
      context.clock(),
    );
    const rows = asArray(data?.transfers) as Array<Record<string, unknown>>;
    const output: Transaction[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.txId);
      const tradeDate = isoFromUnix(raw.time, 'ms');
      if (id === null || tradeDate === null) continue;
      const subject = optionalString(raw.bizSubject);
      const changedRaw = optionalDecimalValue(raw.changed);
      const changed = changedRaw === null ? null : changedRaw.startsWith('-') ? changedRaw : `+${changedRaw}`;
      const signed = changedRaw ?? '0';
      const type = mapType(subject, signed);
      const currency = (optionalString(raw.tokenId) ?? credentials.token).toUpperCase();
      const quantity = absDecimal(signed);
      output.push({
        id: `coinsph-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: mapStatus(optionalString(raw.status)),
        symbol: currency,
        name: currency,
        currency,
        quantity,
        price: null,
        costBasis: null,
        amount: type === 'withdrawal' || signed.startsWith('-') ? subtractDecimals('0', quantity) : quantity,
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Coins.ph ${subject ?? 'transaction'} ${currency}`,
        fieldNotes: notes({
          type: 'Mapped from bizSubject; deposits, withdrawals, transfers, fees and other balance changes.',
          amount: 'Reported changed amount; negative values decrease the balance.',
          price: 'Coins.ph transaction history does not report a price.',
          costBasis: 'Coins.ph transaction history does not report cost basis.',
          settlementDate: 'Coins.ph transaction history does not report a settlement date.',
          fee: 'Coins.ph transaction history does not report a separate fee field.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Coins.ph API keys are deleted by the user under Settings > General > API Management.
  }
}
