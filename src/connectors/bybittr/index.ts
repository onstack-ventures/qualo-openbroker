import { createHmac } from 'node:crypto';
import { absDecimal, addDecimals } from '../../core/decimal.js';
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

const BROKER_ID = 'BYBIT_TR';
// Official Bybit v5 guide: Turkey users use https://api.bybit.tr for mainnet.
const BASE_URL = 'https://api.bybit.tr';
const RECV_WINDOW = '5000';

type BybitTrCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): BybitTrCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Bybit TR credentials require apiKey and apiSecret.', {
      brokerId: BROKER_ID,
    });
  }
  return { apiKey, apiSecret };
}

async function bybitTrGet<T>(
  http: ConnectorContext['http'],
  credentials: BybitTrCredentials,
  path: string,
  query: Record<string, string | number | undefined>,
  clock: () => Date,
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.append(key, String(value));
  }
  const queryString = search.toString();
  const timestamp = String(clock().getTime());
  const signature = createHmac('sha256', credentials.apiSecret)
    .update(`${timestamp}${credentials.apiKey}${RECV_WINDOW}${queryString}`)
    .digest('hex');
  const response = await requestJson<{ retCode?: number; retMsg?: string; result?: T }>(
    http,
    {
      url: `${BASE_URL}${path}`,
      headers: {
        'X-BAPI-API-KEY': credentials.apiKey,
        'X-BAPI-TIMESTAMP': timestamp,
        'X-BAPI-RECV-WINDOW': RECV_WINDOW,
        'X-BAPI-SIGN': signature,
        Accept: 'application/json',
      },
      query,
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
  if (typeof response !== 'object' || response === null) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'Bybit TR returned no response data.', { brokerId: BROKER_ID });
  }
  if (response.retCode !== undefined && response.retCode !== 0) {
    const message = optionalString(response.retMsg) ?? 'Bybit TR rejected the request.';
    if ([10003, 10004, 10005, 33004].includes(response.retCode)) {
      throw new OpenBrokerError('AUTH_FAILED', message, { brokerId: BROKER_ID, details: { bybitCode: response.retCode } });
    }
    if (response.retCode === 10010) {
      throw new OpenBrokerError('PERMISSION_DENIED', message, { brokerId: BROKER_ID, details: { bybitCode: response.retCode } });
    }
    if (response.retCode === 10006) {
      throw new OpenBrokerError('RATE_LIMITED', message, { brokerId: BROKER_ID, retryable: true });
    }
    throw new OpenBrokerError('BROKER_ERROR', message, { brokerId: BROKER_ID, details: { bybitCode: response.retCode } });
  }
  return (response.result ?? {}) as T;
}

function transactionType(rawType: string, side: string | null): TransactionType {
  const type = rawType.toUpperCase();
  if (type === 'TRADE') return side?.toLowerCase() === 'sell' ? 'sell' : 'buy';
  if (type.includes('TRANSFER')) return 'transfer';
  if (type.includes('DEPOSIT')) return 'deposit';
  if (type.includes('WITHDRAW')) return 'withdrawal';
  if (type.includes('FUNDING') || type === 'SETTLEMENT') return 'interest';
  if (type.includes('FEE')) return 'fee';
  return 'other';
}

/**
 * Bybit TR connector, read only. Uses a system-generated API key created on
 * bybit.tr with Read-Only permission (readOnly=1) and the Wallet/Unified
 * read scopes. Balances merge the Unified account with the Funding account;
 * positions are derived from balances because the Turkey deployment is
 * spot-focused. Transaction log windows are at most 7 days upstream, so a
 * query reads the most recent 7-day window ending at `to` (or now).
 */
