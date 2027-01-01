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

const BROKER_ID = 'GRVT';
const AUTH_URL = 'https://edge.grvt.io';
const TRADE_URL = 'https://trades.grvt.io';

type GrvtCredentials = { apiKey: string; subAccountId?: string };
type GrvtSession = { cookie: string; subAccountId: string };

function normalizeCredentials(input: Credentials): GrvtCredentials {
  const apiKey = (typeof input.apiKey === 'string' ? input.apiKey : typeof input.accessToken === 'string' ? input.accessToken : '').trim();
  if (apiKey.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'GRVT requires an API key with the View permission.', { brokerId: BROKER_ID });
  }
  return { apiKey, subAccountId: optionalString(input.subAccountId) ?? optionalString(input.sub_account_id) ?? undefined };
}

async function grvtLogin(http: HttpClient, credentials: GrvtCredentials): Promise<GrvtSession> {
  const response = await http.request<Record<string, unknown>>({
    method: 'POST',
    url: `${AUTH_URL}/auth/api_key/login`,
    headers: { 'Content-Type': 'application/json', Cookie: 'rm=true;', accept: 'application/json' },
    body: { api_key: credentials.apiKey },
  });
  if (response.status < 200 || response.status >= 300) {
    if (response.status === 401 || response.status === 403) {
      throw new OpenBrokerError('AUTH_FAILED', 'GRVT rejected the API key.', { brokerId: BROKER_ID, details: { httpStatus: response.status } });
    }
    throw new OpenBrokerError('BROKER_ERROR', 'GRVT login failed.', { brokerId: BROKER_ID, details: { httpStatus: response.status } });
  }
  const setCookie = optionalString(response.headers['set-cookie']) ?? optionalString(response.headers['Set-Cookie']) ?? '';
  const match = /gravity=[^;]+/.exec(setCookie);
  const cookie = match?.[0] ?? '';
  const body = response.data !== null && typeof response.data === 'object' ? response.data : {};
  const subAccountId =
    credentials.subAccountId ??
    optionalString(response.headers['x-grvt-account-id']) ??
    optionalString(response.headers['X-Grvt-Account-Id']) ??
    optionalString(body.sub_account_id) ??
    optionalString(body.account_id);
  if (cookie.length === 0 || subAccountId === null) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'GRVT login response is missing the session cookie or account ID.', { brokerId: BROKER_ID });
  }
  return { cookie, subAccountId };
}

async function grvtPost<T>(http: HttpClient, session: GrvtSession, path: string, body: Record<string, unknown>): Promise<T> {
  const response = await requestJson<Record<string, unknown>>(
    http,
    {
      method: 'POST',
      url: `${TRADE_URL}/full/v1/${path}`,
      headers: {
        'Content-Type': 'application/json',
        Cookie: session.cookie,
        'X-Grvt-Account-Id': session.subAccountId,
        accept: 'application/json',
      },
      body,
    },
    BROKER_ID,
    [session.cookie, session.subAccountId],
  );
  if (response === null || typeof response !== 'object') {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'GRVT returned no response data.', { brokerId: BROKER_ID });
  }
  return (response.result ?? response) as T;
}

function eventTimeIso(value: unknown): string | null {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim().length > 0 ? Number(value) : Number.NaN;
  if (!Number.isFinite(num) || num <= 0) return null;
  const ms = num > 1e15 ? num / 1_000_000 : num > 1e12 ? num : num * 1000;
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function quoteFromInstrument(instrument: string): string {
  const parts = instrument.toUpperCase().split(/[_-]/);
  return parts.length >= 2 ? parts[1] ?? 'USD' : 'USD';
}

function mapStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (['completed', 'confirmed', 'finalized', 'success', 'successful', 'settled'].some((word) => text.includes(word))) return 'settled';
  if (['pending', 'processing', 'confirming'].some((word) => text.includes(word))) return 'pending';
  if (['failed', 'cancelled', 'canceled', 'rejected'].some((word) => text.includes(word))) return 'cancelled';
  return 'unknown';
}

