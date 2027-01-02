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
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'COINCATCH';
const BASE_URL = 'https://api.coincatch.com';

type CoinCatchCredentials = { apiKey: string; apiSecret: string; passphrase: string };

function normalizeCredentials(input: Credentials): CoinCatchCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  const passphrase = typeof input.passphrase === 'string' ? input.passphrase.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0 || passphrase.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'CoinCatch credentials require apiKey, apiSecret and passphrase.', {
      brokerId: BROKER_ID,
    });
  }
  return { apiKey, apiSecret, passphrase };
}

function redactSensitive(text: string, values: string[]): string {
  let output = text;
  for (const value of values) {
    if (value.length >= 4) output = output.split(value).join('[redacted]');
  }
  return output.slice(0, 300);
}

async function coincatchRequest<T>(
  http: ConnectorContext['http'],
  credentials: CoinCatchCredentials,
  method: 'GET' | 'POST',
  path: string,
  body: Record<string, unknown> | undefined,
  clock: () => Date,
): Promise<T> {
  const timestamp = String(clock().getTime());
  const bodyText = body === undefined ? '' : JSON.stringify(body);
  // Official signing: HMAC-SHA256 (Base64) over timestamp + METHOD + requestPath + body,
  // with "?queryString" inserted after the path only when a query string is present.
  const signature = createHmac('sha256', credentials.apiSecret)
    .update(`${timestamp}${method}${path}${bodyText}`)
    .digest('base64');
  const sensitive = [credentials.apiKey, credentials.apiSecret, credentials.passphrase, signature];
  const response = await requestJson<{ code?: string; msg?: string; message?: string; data?: unknown }>(
    http,
    {
      url: `${BASE_URL}${path}`,
      method,
      headers: {
        'ACCESS-KEY': credentials.apiKey,
        'ACCESS-SIGN': signature,
        'ACCESS-TIMESTAMP': timestamp,
        'ACCESS-PASSPHRASE': credentials.passphrase,
        'content-type': 'application/json',
        locale: 'en-US',
      },
      body: body === undefined ? undefined : bodyText,
    },
    BROKER_ID,
    sensitive,
  );
  if (typeof response !== 'object' || response === null) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'CoinCatch returned no response data.', { brokerId: BROKER_ID });
  }
  if (response.code !== undefined && response.code !== '00000') {
    const raw = optionalString(response.msg) ?? optionalString(response.message) ?? 'CoinCatch rejected the request.';
    const message = redactSensitive(raw, sensitive);
    if (/api ?key|passphrase|sign|auth|unauthor/i.test(message)) {
      throw new OpenBrokerError('AUTH_FAILED', message, { brokerId: BROKER_ID, details: { coincatchCode: response.code } });
    }
    if (/permission|forbidden|access/i.test(message)) {
      throw new OpenBrokerError('PERMISSION_DENIED', message, { brokerId: BROKER_ID, details: { coincatchCode: response.code } });
    }
    throw new OpenBrokerError('BROKER_ERROR', message, { brokerId: BROKER_ID, details: { coincatchCode: response.code } });
  }
  return response.data as T;
}

function mapBillType(groupType: string | null, bizType: string | null): TransactionType {
  const biz = (bizType ?? '').toLowerCase();
  const group = (groupType ?? '').toLowerCase();
  if (biz === 'buy' || biz === 'sell') return biz;
  if (biz === 'deposit' || group === 'deposit') return 'deposit';
  if (biz === 'withdraw' || group === 'withdraw') return 'withdrawal';
  if (biz.startsWith('transfer') || group === 'transfer') return 'transfer';
  if (biz.includes('handling fee') || biz === 'fee') return 'fee';
  return 'other';
}

/**
 * CoinCatch spot API connector, read only. Uses a user API key whose only
 * permission is the default, mandatory Read-Only permission (no Trade,
 * Transfer or Withdraw permission).
 */
export class CoinCatchConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'CoinCatch',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://coincatch.github.io/github.io/en/spot/',
    icon: 'assets/icons/COINCATCH.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'CoinCatch uses an API key, secret and passphrase.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await coincatchRequest(request.http, credentials, 'GET', '/api/spot/v1/account/assets', undefined, request.clock);
    return { status: 'connected', credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'coincatch-main', brokerId: BROKER_ID, name: 'CoinCatch account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await coincatchRequest<unknown>(
      context.http,
      credentials,
      'GET',
      '/api/spot/v1/account/assets',
      undefined,
      context.clock,
    );
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const row of asArray(data) as Array<Record<string, unknown>>) {
      const available = optionalDecimalValue(row.available) ?? '0';
      const frozen = optionalDecimalValue(row.frozen) ?? '0';
      const lock = optionalDecimalValue(row.lock) ?? '0';
      const total = addDecimals(addDecimals(available, frozen), lock);
      if (Number(total) === 0) continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency: requireString(BROKER_ID, row.coinName, 'asset.coinName').toUpperCase(),
        cash: total,
        buyingPower: available,
        marketValue: null,
        totalValue: null,
        updatedAt: isoFromUnix(row.uTime, 's') ?? now,
        fieldNotes: notes({
          cash: 'Derived as available + frozen + lock.',
          buyingPower: 'Reported available balance.',
          marketValue: 'CoinCatch spot assets are quantities without a quote-currency market value.',
          totalValue: 'CoinCatch spot assets do not return a total account value.',
        }),
      });
    }
    return output;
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
        currency: 'CoinCatch spot holdings use the asset itself as currency.',
        price: 'CoinCatch spot assets do not return a price per unit.',
        averagePrice: 'CoinCatch spot assets do not return an average cost.',
        costBasis: 'CoinCatch spot assets do not return cost basis.',
        marketValue: 'CoinCatch spot assets do not return a quote-currency market value.',
        unrealizedPnl: 'CoinCatch spot assets do not return unrealized profit and loss.',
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
    // Bills are a read-only POST query; limit is capped at 500 by CoinCatch.
    const data = await coincatchRequest<unknown>(
      context.http,
      credentials,
      'POST',
      '/api/spot/v1/account/bills',
      { limit: String(Math.min(limit, 500)) },
      context.clock,
    );
    const output: Transaction[] = [];
    for (const row of asArray(data) as Array<Record<string, unknown>>) {
      const billId = requireString(BROKER_ID, row.billId === undefined ? undefined : String(row.billId), 'bill.billId');
      const coin = requireString(BROKER_ID, row.coinName, 'bill.coinName').toUpperCase();
      const groupType = optionalString(row.groupType);
      const bizType = optionalString(row.bizType);
      const type = mapBillType(groupType, bizType);
      const quantity = optionalDecimalValue(row.quantity);
      const tradeDate = isoFromUnix(row.cTime, 's') ?? context.clock().toISOString();
      output.push({
        id: `coincatch-bill-${billId}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: 'settled',
        symbol: coin,
        name: coin,
        currency: coin,
        quantity: quantity === null ? null : absDecimal(quantity),
        price: null,
        costBasis: null,
        amount: quantity,
        fee: optionalDecimalValue(row.fees),
        tradeDate,
        settlementDate: null,
        description: `CoinCatch ${bizType ?? groupType ?? type} ${coin}`,
        fieldNotes: notes({
          currency: 'Bills are denominated in the bill coin itself.',
          price: 'CoinCatch bills do not report a price per unit.',
          costBasis: 'CoinCatch bills do not report cost basis.',
          amount: 'Reported bill quantity, signed as returned by CoinCatch.',
          fee: 'Reported fees.',
          settlementDate: 'CoinCatch bills do not report a settlement date.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // CoinCatch API keys are deleted by the user in API management.
  }
}
