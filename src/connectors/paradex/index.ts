import { absDecimal, multiplyDecimals, subtractDecimals } from '../../core/decimal.js';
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

const BROKER_ID = 'PARADEX';
const BASE_URL = 'https://api.prod.paradex.trade/v1';

type ParadexCredentials = { token: string };

function normalizeCredentials(input: Credentials): ParadexCredentials {
  const token =
    (typeof input.token === 'string' ? input.token : typeof input.apiKey === 'string' ? input.apiKey : '').trim();
  if (token.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Paradex requires a read-only API token.', { brokerId: BROKER_ID });
  }
  return { token };
}

async function paradexGet<T>(
  http: ConnectorContext['http'],
  credentials: ParadexCredentials,
  path: string,
  query: Record<string, string> = {},
): Promise<T> {
  const search = new URLSearchParams(query).toString();
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${search.length > 0 ? `?${search}` : ''}`,
      headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
    },
    BROKER_ID,
    [credentials.token],
  );
}

function resultsOf(value: unknown): unknown[] {
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.results)) return record.results;
  }
  return asArray(value);
}

/** Paradex REST API connector, read only. Read-only tokens are created self-serve in Key Management. */
export class ParadexConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Paradex',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.paradex.trade/docs/trading/api-authentication',
    icon: 'assets/icons/PARADEX.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Paradex uses a read-only API token.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await paradexGet(request.http, credentials, '/balance');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'paradex-main', brokerId: BROKER_ID, name: 'Paradex account', type: 'crypto', currency: 'USDC', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = resultsOf(await paradexGet<unknown>(context.http, credentials, '/balance'));
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.token, 'balance.token').toUpperCase();
      const cash = optionalDecimalValue(raw.size) ?? '0';
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: cash,
        marketValue: null,
        totalValue: optionalDecimalValue(raw.cost) ?? optionalDecimalValue(raw.cost_usd) ?? cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported balance size for the settlement token.',
          buyingPower: 'Equal to the reported balance size.',
          marketValue: 'Paradex balances do not include a separate market value.',
          totalValue: 'Reported cost value when present, otherwise equal to the balance.',
        }),
      });
    }
    return output;
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = resultsOf(await paradexGet<unknown>(context.http, credentials, '/positions'));
    const now = context.clock().toISOString();
    const output: Position[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const status = (optionalString(raw.status) ?? 'OPEN').toUpperCase();
      if (status !== 'OPEN') continue;
      const symbol = requireString(BROKER_ID, raw.market, 'position.market');
      const signedSize = optionalDecimalValue(raw.size) ?? '0';
      const quantity = absDecimal(signedSize);
      if (quantity === '0') continue;
      const side: 'long' | 'short' =
        (optionalString(raw.side) ?? '').toUpperCase() === 'SHORT' || signedSize.startsWith('-') ? 'short' : 'long';
      const averagePrice = optionalDecimalValue(raw.average_entry_price);
      const costUsd = optionalDecimalValue(raw.cost_usd) ?? optionalDecimalValue(raw.cost);
      const parts = symbol.split('-');
      output.push({
        id: `${accountId}:${optionalString(raw.id) ?? symbol}`,
        accountId,
        brokerId: BROKER_ID,
        symbol,
        name: symbol,
        assetClass: 'crypto',
        currency: (parts[1] ?? 'USD').toUpperCase(),
        quantity,
        side,
        price: null,
        averagePrice,
        costBasis: costUsd === null && averagePrice === null ? null : costUsd ?? multiplyDecimals(averagePrice ?? '0', quantity),
        marketValue: costUsd === null ? null : absDecimal(costUsd),
        unrealizedPnl: optionalDecimalValue(raw.unrealized_pnl),
        asOf: now,
        fieldNotes: notes({
          quantity: 'Absolute size; side shows long or short.',
          side: 'Mapped from side, or from the sign of size when side is absent.',
          price: 'Paradex open positions response does not include a mark price.',
          costBasis: 'Reported cost_usd or cost when present; otherwise derived as average_entry_price × quantity.',
          marketValue: 'Uses reported cost_usd or cost as an approximation of position value.',
          currency: 'Quote asset parsed from the market name.',
        }),
      });
    }
    return output;
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const params: Record<string, string> = { page_size: String(Math.min(limit, 100)) };
    if (range.fromMs !== null) params.start_at = String(range.fromMs);
    if (range.toMs !== null) params.end_at = String(range.toMs);
    const rows = resultsOf(await paradexGet<unknown>(context.http, credentials, '/fills', params));
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id);
      const tradeDate = isoFromUnix(raw.created_at, 'ms');
      if (id === null || tradeDate === null) continue;
      const isBuy = (optionalString(raw.side) ?? '').toUpperCase() === 'BUY';
      const quantity = absDecimal(optionalDecimalValue(raw.size) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const symbol = optionalString(raw.market) ?? 'UNKNOWN';
      const gross = price === null ? null : multiplyDecimals(price, quantity);
      const fee = optionalDecimalValue(raw.fee);
      output.push({
        id: `paradex-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: optionalString(raw.fee_currency)?.toUpperCase() ?? 'USDC',
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : isBuy ? subtractDecimals('0', absDecimal(gross)) : absDecimal(gross),
        fee: fee === null ? null : absDecimal(fee),
        tradeDate,
        settlementDate: null,
        description: `Paradex ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          type: 'Mapped from side; BUY is buy, SELL is sell.',
          amount: 'Derived as price × size; buys are negative and sells positive.',
          fee: 'Reported fee as an absolute value.',
          costBasis: 'Paradex fills do not report cost basis.',
          settlementDate: 'Paradex fills do not report a settlement date.',
          currency: 'Uses fee_currency when present, otherwise USDC.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Paradex read-only tokens are deleted by the user in Key Management.
  }
}
