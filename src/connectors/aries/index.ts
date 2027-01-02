import { absDecimal, addDecimals, multiplyDecimals, subtractDecimals } from '../../core/decimal.js';
import { OpenBrokerError } from '../../core/errors.js';
import { requestJson } from '../../core/http.js';
import type {
  Account,
  AccountStatus,
  AccountType,
  AssetClass,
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
  normalizeLimit,
  normalizeMaxPages,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'ARIES';
const BASE_URL = 'https://api.aries.com';
const DAY_MS = 86_400_000;
/** Order history is capped at a 90-day window by the API. */
const MAX_HISTORY_MS = 90 * DAY_MS;

type AriesCredentials = { clientId: string; clientSecret: string };

function normalizeCredentials(input: Credentials): AriesCredentials {
  const clientId =
    typeof input.clientId === 'string' && input.clientId.trim().length > 0
      ? input.clientId.trim()
      : typeof input.apiKey === 'string'
        ? input.apiKey.trim()
        : '';
  const clientSecret =
    typeof input.clientSecret === 'string' && input.clientSecret.trim().length > 0
      ? input.clientSecret.trim()
      : typeof input.apiSecret === 'string'
        ? input.apiSecret.trim()
        : '';
  if (clientId.length === 0 || clientSecret.length === 0) {
    throw new OpenBrokerError(
      'INVALID_INPUT',
      'Aries credentials require clientId and clientSecret from a personal-token client (Client Center > API).',
      { brokerId: BROKER_ID },
    );
  }
  return { clientId, clientSecret };
}

/**
 * Exchange the personal-token client credentials for a short-lived (15 minute)
 * access token. No refresh token is issued for this grant and no scope is sent:
 * the token carries the scopes chosen when the client was created, so users
 * should create the client with only the read scopes (account:information,
 * position:information, order:information) and never order:execution.
 */
async function ariesToken(http: ConnectorContext['http'], credentials: AriesCredentials): Promise<string> {
  const response = await requestJson<{ access_token?: unknown }>(
    http,
    {
      url: `${BASE_URL}/v1/oauth2/token`,
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: {
        grant_type: 'client_credentials',
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
      },
    },
    BROKER_ID,
    [credentials.clientId, credentials.clientSecret],
  );
  const token = optionalString(response?.access_token);
  if (token === null) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'Aries did not return an access token.', {
      brokerId: BROKER_ID,
    });
  }
  return token;
}