/** GRVT connector, read only. API keys are created in the GRVT UI with the View (read-only) permission. */
export class GrvtConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'GRVT',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api-docs.grvt.io/api_setup/',
    icon: 'assets/icons/GRVT.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'GRVT uses an API key with View permission.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    const session = await grvtLogin(request.http, credentials);
    await grvtPost<unknown>(request.http, session, 'account_summary', { sub_account_id: session.subAccountId });
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(context: ConnectorContext): Promise<Account[]> {
    const credentials = normalizeCredentials(context.credentials);
    const session = await grvtLogin(context.http, credentials);
    return [{ id: session.subAccountId, brokerId: BROKER_ID, name: 'GRVT trading account', type: 'crypto', currency: 'USD', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const session = await grvtLogin(context.http, credentials);
    const summary = await grvtPost<Record<string, unknown>>(context.http, session, 'account_summary', { sub_account_id: session.subAccountId });
    const currency = (optionalString(summary.settle_currency) ?? 'USD').toUpperCase();
    const cash = optionalDecimalValue(summary.total_equity) ?? optionalDecimalValue(summary.balance) ?? optionalDecimalValue(summary.base_balance) ?? '0';
    const now = context.clock().toISOString();
    return [
      {
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: optionalDecimalValue(summary.available_balance) ?? cash,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported total equity of the GRVT sub-account.',
          buyingPower: 'Reported available balance when present; otherwise equal to total equity.',
          marketValue: 'Derivatives positions are reported separately; spot balances are not included in this figure.',
          totalValue: 'Equal to total equity in the settlement currency.',
        }),
      },
    ];
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const session = await grvtLogin(context.http, credentials);
    const rows = asArray(await grvtPost<unknown>(context.http, session, 'positions', { sub_account_id: session.subAccountId }));
    const now = context.clock().toISOString();
    const output: Position[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const symbol = requireString(BROKER_ID, row.instrument, 'position.instrument');
      const size = optionalDecimalValue(row.size) ?? '0';
      const quantity = absDecimal(size);
      if (quantity === '0') continue;
      const notional = optionalDecimalValue(row.notional);
      const entryPrice = optionalDecimalValue(row.entry_price);
      output.push({
        id: `${accountId}:${symbol}`,
        accountId,
        brokerId: BROKER_ID,
        symbol,
        name: symbol,
        assetClass: 'other',
        currency: quoteFromInstrument(symbol),
        quantity,
        side: size.startsWith('-') ? 'short' : 'long',
        price: optionalDecimalValue(row.mark_price) ?? optionalDecimalValue(row.index_price),
        averagePrice: entryPrice,
        costBasis: notional === null ? null : absDecimal(notional),
        marketValue: notional === null ? null : absDecimal(notional),
        unrealizedPnl: optionalDecimalValue(row.unrealized_pnl),
        asOf: eventTimeIso(row.event_time) ?? now,
        fieldNotes: notes({
          assetClass: 'GRVT positions are perpetual or derivatives contracts; assetClass is other.',
          quantity: 'Absolute size; side shows long or short.',
          side: 'Mapped from the sign of size.',
          currency: 'Quote asset parsed from the instrument name.',
          price: 'Reported mark or index price when present.',
          costBasis: 'Absolute notional value when reported.',
          marketValue: 'Absolute notional value when reported.',
          unrealizedPnl: 'Reported unrealized profit and loss.',
        }),
      });
    }
    return output;
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const session = await grvtLogin(context.http, credentials);
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const requestBody: Record<string, unknown> = { sub_account_id: session.subAccountId, limit: Math.min(limit, 1000) };
    if (range.fromMs !== null) requestBody.start_time = String(range.fromMs * 1_000_000);
    if (range.toMs !== null) requestBody.end_time = String(range.toMs * 1_000_000);
    const output: Transaction[] = [];
    const fills = asArray(await grvtPost<unknown>(context.http, session, 'fill_history', requestBody));
    let fillIndex = 0;
    for (const raw of fills) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const tradeDate = eventTimeIso(row.event_time);
      if (tradeDate === null) continue;
      const instrument = requireString(BROKER_ID, row.instrument, 'fill.instrument');
      const id = optionalString(row.fill_id) ?? optionalString(row.trade_id) ?? `${optionalString(row.order_id) ?? 'fill'}-${fillIndex}`;
      const isBuyer = row.is_buyer === true;
      const quantity = absDecimal(optionalDecimalValue(row.size) ?? '0');
      const price = optionalDecimalValue(row.price);
      const gross = price === null ? null : multiplyDecimals(price, quantity);
      const fee = optionalDecimalValue(row.fee);
      output.push({
        id: `grvt-fill-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuyer ? 'buy' : 'sell',
        status: 'settled',
        symbol: instrument,
        name: instrument,
        currency: optionalString(row.fee_currency)?.toUpperCase() ?? quoteFromInstrument(instrument),
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : isBuyer ? subtractDecimals('0', absDecimal(gross)) : absDecimal(gross),
        fee: fee === null ? null : absDecimal(fee),
        tradeDate,
        settlementDate: null,
        description: `GRVT ${isBuyer ? 'buy' : 'sell'} ${quantity} ${instrument}`,
        fieldNotes: notes({
          amount: 'Derived as price times size, negative for buys and positive for sells.',
          fee: 'Reported fee as an absolute value.',
          costBasis: 'GRVT fills do not report cost basis.',
          settlementDate: 'GRVT fills do not report a settlement date.',
          currency: 'Uses fee_currency when present; otherwise the instrument quote asset.',
        }),
      });
      fillIndex += 1;
    }
    const deposits = asArray(await grvtPost<unknown>(context.http, session, 'deposit_history', requestBody));
    let depositIndex = 0;
    for (const raw of deposits) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const tradeDate = eventTimeIso(row.event_time);
      const currency = optionalString(row.currency)?.toUpperCase() ?? null;
      const amount = optionalDecimalValue(row.amount ?? row.size);
      if (tradeDate === null || currency === null || amount === null) continue;
      const id = optionalString(row.l_2_hash) ?? optionalString(row.l_1_hash) ?? `deposit-${depositIndex}`;
      output.push({
        id: `grvt-deposit-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: optionalString(row.confirmed_time) === null ? 'pending' : 'settled',
        symbol: null,
        name: null,
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: absDecimal(amount),
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `GRVT deposit ${amount} ${currency}`,
        fieldNotes: notes({
          symbol: 'GRVT deposits do not include a traded symbol.',
          quantity: 'GRVT deposits report the asset amount in amount.',
          price: 'GRVT deposits do not report a unit price.',
          costBasis: 'GRVT deposits do not report cost basis.',
          fee: 'GRVT deposits do not report a fee.',
        }),
      });
      depositIndex += 1;
    }
    const withdrawals = asArray(await grvtPost<unknown>(context.http, session, 'withdrawal_history', requestBody));
    let withdrawalIndex = 0;
    for (const raw of withdrawals) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const tradeDate = eventTimeIso(row.event_time);
      const currency = optionalString(row.currency)?.toUpperCase() ?? null;
      const amount = optionalDecimalValue(row.amount ?? row.size);
      if (tradeDate === null || currency === null || amount === null) continue;
      const id = optionalString(row.tx_id) ?? `withdrawal-${withdrawalIndex}`;
      output.push({
        id: `grvt-withdraw-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapStatus(row.status ?? (optionalString(row.l1_hash) === null ? 'pending' : 'completed')),
        symbol: null,
        name: optionalString(row.to_eth_address),
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: `-${absDecimal(amount)}`,
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `GRVT withdrawal ${amount} ${currency}`,
        fieldNotes: notes({
          symbol: 'GRVT withdrawals do not include a traded symbol.',
          quantity: 'GRVT withdrawals report the asset amount in amount.',
          price: 'GRVT withdrawals do not report a unit price.',
          costBasis: 'GRVT withdrawals do not report cost basis.',
        }),
      });
      withdrawalIndex += 1;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // GRVT API keys are revoked in the GRVT dashboard.
  }
}