export class BybitTrConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Bybit TR',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://bybit-exchange.github.io/docs/v5/guide',
    icon: 'assets/icons/BYBIT_TR.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Bybit TR uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await bybitTrGet(request.http, credentials, '/v5/account/wallet-balance', { accountType: 'UNIFIED' }, request.clock);
    return { status: 'connected', credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      {
        id: 'bybittr-main',
        brokerId: BROKER_ID,
        name: 'Bybit TR account',
        type: 'crypto',
        currency: 'TRY',
        isDemo: false,
        status: 'active',
      },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const unified = await bybitTrGet<{
      list?: Array<{
        totalEquity?: string;
        coin?: Array<{
          coin?: string;
          walletBalance?: string;
          availableToWithdraw?: string;
          locked?: string;
          usdValue?: string;
        }>;
      }>;
    }>(context.http, credentials, '/v5/account/wallet-balance', { accountType: 'UNIFIED' }, context.clock);
    const account = asArray(unified.list)[0] as
      | { coin?: Array<Record<string, unknown>> }
      | undefined;
    if (account === undefined) {
      throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'Bybit TR returned no wallet balance.', {
        brokerId: BROKER_ID,
      });
    }
    const funding = await bybitTrGet<{
      balance?: Array<{ coin?: string; walletBalance?: string; transferBalance?: string }>;
    }>(
      context.http,
      credentials,
      '/v5/asset/transfer/query-account-coins-balance',
      { accountType: 'FUND' },
      context.clock,
    );

    const totals = new Map<string, { cash: string; available: string }>();
    const add = (coin: string, cash: string, available: string): void => {
      const existing = totals.get(coin);
      totals.set(coin, {
        cash: existing === undefined ? cash : addDecimals(existing.cash, cash),
        available: existing === undefined ? available : addDecimals(existing.available, available),
      });
    };
    for (const coin of asArray(account.coin) as Array<Record<string, unknown>>) {
      const code = requireString(BROKER_ID, coin.coin, 'balance.coin');
      const cash = optionalDecimalValue(coin.walletBalance) ?? '0';
      if (Number(cash) === 0) continue;
      add(code, cash, optionalDecimalValue(coin.availableToWithdraw) ?? '0');
    }
    for (const coin of asArray(funding.balance) as Array<Record<string, unknown>>) {
      const code = requireString(BROKER_ID, coin.coin, 'funding.coin');
      const cash = optionalDecimalValue(coin.walletBalance) ?? '0';
      if (Number(cash) === 0) continue;
      add(code, cash, optionalDecimalValue(coin.transferBalance) ?? '0');
    }

    const now = context.clock().toISOString();
    return [...totals.entries()]
      .filter(([, value]) => Number(value.cash) !== 0)
      .map(([currency, value]) => ({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: value.cash,
        buyingPower: value.available,
        marketValue: null,
        totalValue: null,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of reported walletBalance across the Unified and Funding accounts, in coin units.',
          buyingPower:
            'Sum of Unified availableToWithdraw (deprecated upstream, may be empty) and Funding transferBalance, in coin units.',
          marketValue: 'Bybit TR returns usdValue per coin but not a per-coin market value in this mapping.',
          totalValue: 'Bybit TR totalEquity is reported at Unified account level, not per coin.',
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
        currency: 'Bybit TR spot holdings use the asset itself as currency.',
        price: 'Bybit TR wallet balance does not return a price per unit.',
        averagePrice: 'Bybit TR wallet balance does not return an average cost.',
        costBasis: 'Bybit TR wallet balance does not return cost basis.',
        marketValue: 'Bybit TR wallet balance does not return a quote-currency market value in this mapping.',
        unrealizedPnl: 'Bybit TR wallet balance does not return unrealized profit and loss per coin in this mapping.',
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
    const maxPages = normalizeMaxPages(query?.maxPages, 5);
    const range = parseQueryRange(query);
    const endMs = range.toMs ?? context.clock().getTime();
    const startMs = Math.max(range.fromMs ?? endMs - 7 * 86_400_000, endMs - 7 * 86_400_000);
    const output: Transaction[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < maxPages; page += 1) {
      const result = await bybitTrGet<{
        list?: Array<Record<string, unknown>>;
        nextPageCursor?: string;
      }>(
        context.http,
        credentials,
        '/v5/account/transaction-log',
        {
          accountType: 'UNIFIED',
          startTime: Math.floor(startMs),
          endTime: Math.floor(endMs),
          limit: 50,
          cursor,
        },
        context.clock,
      );
      const rows = asArray(result.list) as Array<Record<string, unknown>>;
      for (const row of rows) {
        const rawType = optionalString(row.type) ?? 'UNKNOWN';
        const side = optionalString(row.side);
        const type = transactionType(rawType, side);
        const symbol = optionalString(row.symbol);
        const currency = optionalString(row.currency) ?? 'TRY';
        const quantity = optionalDecimalValue(row.qty) ?? optionalDecimalValue(row.size);
        output.push({
          id: `bybittr-log-${requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'log.id')}`,
          accountId,
          brokerId: BROKER_ID,
          type,
          status: 'settled',
          symbol,
          name: symbol,
          currency,
          quantity: quantity === null ? null : absDecimal(quantity),
          price: optionalDecimalValue(row.tradePrice),
          costBasis: null,
          amount: optionalDecimalValue(row.change) ?? optionalDecimalValue(row.cashFlow),
          fee: optionalDecimalValue(row.fee),
          tradeDate: isoFromUnix(row.transactionTime, 'ms') ?? context.clock().toISOString(),
          settlementDate: null,
          description: `Bybit TR ${rawType}${symbol === null ? '' : ` ${symbol}`}`,
          fieldNotes: notes({
            symbol: symbol === null ? 'Bybit TR transaction log row has no symbol.' : undefined,
            name: symbol === null ? 'Bybit TR transaction log row has no symbol.' : undefined,
            quantity: quantity === null ? 'Bybit TR transaction log row has no qty/size.' : 'Reported qty (or size).',
            price: 'Reported tradePrice when present.',
            costBasis: 'Bybit TR transaction log does not report cost basis.',
            amount: 'Reported change (cashFlow + funding - fee) in the row currency, or cashFlow when change is absent.',
            fee: 'Reported fee; positive is a charge, negative is a rebate.',
            settlementDate: 'Bybit TR transaction log does not report a settlement date.',
            type: `Mapped from Bybit TR transaction log type ${rawType}.`,
          }),
        });
      }
      const next = optionalString(result.nextPageCursor);
      if (next === null || rows.length === 0) break;
      cursor = next;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Bybit TR API keys are deleted by the user in API management.
  }
}
