import { createHmac } from 'node:crypto';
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

const BROKER_ID = 'YOBIT';
const BASE_URL = 'https://yobit.net/tapi/';
const NONCE_MAX = 2_147_483_646;

type YoBitCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): YoBitCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'YoBit credentials require apiKey and apiSecret.', {
      brokerId: BROKER_ID,
    });
  }
  return { apiKey, apiSecret };
}

// YoBit requires each nonce to exceed the previous one for the key (max
// 2147483646). Seconds since epoch stay below that cap until 2038; a
// per-key in-process floor keeps rapid successive calls strictly increasing.
const lastNonceByKey = new Map<string, number>();

function nextNonce(apiKey: string, clock: () => Date): number {
  const seconds = Math.floor(clock().getTime() / 1000);
  const nonce = Math.max(seconds, (lastNonceByKey.get(apiKey) ?? 0) + 1);
  if (nonce > NONCE_MAX) {
    throw new OpenBrokerError('INVALID_INPUT', 'YoBit nonce space is exhausted for this key; create a new info-only key.', {
      brokerId: BROKER_ID,
    });
  }
  lastNonceByKey.set(apiKey, nonce);
  return nonce;
}

async function yobitCall(
  http: ConnectorContext['http'],
  credentials: YoBitCredentials,
  method: string,
  params: Record<string, string | number | undefined>,
  clock: () => Date,
): Promise<Record<string, unknown>> {
  const form = new URLSearchParams();
  form.append('method', method);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) form.append(key, String(value));
  }
  form.append('nonce', String(nextNonce(credentials.apiKey, clock)));
  const body = form.toString();
  // Official signing: HMAC-SHA512 (hex) of the POST parameters with the secret.
  const signature = createHmac('sha512', credentials.apiSecret).update(body).digest('hex');
  const sensitive = [credentials.apiKey, credentials.apiSecret, signature];
  const response = await requestJson<{ success?: number; return?: unknown; error?: string }>(
    http,
    {
      url: BASE_URL,
      method: 'POST',
      headers: {
        Key: credentials.apiKey,
        Sign: signature,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    },
    BROKER_ID,
    sensitive,
  );
  if (typeof response !== 'object' || response === null) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'YoBit returned no response data.', { brokerId: BROKER_ID });
  }
  if (response.success !== 1) {
    // Never echo the broker error verbatim; it could contain credential material.
    let message = optionalString(response.error) ?? 'YoBit rejected the request.';
    for (const value of sensitive) {
      if (value.length >= 4) message = message.split(value).join('[redacted]');
    }
    message = message.slice(0, 300);
    if (/key|sign|nonce|auth|invalid/i.test(message)) {
      throw new OpenBrokerError('AUTH_FAILED', message, { brokerId: BROKER_ID });
    }
    if (/privilege|permission|right/i.test(message)) {
      throw new OpenBrokerError('PERMISSION_DENIED', message, { brokerId: BROKER_ID });
    }
    throw new OpenBrokerError('BROKER_ERROR', message, { brokerId: BROKER_ID });
  }
  if (typeof response.return !== 'object' || response.return === null) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'YoBit returned no result data.', { brokerId: BROKER_ID });
  }
  return response.return as Record<string, unknown>;
}

function assertInfoOnly(info: Record<string, unknown>): void {
  const rights = (typeof info.rights === 'object' && info.rights !== null ? info.rights : {}) as Record<string, unknown>;
  if (Number(rights.info) !== 1) {
    throw new OpenBrokerError('PERMISSION_DENIED', 'The YoBit API key does not have the info privilege.', {
      brokerId: BROKER_ID,
    });
  }
  if (Number(rights.trade) === 1 || Number(rights.withdraw) === 1) {
    throw new OpenBrokerError(
      'INVALID_INPUT',
      'YoBit key has trade or withdraw privilege. Create an info-only key (info privilege, without trade or withdraw) and use that instead.',
      { brokerId: BROKER_ID },
    );
  }
}

async function fetchInfo(
  http: ConnectorContext['http'],
  credentials: YoBitCredentials,
  clock: () => Date,
): Promise<Record<string, unknown>> {
  const info = await yobitCall(http, credentials, 'getInfo', {}, clock);
  assertInfoOnly(info);
  return info;
}

