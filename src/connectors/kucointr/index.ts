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
  normalizeMaxPages,
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'KUCOIN_TR';
const BASE_URL = 'https://api.kucoin.tr';

type KuCoinTrCredentials = {
  apiKey: string;
  apiSecret: string;
  passphrase: string;
  keyVersion: string;
};

function normalizeCredentials(input: Credentials): KuCoinTrCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  const passphrase = typeof input.passphrase === 'string' ? input.passphrase.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0 || passphrase.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'KuCoin TR credentials require apiKey, apiSecret and passphrase.', {
      brokerId: BROKER_ID,
    });
  }
  const keyVersion = typeof input.keyVersion === 'string' ? input.keyVersion.trim() : '2';
  if (keyVersion !== '2' && keyVersion !== '3') {
    throw new OpenBrokerError('INVALID_INPUT', 'KuCoin TR keyVersion must be "2" or "3".', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, passphrase, keyVersion };
}

function storedCredentials(credentials: KuCoinTrCredentials): Credentials {
  const stored: Credentials = {
    apiKey: credentials.apiKey,
    apiSecret: credentials.apiSecret,
    passphrase: credentials.passphrase,
  };
  if (credentials.keyVersion !== '2') stored.keyVersion = credentials.keyVersion;
  return stored;
}

async function kuCoinTrGet<T>(
  http: ConnectorContext['http'],
  credentials: KuCoinTrCredentials,
  path: string,
  query: Record<string, string | number | undefined>,
  clock: () => Date,
): Promise<T[]> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.append(key, String(value));
  }
  const suffix = search.toString();
  const fullPath = `${path}${suffix.length > 0 ? `?${suffix}` : ''}`;
  const timestamp = String(clock().getTime());
  const signature = createHmac('sha256', credentials.apiSecret)
    .update(`${timestamp}GET${fullPath}`)
    .digest('base64');
  // Key versions 2 and 3 both send the passphrase HMAC-SHA256/base64
  // encrypted with the API secret (KuCoin TR signing docs).
  const passphraseSign = createHmac('sha256', credentials.apiSecret).update(credentials.passphrase).digest('base64');
  const response = await requestJson<{ code?: string; msg?: string; data?: unknown }>(
    http,
    {
      url: `${BASE_URL}${fullPath}`,
      headers: {
        'KC-API-KEY': credentials.apiKey,
        'KC-API-SIGN': signature,
        'KC-API-TIMESTAMP': timestamp,
        'KC-API-PASSPHRASE': passphraseSign,
        'KC-API-KEY-VERSION': credentials.keyVersion,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, credentials.passphrase, passphraseSign, signature],
  );
  if (typeof response !== 'object' || response === null) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'KuCoin TR returned no response data.', { brokerId: BROKER_ID });
  }
  if (response.code !== undefined && response.code !== '200000') {
    const message = optionalString(response.msg) ?? 'KuCoin TR rejected the request.';
    if (['400003', '400004', '400005', '400006', '400007', '400008'].includes(response.code)) {
      throw new OpenBrokerError('AUTH_FAILED', message, { brokerId: BROKER_ID, details: { kuCoinCode: response.code } });
    }
    if (response.code === '400009') {
      throw new OpenBrokerError('PERMISSION_DENIED', message, { brokerId: BROKER_ID, details: { kuCoinCode: response.code } });
    }
    if (response.code === '429000') {
      throw new OpenBrokerError('RATE_LIMITED', message, { brokerId: BROKER_ID, retryable: true });
    }
    throw new OpenBrokerError('BROKER_ERROR', message, { brokerId: BROKER_ID, details: { kuCoinCode: response.code } });
  }
  // List endpoints return data as an array; paginated endpoints return
  // data.items. Accept both documented shapes.
  const data = response.data;
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const items = (data as Record<string, unknown>).items;
    if (Array.isArray(items)) return items as T[];
  }
  return asArray(data) as T[];
}

