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
} from '../../core/types.js';
import {
  asArray,
  firstString,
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

const BROKER_ID = 'WAZIRX';
const BASE_URL = 'https://api.wazirx.com';

type WazirxCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): WazirxCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'WazirX credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function wazirxGet<T>(
  http: ConnectorContext['http'],
  credentials: WazirxCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const params: Record<string, string> = { ...query, timestamp: String(now.getTime()), recvWindow: '5000' };
  const queryString = Object.keys(params)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key] ?? '')}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}&signature=${signature}`,
      headers: { 'X-Api-Key': credentials.apiKey },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function parseWazirxDate(value: unknown): string | null {
  if (typeof value === 'number') return isoFromUnix(value, value > 1e11 ? 'ms' : 's');
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return isoFromUnix(num, num > 1e11 ? 'ms' : 's');
    }
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
      return optionalIsoTimestamp(BROKER_ID, `${trimmed.replace(' ', 'T')}Z`, 'date');
    }
    return optionalIsoTimestamp(BROKER_ID, trimmed, 'date');
  }
  return null;
}

function mapWithdrawStatus(value: unknown): TransactionStatus {
  const text = String(value ?? '').toLowerCase();
  if (text === '6' || text === 'success' || text === 'completed') return 'settled';
  if (text === '1' || text === '3' || text === '5' || text === 'failed' || text === 'rejected' || text === 'cancelled') return 'cancelled';
  if (text === '0' || text === '2' || text === '4' || text === 'pending' || text === 'processing') return 'pending';
  return 'unknown';
}

/** WazirX spot API connector, read only. New API keys are read-only unless the user enables Spot Trade. */
export class WazirxConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'WazirX',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.wazirx.com/',
    icon: 'assets/icons/WAZIRX.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'WazirX uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await wazirxGet(request.http, credentials, '/sapi/v1/account', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'wazirx-main', brokerId: BROKER_ID, name: 'WazirX account', type: 'crypto', currency: 'INR', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await wazirxGet<unknown>(context.http, credentials, '/sapi/v2/funds', {}, context.clock());
    const rows: unknown[] = [];
    if (Array.isArray(data)) rows.push(...data);
    else if (data !== null && typeof data === 'object') {
      const record = data as Record<string, unknown>;
      rows.push(...asArray(record.spot), ...asArray(record.futures));
    }
    const merged = new Map<string, { cash: string; buyingPower: string }>();
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.asset, 'balance.asset').toUpperCase();
      const free = optionalDecimalValue(raw.free) ?? '0';
      const locked = optionalDecimalValue(raw.locked) ?? '0';
      if (free === '0' && locked === '0') continue;
      const current = merged.get(currency);
      merged.set(currency, {
        cash: addDecimals(current?.cash ?? '0', addDecimals(free, locked)),
        buyingPower: addDecimals(current?.buyingPower ?? '0', free),
      });
    }
    const now = context.clock().toISOString();
    return Array.from(merged.entries()).map(([currency, values]) => ({
      accountId,
      brokerId: BROKER_ID,
      currency,
      cash: values.cash,
      buyingPower: values.buyingPower,
      marketValue: null,
      totalValue: values.cash,
      updatedAt: now,
      fieldNotes: notes({
        cash: 'Sum of free and locked balances across the spot and futures wallets.',
        buyingPower: 'Sum of free balances across the spot and futures wallets.',
        marketValue: 'WazirX fund details do not include a market value.',
        totalValue: 'Equal to the combined wallet balance.',
      }),
    }));
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const output: Transaction[] = [];
    const rangeParams: Record<string, string> = {};
    if (range.fromMs !== null) rangeParams.startTime = String(range.fromMs);
    if (range.toMs !== null) rangeParams.endTime = String(range.toMs);

    const withdraws = asArray(
      await wazirxGet<unknown>(
        context.http,
        credentials,
        '/sapi/v1/crypto/withdraws',
        { limit: String(Math.min(limit, 100)), ...rangeParams },
        context.clock(),
      ),
    );
    for (const raw of withdraws as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = firstString(raw.id);
      const tradeDate = parseWazirxDate(raw.createdAt);
      if (id === null || tradeDate === null) continue;
      const amount = optionalDecimalValue(raw.amount);
      output.push({
        id: `wazirx-w-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapWithdrawStatus(raw.status),
        symbol: null,
        name: optionalString(raw.network),
        currency: (optionalString(raw.coin) ?? 'UNKNOWN').toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount: amount === null ? null : subtractDecimals('0', amount),
        fee: optionalDecimalValue(raw.transactionFee),
        tradeDate,
        settlementDate: null,
        description: `WazirX withdrawal${optionalString(raw.network) ? ` (${optionalString(raw.network)})` : ''}`,
        fieldNotes: notes({
          symbol: 'WazirX withdrawal history has no trading symbol.',
          amount: 'Withdrawal amounts are negative.',
          fee: 'Reported transactionFee.',
          settlementDate: 'WazirX withdrawal history does not report a settlement date.',
        }),
      });
    }

    for (const transferType of ['MAIN_TO_FUTURE', 'FUTURE_TO_MAIN']) {
      try {
        const transfers = await wazirxGet<Record<string, unknown>>(
          context.http,
          credentials,
          '/sapi/v1/asset/transfer',
          { type: transferType, limit: String(Math.min(limit, 100)), ...rangeParams },
          context.clock(),
        );
        for (const raw of asArray(transfers?.rows) as Array<Record<string, unknown>>) {
          if (raw === null || typeof raw !== 'object') continue;
          const id =
            optionalString(raw.id === null || raw.id === undefined ? undefined : String(raw.id)) ?? optionalString(raw.requestId);
          const tradeDate = parseWazirxDate(raw.timestamp);
          if (id === null || tradeDate === null) continue;
          const amount = absDecimal(optionalDecimalValue(raw.amount) ?? '0');
          const statusText = (optionalString(raw.status) ?? '').toUpperCase();
          const status: TransactionStatus =
            statusText === 'CONFIRMED' ? 'settled' : statusText === 'FAILED' ? 'cancelled' : statusText === 'PENDING' ? 'pending' : 'unknown';
          output.push({
            id: `wazirx-t-${id}`,
            accountId,
            brokerId: BROKER_ID,
            type: 'transfer',
            status,
            symbol: null,
            name: transferType,
            currency: (optionalString(raw.asset) ?? 'UNKNOWN').toUpperCase(),
            quantity: null,
            price: null,
            costBasis: null,
            amount: transferType === 'MAIN_TO_FUTURE' ? subtractDecimals('0', amount) : amount,
            fee: null,
            tradeDate,
            settlementDate: null,
            description: `WazirX wallet transfer ${transferType}`,
            fieldNotes: notes({
              symbol: 'WazirX wallet transfers have no trading symbol.',
              amount: 'Spot to futures transfers are negative; futures to spot transfers are positive.',
              fee: 'WazirX wallet transfers report no fee.',
              settlementDate: 'WazirX wallet transfers report no settlement date.',
            }),
          });
        }
      } catch {
        // The account may not have a futures wallet. Withdrawal history is still returned.
      }
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // WazirX API keys are deleted by the user on the WazirX API keys page.
  }
}