async function ariesGet<T>(
  http: ConnectorContext['http'],
  credentials: AriesCredentials,
  path: string,
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  const token = await ariesToken(http, credentials);
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}`,
      headers: { Authorization: `Bearer ${token}`, accept: 'application/json' },
      query,
    },
    BROKER_ID,
    [credentials.clientId, credentials.clientSecret, token],
  );
}

function mapAccountType(accountClass: string | null, accountType: string | null): AccountType {
  const klass = accountClass?.toUpperCase() ?? '';
  if (klass === 'MARGIN') return 'margin';
  if (klass === 'CASH') return 'cash';
  const type = accountType?.toUpperCase() ?? '';
  if (type.includes('IRA') || type.includes('RETIREMENT')) return 'retirement';
  if (type === 'INDIVIDUAL' || type === 'JOINT') return 'individual';
  return 'other';
}

function mapAccountStatus(status: string | null): AccountStatus {
  const text = status?.toUpperCase() ?? '';
  if (text === 'OPEN') return 'active';
  if (text === 'CLOSED' || text === 'CANCELED' || text === 'CANCELLED' || text === 'REJECTED') return 'closed';
  return 'unknown';
}

function mapAssetClass(securityType: string | null): AssetClass {
  const text = securityType?.toUpperCase() ?? '';
  if (text === 'OPTION') return 'option';
  // Aries documents EQUITY as "a stock or ETF position"; the two cannot be told apart.
  if (text === 'EQUITY') return 'equity';
  return 'other';
}

function mapTransactionStatus(ordStatus: string | null): TransactionStatus {
  const text = ordStatus?.toUpperCase() ?? '';
  if (text === 'FILLED' || text === 'CANCELED' || text === 'CANCELLED' || text === 'EXPIRED') return 'settled';
  if (text === 'PARTIALLY_FILLED') return 'pending';
  return 'unknown';
}

/**
 * Aries (Finance.dev) read-only connector. Uses a self-serve personal-token
 * OAuth2 client (client-credentials grant) created in Client Center > API with
 * only read scopes. The short-lived access token is re-exchanged on every call
 * and never stored; only clientId and clientSecret are kept as credentials.
 */
export class AriesConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Aries',
    version: '1.0.0',
    authType: 'oauth',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.aries.com/docs/api-reference/oauth2/client-credentials',
    icon: 'assets/icons/ARIES.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError(
        'NOT_SUPPORTED',
        'Aries uses a personal-token client through clientId and clientSecret (client-credentials grant), not an interactive OAuth flow.',
        { brokerId: BROKER_ID },
      );
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    const accounts = await this.fetchAccounts(request.http, credentials);
    return { status: 'connected', credentials, accountCount: accounts.length };
  }

  private async fetchAccounts(
    http: ConnectorContext['http'],
    credentials: AriesCredentials,
  ): Promise<Account[]> {
    const response = await ariesGet<{ accounts?: unknown }>(http, credentials, '/v2/users/me/accounts');
    const accounts: Account[] = [];
    for (const raw of asArray(response?.accounts) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.trading_account_id);
      if (id === null) continue;
      const isDemo = raw.is_sim === true;
      accounts.push({
        id,
        brokerId: BROKER_ID,
        name: isDemo ? `Aries simulation ${id}` : `Aries ${id}`,
        type: mapAccountType(optionalString(raw.account_class), optionalString(raw.account_type)),
        currency: 'USD',
        isDemo,
        status: mapAccountStatus(optionalString(raw.status)),
      });
    }
    return accounts;
  }

  async listAccounts(context: ConnectorContext): Promise<Account[]> {
    const credentials = normalizeCredentials(context.credentials);
    return this.fetchAccounts(context.http, credentials);
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await ariesGet<Record<string, unknown>>(
      context.http,
      credentials,
      `/v2/accounts/${encodeURIComponent(accountId)}/balance`,
    );
    const row = data !== null && typeof data === 'object' ? data : {};
    // cashBalance is returned for cash accounts and omitted for margin accounts.
    const reportedCash = optionalDecimalValue(row.cashBalance);
    const settled = optionalDecimalValue(row.settledFunds);
    const unsettled = optionalDecimalValue(row.unsettledFunds);
    const cash =
      reportedCash ??
      (settled !== null || unsettled !== null
        ? addDecimals(settled ?? '0', unsettled ?? '0')
        : (optionalDecimalValue(row.amountAvailableToWithdraw) ?? '0'));
    const buyingPower = optionalDecimalValue(row.netBuyingPower) ?? optionalDecimalValue(row.stockBuyingPower);
    const costOfPositions = optionalDecimalValue(row.costOfPositions);
    const unrealized = optionalDecimalValue(row.unrealizedPl) ?? optionalDecimalValue(row.openPnl);
    const marketValue =
      optionalDecimalValue(row.marketValue) ??
      (costOfPositions !== null && unrealized !== null ? addDecimals(costOfPositions, unrealized) : null);
    const totalValue = optionalDecimalValue(row.balance);
    return [
      {
        accountId,
        brokerId: BROKER_ID,
        currency: 'USD',
        cash,
        buyingPower,
        marketValue,
        totalValue,
        updatedAt: context.clock().toISOString(),
        fieldNotes: notes({
          currency: 'Aries balance rows do not include a currency; USD is used for U.S. securities accounts.',
          cash:
            reportedCash !== null
              ? 'Reported cashBalance.'
              : settled !== null || unsettled !== null
                ? 'Derived as settledFunds + unsettledFunds; Aries omits cashBalance for margin accounts.'
                : 'Reported amountAvailableToWithdraw; Aries did not return cashBalance or settled funds.',
          buyingPower:
            buyingPower === null
              ? 'Aries did not return netBuyingPower or stockBuyingPower.'
              : 'Reported netBuyingPower (or stockBuyingPower when netBuyingPower is absent).',
          marketValue:
            marketValue === null
              ? 'Aries did not return marketValue, or costOfPositions and unrealizedPl to derive it.'
              : optionalDecimalValue(row.marketValue) !== null
                ? 'Reported marketValue.'
                : 'Derived as costOfPositions + unrealizedPl.',
          totalValue: totalValue === null ? 'Aries did not return balance (net account value).' : 'Reported balance (net account value).',
        }),
      },
    ];
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await ariesGet<{ positions?: unknown }>(
      context.http,
      credentials,
      `/v1/accounts/${encodeURIComponent(accountId)}/positions`,
    );
    const now = context.clock().toISOString();
    const positions: Position[] = [];
    for (const raw of asArray(response?.positions) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const symbol = requireString(BROKER_ID, raw.symbol, 'position.symbol');
      const rawQuantity = optionalDecimalValue(raw.quantity) ?? '0';
      if (Number(rawQuantity) === 0) continue;
      const securityType = optionalString(raw.securityType);
      positions.push({
        id: `${accountId}:${symbol}`,
        accountId,
        brokerId: BROKER_ID,
        symbol,
        name: symbol,
        assetClass: mapAssetClass(securityType),
        currency: 'USD',
        quantity: absDecimal(rawQuantity),
        side: rawQuantity.startsWith('-') ? 'short' : 'long',
        price: optionalDecimalValue(raw.price),
        averagePrice: optionalDecimalValue(raw.averagePrice),
        costBasis: optionalDecimalValue(raw.costBasis),
        marketValue: optionalDecimalValue(raw.marketValue),
        unrealizedPnl: optionalDecimalValue(raw.unrealizedPl),
        asOf: now,
        fieldNotes: notes({
          assetClass:
            securityType?.toUpperCase() === 'EQUITY'
              ? 'Aries securityType EQUITY covers both stocks and ETFs; reported as equity.'
              : 'Mapped from Aries securityType.',
          currency: 'Aries position rows do not include a currency; USD is used.',
          name: 'Aries position rows do not include an instrument name; the symbol is used.',
          price: raw.price === undefined ? 'Aries omitted price for this position.' : undefined,
          costBasis: raw.costBasis === undefined ? 'Aries omitted costBasis for this position.' : undefined,
          marketValue: raw.marketValue === undefined ? 'Aries omitted marketValue for this position.' : undefined,
        }),
      });
    }
    return positions;
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const maxPages = normalizeMaxPages(query?.maxPages, 5);
    const range = parseQueryRange(query);
    const nowMs = context.clock().getTime();
    const toMs = range.toMs ?? nowMs;
    let fromMs = range.fromMs ?? toMs - MAX_HISTORY_MS;
    if (fromMs > toMs) {
      throw new OpenBrokerError('INVALID_INPUT', 'Transaction from date is after the to date.', {
        brokerId: BROKER_ID,
      });
    }
    // The API caps the history window at 90 days; clamp instead of failing.
    if (toMs - fromMs > MAX_HISTORY_MS) fromMs = toMs - MAX_HISTORY_MS;
    range.fromMs = fromMs;
    range.toMs = toMs;

    const output: Transaction[] = [];
    let cursor: string | number = 0;
    for (let page = 0; page < maxPages; page += 1) {
      const response: { orders?: unknown; nextCursor?: unknown } = await ariesGet(
        context.http,
        credentials,
        `/v2/accounts/${encodeURIComponent(accountId)}/orders/history`,
        {
          from: new Date(fromMs).toISOString(),
          to: new Date(toMs).toISOString(),
          order_by: 'desc',
          limit: Math.min(Math.max(limit, 1), 500),
          cursor,
        },
      );
      const rows = asArray(response?.orders) as Array<Record<string, unknown>>;
      for (const raw of rows) {
        if (raw === null || typeof raw !== 'object') continue;
        const filled = optionalDecimalValue(raw.cumQty);
        // Only orders that actually executed are transactions.
        if (filled === null || Number(filled) === 0) continue;
        const side = optionalString(raw.side)?.toUpperCase();
        if (side !== 'BUY' && side !== 'SELL') continue;
        const isSell = side === 'SELL';
        const symbol = optionalString(raw.symbol);
        const securityType = optionalString(raw.securityType);
        const isOption = securityType?.toUpperCase() === 'OPTION';
        const legs = asArray(raw.legs);
        const avgPrice = optionalDecimalValue(raw.avgPrice);
        const price = avgPrice !== null && Number(avgPrice) !== 0 ? avgPrice : null;
        const quantity = absDecimal(filled);
        const amount =
          price === null || isOption
            ? null
            : isSell
              ? multiplyDecimals(price, quantity)
              : subtractDecimals('0', multiplyDecimals(price, quantity));
        const createdAt = optionalIsoTimestamp(BROKER_ID, raw.createdAt, 'order.createdAt');
        const updatedAt = optionalIsoTimestamp(BROKER_ID, raw.updatedAt, 'order.updatedAt');
        const tradeDate = updatedAt ?? createdAt;
        if (tradeDate === null) continue;
        const id =
          optionalString(raw.clOrdId) ??
          optionalString(raw.ordId) ??
          `${symbol ?? 'order'}-${tradeDate}-${output.length}`;
        output.push({
          id: `aries-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: isSell ? 'sell' : 'buy',
          status: mapTransactionStatus(optionalString(raw.ordStatus)),
          symbol,
          name: symbol,
          currency: optionalString(raw.currency)?.toUpperCase() ?? 'USD',
          quantity,
          price,
          costBasis: null,
          amount,
          fee: null,
          tradeDate,
          settlementDate: null,
          description: `Aries ${isSell ? 'sell' : 'buy'} ${quantity}${symbol === null ? '' : ` ${symbol}`}`,
          fieldNotes: notes({
            type: 'Derived from executed order history (cumQty > 0); Aries has no separate cash-activity endpoint, so deposits, withdrawals and dividends are not included.',
            status: 'Mapped from ordStatus; FILLED/CANCELED/EXPIRED with fills are settled, PARTIALLY_FILLED is pending.',
            price:
              price === null
                ? legs.length > 0
                  ? 'Order-level avgPrice is zero for multi-leg orders; per-leg prices are not normalized here.'
                  : 'Aries did not return a non-zero avgPrice for this order.'
                : 'Reported avgPrice (average fill price).',
            amount: isOption
              ? 'Not derived for options: Aries does not report a contract multiplier or net cash amount on the order.'
              : price === null
                ? 'Not derived because no average fill price was reported.'
                : 'Derived as avgPrice × cumQty, signed by side; excludes fees.',
            costBasis: 'Aries order history does not report cost basis.',
            fee: 'Aries order history does not report fees or commissions.',
            tradeDate: 'Order updatedAt (last update, approximating execution time), falling back to createdAt.',
            settlementDate: 'Aries order history does not report a settlement date.',
          }),
        });
      }
      const next = response?.nextCursor;
      if (typeof next !== 'number' && typeof next !== 'string') break;
      if (next === 0 || next === '0' || next === '' || rows.length === 0) break;
      cursor = next;
      if (output.length >= limit) break;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // The personal-token client is deleted or its secret regenerated by the user in Client Center > API.
  }
}
