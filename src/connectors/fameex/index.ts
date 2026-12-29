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

const BROKER_ID = 'FAMEEX';
const BASE_URL = 'https://openapi.fameex.com';

type FameexCredentials = { apiKey: string; apiSecret: string; symbol: string | null };

function normalizeCredentials(input: Credentials): FameexCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'FameEX credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  const symbol = optionalString(input.symbol)?.trim().toUpperCase() ?? null;
  return { apiKey, apiSecret, symbol };
}

async function fameexGet<T>(
  http: ConnectorContext['http'],
  credentials: FameexCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const search = new URLSearchParams(query).toString();
  const requestPath = `${path}${search.length > 0 ? `?${search}` : ''}`;
  const timestamp = String(now.getTime());
  const signature = createHmac('sha256', credentials.apiSecret).update(`${timestamp}GET${requestPath}`).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${requestPath}`,
      headers: {
        'Content-Type': 'application/json',
        'X-CH-TS': timestamp,
        'X-CH-APIKEY': credentials.apiKey,
        'X-CH-SIGN': signature,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function rowsOf(value: unknown, keys: string[]): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of keys) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
  }
  return [];
}

/** FameEX spot API connector, read only. Key permissions can be limited to reading account information. */
export class FameexConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'FameEX',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://fameexdocs.github.io/docs-v1/en/',
    icon: 'assets/icons/FAMEEX.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'FameEX uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await fameexGet(request.http, credentials, '/sapi/v1/account/balance', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'fameex-main', brokerId: BROKER_ID, name: 'FameEX account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await fameexGet<unknown>(context.http, credentials, '/sapi/v1/account/balance', {}, context.clock());
    const rows = rowsOf(data, ['balances', 'data']);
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
          marketValue: 'FameEX balances do not include a market value.',
          totalValue: 'Equal to the spot balance.',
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
    const data = await fameexGet<unknown>(
      context.http,
      credentials,
      '/sapi/v1/myTrades',
      { symbol: credentials.symbol.toLowerCase() },
      context.clock(),
    );
    const rows = rowsOf(data, ['data', 'trades', 'fills']);
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
      const tradeDate = isoFromUnix(raw.time, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = raw.isBuyer === true || (optionalString(raw.side) ?? '').toUpperCase() === 'BUY';
      const quantity = absDecimal(optionalDecimalValue(raw.qty) ?? optionalDecimalValue(raw.volume) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const quoteQty = optionalDecimalValue(raw.quoteQty) ?? (price === null ? null : multiplyDecimals(price, quantity));
      const symbol = (optionalString(raw.symbol) ?? credentials.symbol).toUpperCase();
      const commission = optionalDecimalValue(raw.commission);
      output.push({
        id: `fameex-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: optionalString(raw.commissionAsset)?.toUpperCase() ?? 'USDT',
        quantity,
        price,
        costBasis: null,
        amount: quoteQty === null ? null : isBuy ? subtractDecimals('0', absDecimal(quoteQty)) : absDecimal(quoteQty),
        fee: commission === null ? null : absDecimal(commission),
        tradeDate,
        settlementDate: null,
        description: `FameEX ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from isBuyer, or side when isBuyer is absent.',
          amount: 'Uses reported quoteQty, or price × qty when absent; buys are negative and sells positive.',
          fee: 'Reported commission as an absolute value.',
          costBasis: 'FameEX trade history does not report cost basis.',
          settlementDate: 'FameEX spot trades settle immediately.',
          currency: 'Uses commissionAsset when present, otherwise USDT.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // FameEX API keys are deleted by the user in FameEX API Management.
  }
}