function fundsMap(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/**
 * YoBit Trade API connector, read only. Uses a self-serve API key with only
 * the info privilege; keys with trade or withdraw privilege are rejected.
 */
export class YoBitConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'YoBit',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://yobit.net/en/api',
    icon: 'assets/icons/YOBIT.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'YoBit uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await fetchInfo(request.http, credentials, request.clock);
    return { status: 'connected', credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'yobit-main', brokerId: BROKER_ID, name: 'YoBit account', type: 'crypto', currency: 'BTC', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const info = await fetchInfo(context.http, credentials, context.clock);
    const funds = fundsMap(info.funds);
    const inclOrders = fundsMap(info.funds_incl_orders);
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const coin of new Set([...Object.keys(funds), ...Object.keys(inclOrders)])) {
      const available = optionalDecimalValue(funds[coin]) ?? '0';
      const total = optionalDecimalValue(inclOrders[coin]) ?? available;
      if (Number(total) === 0 && Number(available) === 0) continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency: coin.toUpperCase(),
        cash: total,
        buyingPower: available,
        marketValue: null,
        totalValue: null,
        updatedAt: isoFromUnix(info.server_time, 's') ?? now,
        fieldNotes: notes({
          cash: 'Reported funds_incl_orders (balance including money on open orders).',
          buyingPower: 'Reported funds (available balance excluding open orders).',
          marketValue: 'YoBit balances are asset quantities without a quote-currency market value.',
          totalValue: 'YoBit getInfo does not return a total account value.',
        }),
      });
    }
    return output.sort((a, b) => a.currency.localeCompare(b.currency));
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
        currency: 'YoBit spot holdings use the asset itself as currency.',
        price: 'YoBit getInfo does not return a price per unit.',
        averagePrice: 'YoBit getInfo does not return an average cost.',
        costBasis: 'YoBit getInfo does not return cost basis.',
        marketValue: 'YoBit getInfo does not return a quote-currency market value.',
        unrealizedPnl: 'YoBit getInfo does not return unrealized profit and loss.',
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
    const range = parseQueryRange(query);
    // Newest first; date range is applied locally because YoBit's since/end
    // parameters force ascending order and a one-week lookback limit.
    const history = await yobitCall(
      context.http,
      credentials,
      'TradeHistory',
      { count: Math.min(limit, 1000), order: 'DESC' },
      context.clock,
    );
    const output: Transaction[] = [];
    for (const [tradeId, raw] of Object.entries(history)) {
      if (typeof raw !== 'object' || raw === null) continue;
      const row = raw as Record<string, unknown>;
      const pair = requireString(BROKER_ID, row.pair, 'trade.pair').toUpperCase();
      const isSell = optionalString(row.type)?.toLowerCase() === 'sell';
      const quantity = absDecimal(optionalDecimalValue(row.amount) ?? '0');
      const price = optionalDecimalValue(row.rate);
      const gross = price === null ? null : multiplyDecimals(price, quantity);
      const quote = pair.includes('_') ? pair.slice(pair.lastIndexOf('_') + 1) : 'BTC';
      output.push({
        id: `yobit-trade-${tradeId}`,
        accountId,
        brokerId: BROKER_ID,
        type: isSell ? 'sell' : 'buy',
        status: 'settled',
        symbol: pair,
        name: pair,
        currency: quote,
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : isSell ? gross : subtractDecimals('0', gross),
        fee: null,
        tradeDate: isoFromUnix(row.timestamp, 's') ?? context.clock().toISOString(),
        settlementDate: null,
        description: `YoBit ${isSell ? 'sell' : 'buy'} ${quantity} ${pair}`,
        fieldNotes: notes({
          currency: 'Quote currency taken from the pair suffix.',
          costBasis: 'YoBit TradeHistory does not report cost basis.',
          amount: 'Derived as amount × rate, signed by type.',
          fee: 'YoBit TradeHistory does not report a fee.',
          settlementDate: 'YoBit spot trades settle immediately.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // YoBit API keys are deleted by the user in the API key section.
  }
}
