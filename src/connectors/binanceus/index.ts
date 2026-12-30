import { createHmac } from 'node:crypto';
import { addDecimals, subtractDecimals } from '../../core/decimal.js';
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
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BINANCE_US';
const BASE_URL = 'https://api.binance.us';

type BinanceUsCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): BinanceUsCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Binance.US credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function binanceUsGet<T>(
  http: ConnectorContext['http'],
  credentials: BinanceUsCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const params: Record<string, string> = { ...query, recvWindow: '5000', timestamp: String(now.getTime()) };
  const queryString = Object.keys(params)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key] ?? '')}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}&signature=${signature}`,
      headers: { 'X-MBX-APIKEY': credentials.apiKey },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function rowsOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data;
    if (Array.isArray(record.withdrawList)) return record.withdrawList;
  }
  return [];
}

function mapDepositStatus(value: unknown): TransactionStatus {
  const text = String(value ?? '').toLowerCase();
  if (text === '0' || text === 'pending') return 'pending';
  if (text === '1' || text === '6' || text === 'success' || text === 'credited') return 'settled';
  return 'unknown';
}

function mapWithdrawStatus(value: unknown): TransactionStatus {
  const text = String(value ?? '').toLowerCase();
  if (text === '6' || text === 'completed' || text === 'success') return 'settled';
  if (text === '0' || text === '2' || text === '4' || text === 'pending' || text === 'processing' || text === 'awaiting') return 'pending';
  if (text === '1' || text === '3' || text === '5' || text === 'cancelled' || text === 'rejected' || text === 'failed') return 'cancelled';
  return 'unknown';
}

function parseApplyTime(value: unknown): string | null {
  const text = optionalString(value);
  if (text === null) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) {
    return optionalIsoTimestamp(BROKER_ID, `${text.replace(' ', 'T')}Z`, 'withdrawal.applyTime');
  }
  return optionalIsoTimestamp(BROKER_ID, text, 'withdrawal.applyTime');
}

/** Binance.US REST API connector, read only. Self-serve API Management keys with reading access can read account balances and wallet histories. */
export class BinanceUsConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Binance.US',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.binance.us/',
    icon: 'assets/icons/BINANCE_US.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Binance.US uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await binanceUsGet(request.http, credentials, '/api/v3/account', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'binance-us-main', brokerId: BROKER_ID, name: 'Binance.US account', type: 'crypto', currency: 'USD', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const account = await binanceUsGet<Record<string, unknown>>(context.http, credentials, '/api/v3/account', {}, context.clock());
    const rows = asArray(account?.balances);
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const asset = requireString(BROKER_ID, raw.asset, 'balance.asset').toUpperCase();
      const free = optionalDecimalValue(raw.free) ?? '0';
      const locked = optionalDecimalValue(raw.locked) ?? '0';
      const total = addDecimals(free, locked);
      if (total === '0' && free === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency: asset,
        cash: total,
        buyingPower: free,
        marketValue: null,
        totalValue: total,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of free and locked balances from GET /api/v3/account.',
          buyingPower: 'Reported free balance.',
          marketValue: 'Binance.US account balances do not include a market value.',
          totalValue: 'Equal to the sum of free and locked balances.',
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
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const output: Transaction[] = [];

    const deposits = rowsOf(
      await binanceUsGet<unknown>(context.http, credentials, '/sapi/v1/capital/deposit/hisrec', {}, context.clock()),
    );
    for (const raw of deposits as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id) ?? optionalString(raw.txId);
      const tradeDate = isoFromUnix(raw.insertTime, 'ms');
      if (id === null || tradeDate === null) continue;
      const amount = optionalDecimalValue(raw.amount);
      const coin = (optionalString(raw.coin) ?? 'UNKNOWN').toUpperCase();
      const network = optionalString(raw.network);
      output.push({
        id: `binance-us-d-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: mapDepositStatus(raw.status),
        symbol: null,
        name: network,
        currency: coin,
        quantity: null,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Binance.US deposit${network ? ` (${network})` : ''}`,
        fieldNotes: notes({
          symbol: 'Binance.US wallet deposits have no trading symbol.',
          amount: 'Deposit amounts are positive.',
          fee: 'Binance.US deposit history does not report a fee.',
          settlementDate: 'Binance.US deposit history reports no settlement date.',
        }),
      });
    }

    const withdrawals = rowsOf(
      await binanceUsGet<unknown>(context.http, credentials, '/sapi/v1/capital/withdraw/history', {}, context.clock()),
    );
    for (const raw of withdrawals as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id) ?? optionalString(raw.txId);
      const tradeDate = parseApplyTime(raw.applyTime);
      if (id === null || tradeDate === null) continue;
      const amount = optionalDecimalValue(raw.amount);
      const coin = (optionalString(raw.coin) ?? 'UNKNOWN').toUpperCase();
      const network = optionalString(raw.network);
      output.push({
        id: `binance-us-w-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapWithdrawStatus(raw.status),
        symbol: null,
        name: network,
        currency: coin,
        quantity: null,
        price: null,
        costBasis: null,
        amount: amount === null ? null : subtractDecimals('0', amount),
        fee: optionalDecimalValue(raw.transactionFee),
        tradeDate,
        settlementDate: null,
        description: `Binance.US withdrawal${network ? ` (${network})` : ''}`,
        fieldNotes: notes({
          symbol: 'Binance.US wallet withdrawals have no trading symbol.',
          amount: 'Withdrawal amounts are negative.',
          fee: 'Reported transactionFee.',
          settlementDate: 'Binance.US withdrawal history reports no settlement date.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Binance.US API keys are deleted by the user in API Management.
  }
}
