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

const BROKER_ID = 'GIOTTUS';
const BASE_URL = 'https://api.giottus.com';

type GiottusCredentials = { apiKey: string; apiSecret: string; symbol: string | null };

function normalizeCredentials(input: Credentials): GiottusCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Giottus credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  const symbol = optionalString(input.symbol)?.trim().toUpperCase() ?? null;
  return { apiKey, apiSecret, symbol };
}

async function giottusGet<T>(
  http: ConnectorContext['http'],
  credentials: GiottusCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const params: Record<string, string> = {
    ...query,
    timestamp: String(now.getTime()),
    recvWindow: '5000',
  };
  const queryString = Object.keys(params)
    .sort()
    .map((key) => `${key}=${encodeURIComponent(params[key] ?? '')}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}&signature=${signature}`,
      headers: { 'X-GIOTTUS-APIKEY': credentials.apiKey },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function rowsOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['data', 'trades', 'balances', 'items', 'list']) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
  }
  return [];
}

/** Giottus spot API connector, read only. Self-serve API key with granular read permissions. */
export class GiottusConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Giottus',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.giottus.com',
    icon: 'assets/icons/GIOTTUS.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Giottus uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await giottusGet(request.http, credentials, '/api/v1/wallet', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'giottus-main', brokerId: BROKER_ID, name: 'Giottus account', type: 'crypto', currency: 'INR', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = rowsOf(await giottusGet<unknown>(context.http, credentials, '/api/v1/wallet', {}, context.clock()));
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.asset, 'balance.asset').toUpperCase();
      const free = optionalDecimalValue(raw.free) ?? '0';
      const locked = optionalDecimalValue(raw.locked) ?? '0';
      if (free === '0' && locked === '0') continue;
      const cash = addDecimals(free, locked);
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: free,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of reported free and locked balances.',
          buyingPower: 'Reported free balance.',
          marketValue: 'Giottus wallet balances do not include a market value.',
          totalValue: 'Equal to the wallet balance.',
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
    if (credentials.symbol === null) return [];
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { symbol: credentials.symbol };
    if (range.fromMs !== null) params.startTime = String(range.fromMs);
    if (range.toMs !== null) params.endTime = String(range.toMs);
    const rows = rowsOf(await giottusGet<unknown>(context.http, credentials, '/api/v1/spot/trades', params, context.clock()));
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = isoFromUnix(raw.time, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = raw.isBuyer === true || (optionalString(raw.side) ?? '').toUpperCase() === 'BUY';
      const quantity = absDecimal(optionalDecimalValue(raw.qty) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const quoteQty = optionalDecimalValue(raw.quoteQty) ?? (price === null ? null : multiplyDecimals(price, quantity));
      const symbol = optionalString(raw.symbol)?.toUpperCase() ?? credentials.symbol;
      const commission = optionalDecimalValue(raw.commission);
      output.push({
        id: `giottus-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: optionalString(raw.commissionAsset)?.toUpperCase() ?? (symbol.endsWith('/INR') ? 'INR' : 'USDT'),
        quantity,
        price,
        costBasis: null,
        amount: quoteQty === null ? null : isBuy ? subtractDecimals('0', absDecimal(quoteQty)) : absDecimal(quoteQty),
        fee: commission === null ? null : absDecimal(commission),
        tradeDate,
        settlementDate: null,
        description: `Giottus ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from isBuyer; true is buy, false is sell.',
          amount: 'Uses reported quoteQty, or price × qty when absent; buys are negative and sells positive.',
          fee: 'Reported commission as an absolute value.',
          costBasis: 'Giottus trade history does not report cost basis.',
          settlementDate: 'Giottus spot trades settle immediately.',
          currency: 'Uses commissionAsset when present, otherwise the quote currency from the symbol or USDT.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Giottus API keys are deleted by the user on the Giottus API management page.
  }
}