/**
 * KuCoin TR connector, read only. Uses a user API key with only the General
 * permission (not Spot Trading or Transfer) plus its passphrase. All
 * endpoints used here require General permission in the KuCoin TR docs.
 * Transactions come from the trade_hf account ledgers (documented window:
 * last 3 days) plus the withdrawals list; no General-permission deposit
 * list or spot fills endpoint is documented for KuCoin TR.
 */
export class KuCoinTrConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'KuCoin TR',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.kucoin.tr/docs/rest/account/basic-info/get-account-list-spot-margin-trade_hf',
    icon: 'assets/icons/KUCOIN_TR.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'KuCoin TR uses an API key, secret and passphrase.', {
        brokerId: BROKER_ID,
      });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await kuCoinTrGet(request.http, credentials, '/api/v1/accounts', {}, request.clock);
    return { status: 'connected', credentials: storedCredentials(credentials), accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      {
        id: 'kucointr-main',
        brokerId: BROKER_ID,
        name: 'KuCoin TR account',
        type: 'crypto',
        currency: 'TRY',
        isDemo: false,
        status: 'active',
      },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = await kuCoinTrGet<{
      currency?: string;
      type?: string;
      balance?: string;
      available?: string;
      holds?: string;
    }>(context.http, credentials, '/api/v1/accounts', {}, context.clock);
    const now = context.clock().toISOString();
    const totals = new Map<string, { balance: string; available: string }>();
    for (const row of rows) {
      const currency = requireString(BROKER_ID, row.currency, 'account.currency');
      const balance = optionalDecimalValue(row.balance) ?? '0';
      if (Number(balance) === 0) continue;
      const available = optionalDecimalValue(row.available) ?? '0';
      const existing = totals.get(currency);
      totals.set(currency, {
        balance: existing === undefined ? balance : addDecimals(existing.balance, balance),
        available: existing === undefined ? available : addDecimals(existing.available, available),
      });
    }
    return [...totals.entries()].map(([currency, value]) => ({
      accountId,
      brokerId: BROKER_ID,
      currency,
      cash: value.balance,
      buyingPower: value.available,
      marketValue: null,
      totalValue: null,
      updatedAt: now,
      fieldNotes: notes({
        cash: 'Sum of reported balance across KuCoin TR account types (main, trade, trade_hf and margin).',
        buyingPower: 'Sum of reported available amounts across KuCoin TR account types.',
        marketValue: 'KuCoin TR accounts are asset quantities without a quote-currency market value.',
        totalValue: 'KuCoin TR accounts do not return a total account value.',
      }),
    }));
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const balances = await this.getBalances(context, accountId);
    const now = context.clock().toISOString();
    return balances.map((balance) => ({
      id: `${accountId}:${balance.currency}`,
      accountId,
      brokerId: BROKER_ID,
      symbol: balance.currency,
      name: balance.currency,
      assetClass: 'crypto' as const,
      currency: balance.currency,
      quantity: absDecimal(balance.cash),
      side: 'long' as const,
      price: null,
      averagePrice: null,
      costBasis: null,
      marketValue: null,
      unrealizedPnl: null,
      asOf: now,
      fieldNotes: notes({
        currency: 'KuCoin TR spot holdings use the asset itself as currency.',
        price: 'KuCoin TR account endpoint does not return a price per unit.',
        averagePrice: 'KuCoin TR account endpoint does not return an average cost.',
        costBasis: 'KuCoin TR account endpoint does not return cost basis.',
        marketValue: 'KuCoin TR account endpoint does not return a quote-currency market value.',
        unrealizedPnl: 'KuCoin TR account endpoint does not return unrealized profit and loss.',
      }),
    }));
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    normalizeMaxPages(query?.maxPages, 5);
    const range = parseQueryRange(query);
    const output: Transaction[] = [];
    const startAt = range.fromMs === null ? undefined : Math.floor(range.fromMs);
    const endAt = range.toMs === null ? undefined : Math.floor(range.toMs);

    const ledgers = await kuCoinTrGet<{
      id?: string | number;
      currency?: string;
      amount?: string;
      fee?: string;
      bizType?: string;
      direction?: string;
      createdAt?: number;
    }>(
      context.http,
      credentials,
      '/api/v1/hf/accounts/ledgers',
      { limit: Math.min(Math.max(limit, 1), 200), startAt, endAt },
      context.clock,
    );
    for (const row of ledgers) {
      const currency = requireString(BROKER_ID, row.currency, 'ledger.currency');
      const rawAmount = optionalDecimalValue(row.amount) ?? '0';
      const direction = optionalString(row.direction)?.toLowerCase();
      const amount =
        Number(rawAmount) < 0 || direction === 'in' ? rawAmount : subtractDecimals('0', absDecimal(rawAmount));
      const bizType = optionalString(row.bizType) ?? 'UNKNOWN';
      const type: TransactionType = bizType === 'TRANSFER' ? 'transfer' : 'other';
      output.push({
        id: `kucointr-ledger-${requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'ledger.id')}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: 'settled',
        symbol: currency,
        name: currency,
        currency,
        quantity: absDecimal(rawAmount),
        price: null,
        costBasis: null,
        amount,
        fee: optionalDecimalValue(row.fee),
        tradeDate: isoFromUnix(row.createdAt, 'ms') ?? context.clock().toISOString(),
        settlementDate: null,
        description: `KuCoin TR ledger ${bizType} ${direction ?? ''} ${absDecimal(rawAmount)} ${currency}`.trim(),
        fieldNotes: notes({
          type:
            bizType === 'TRADE_EXCHANGE'
              ? 'Ledger TRADE_EXCHANGE rows are per-currency balance changes, not whole trades, so they are not mapped to buy/sell.'
              : `Mapped from ledger bizType ${bizType}.`,
          price: 'KuCoin TR ledgers do not report a price.',
          costBasis: 'KuCoin TR ledgers do not report cost basis.',
          amount: 'Reported balance change, signed by direction (in positive, out negative).',
          fee: 'Reported ledger fee.',
          settlementDate: 'KuCoin TR ledgers do not report a settlement date.',
        }),
      });
    }

    const withdrawals = await kuCoinTrGet<{
      id?: string;
      currency?: string;
      amount?: string;
      fee?: string;
      status?: string;
      createdAt?: number;
    }>(
      context.http,
      credentials,
      '/api/v1/withdrawals',
      { currentPage: 1, pageSize: Math.min(Math.max(limit, 1), 100), startAt, endAt },
      context.clock,
    );
    for (const row of withdrawals) {
      const currency = requireString(BROKER_ID, row.currency, 'withdrawal.currency');
      const amount = absDecimal(optionalDecimalValue(row.amount) ?? '0');
      const rawStatus = optionalString(row.status)?.toUpperCase();
      const status: TransactionStatus =
        rawStatus === 'SUCCESS'
          ? 'settled'
          : rawStatus === 'FAILURE'
            ? 'cancelled'
            : rawStatus === 'PROCESSING' || rawStatus === 'WALLET_PROCESSING'
              ? 'pending'
              : 'unknown';
      output.push({
        id: `kucointr-withdraw-${requireString(BROKER_ID, row.id, 'withdrawal.id')}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status,
        symbol: currency,
        name: currency,
        currency,
        quantity: amount,
        price: null,
        costBasis: null,
        amount: subtractDecimals('0', amount),
        fee: optionalDecimalValue(row.fee),
        tradeDate: isoFromUnix(row.createdAt, 'ms') ?? context.clock().toISOString(),
        settlementDate: null,
        description: `KuCoin TR withdrawal ${amount} ${currency}`,
        fieldNotes: notes({
          price: 'KuCoin TR withdrawals do not report a price.',
          costBasis: 'KuCoin TR withdrawals do not report cost basis.',
          amount: 'Reported amount, signed negative as money out; fee is reported separately.',
          fee: 'Reported withdrawal fee.',
          settlementDate: 'KuCoin TR withdrawals do not report a settlement date.',
          status: 'Mapped from KuCoin TR status (SUCCESS, FAILURE, PROCESSING, WALLET_PROCESSING).',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // KuCoin TR API keys are deleted by the user in API management.
  }
}
