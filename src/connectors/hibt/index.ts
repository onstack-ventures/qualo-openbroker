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
  HttpClient,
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

const BROKER_ID = 'HIBT';
const BASE_URL = 'https://api.hibt0.com/user-open-api';

type HibtCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): HibtCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Hibt credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

function sanitize(text: string, credentials: HibtCredentials): string {
  return text
    .split(credentials.apiKey).join('[redacted]')
    .split(credentials.apiSecret).join('[redacted]')
    .slice(0, 300);
}

async function hibtPost<T>(
  http: HttpClient,
  credentials: HibtCredentials,
  path: string,
  params: Record<string, string>,
  now: Date,
): Promise<T> {
  const timestamp = String(now.getTime());
  const signed: Record<string, string> = { ...params, reqTime: timestamp, timestamp };
  const signString = Object.keys(signed)
    .sort()
    .map((key) => `${key}=${signed[key]}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(signString).digest('hex');
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, reqTime: timestamp })) {
    body.append(key, value);
  }
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}`,
      method: 'POST',
      headers: {
        'X-ACCESS-KEY': credentials.apiKey,
        'X-TIMESTAMP': timestamp,
        'X-SIGNATURE': signature,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function unwrap(response: unknown, credentials: HibtCredentials): Record<string, unknown> {
  if (response === null || typeof response !== 'object') {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'Hibt returned no response data.', { brokerId: BROKER_ID });
  }
  const record = response as Record<string, unknown>;
  const code = optionalString(record.code) ?? (typeof record.code === 'number' ? String(record.code) : '');
  if (code !== '' && code !== '0') {
    const message = sanitize(optionalString(record.message) ?? 'Hibt rejected the request.', credentials);
    const details = { brokerCode: code };
    if (code === '1101' || code === '1102' || code === '2102' || code === '2201') {
      throw new OpenBrokerError('AUTH_FAILED', message, { brokerId: BROKER_ID, details });
    }
    if (code === '1103' || code === '220013' || code === '220014' || code === '210020') {
      throw new OpenBrokerError('PERMISSION_DENIED', message, { brokerId: BROKER_ID, details });
    }
    if (code === '1001') {
      throw new OpenBrokerError('RATE_LIMITED', message, { brokerId: BROKER_ID, retryable: true, details });
    }
    throw new OpenBrokerError('BROKER_ERROR', message, { brokerId: BROKER_ID, details });
  }
  if (record.data === undefined) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'Hibt response has no data.', { brokerId: BROKER_ID });
  }
  return record;
}

function textOf(value: unknown): string {
  return optionalString(value) ?? (typeof value === 'number' ? String(value) : '');
}

function mapBillType(secondLevel: unknown): TransactionType {
  const code = textOf(secondLevel);
  if (code === '1') return 'deposit';
  if (code === '4') return 'buy';
  if (code === '5') return 'sell';
  return 'other';
}

/** Hibt spot API connector, read only. API keys are created in the app API management with query and trading permissions chosen separately. */
export class HibtConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Hibt',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://apidoc.hibt.co/hibt-openapi-en',
    icon: 'assets/icons/HIBT.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Hibt uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    unwrap(await hibtPost(request.http, credentials, '/v1/account/balance', {}, request.clock()), credentials);
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'hibt-main', brokerId: BROKER_ID, name: 'Hibt account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const envelope = unwrap(
      await hibtPost(context.http, credentials, '/v1/account/balance', {}, context.clock()),
      credentials,
    );
    const merged = new Map<string, { available: string; frozen: string }>();
    for (const raw of asArray(envelope.data)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = requireString(BROKER_ID, row.coin, 'balance.coin').toUpperCase();
      const available = optionalDecimalValue(row.balance) ?? '0';
      const frozen = optionalDecimalValue(row.frozenBalance) ?? '0';
      if (available === '0' && frozen === '0') continue;
      const current = merged.get(currency);
      merged.set(currency, {
        available: addDecimals(current?.available ?? '0', available),
        frozen: addDecimals(current?.frozen ?? '0', frozen),
      });
    }
    const now = context.clock().toISOString();
    return Array.from(merged.entries()).map(([currency, values]) => {
      const total = addDecimals(values.available, values.frozen);
      return {
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: total,
        buyingPower: values.available,
        marketValue: null,
        totalValue: total,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of available balance and frozen balance.',
          buyingPower: 'Available balance only.',
          marketValue: 'Hibt spot balances do not include a market value.',
          totalValue: 'Equal to the total wallet balance.',
        }),
      };
    });
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange({ from: query?.from, to: query?.to });
    const limit = normalizeLimit(query?.limit, 100);
    const now = context.clock();
    const startTime = range.fromMs ?? now.getTime() - 30 * 86_400_000;
    const endTime = range.toMs ?? now.getTime();

    const balanceEnvelope = unwrap(
      await hibtPost(context.http, credentials, '/v1/account/balance', {}, now),
      credentials,
    );
    const coins = new Set<string>();
    for (const raw of asArray(balanceEnvelope.data)) {
      if (raw === null || typeof raw !== 'object') continue;
      const coin = optionalString((raw as Record<string, unknown>).coin);
      if (coin !== null && coin.length > 0) coins.add(coin.toUpperCase());
    }

    const output: Transaction[] = [];
    for (const coin of coins) {
      let envelope: Record<string, unknown>;
      try {
        envelope = unwrap(
          await hibtPost(
            context.http,
            credentials,
            '/v1/account/bill',
            { coin, startTime: String(startTime), endTime: String(endTime) },
            now,
          ),
          credentials,
        );
      } catch (error) {
        if (error instanceof OpenBrokerError && error.code === 'PERMISSION_DENIED') continue;
        throw error;
      }
      for (const raw of asArray(envelope.data)) {
        if (raw === null || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const createTime = isoFromUnix(row.createTime, 'ms');
        const currency = (optionalString(row.coinUnit) ?? coin).toUpperCase();
        if (createTime === null) continue;
        const type = mapBillType(row.secondLevelBillType);
        const parsedAmount = optionalDecimalValue(row.amount);
        const magnitude = parsedAmount === null ? null : absDecimal(parsedAmount);
        let signedAmount: string | null = null;
        if (magnitude !== null) {
          signedAmount = type === 'withdrawal' || type === 'sell' ? subtractDecimals('0', magnitude) : magnitude;
        }
        const idParts = [textOf(row.uid) || 'uid', textOf(row.createTime), currency, textOf(row.secondLevelBillType) || 'bill'];
        output.push({
          id: `hibt-${idParts.join('-')}`,
          accountId,
          brokerId: BROKER_ID,
          type,
          status: 'settled',
          symbol: null,
          name: null,
          currency,
          quantity: magnitude,
          price: null,
          costBasis: null,
          amount: signedAmount,
          fee: null,
          tradeDate: createTime,
          settlementDate: null,
          description: `Hibt bill type ${textOf(row.secondLevelBillType) || 'unknown'}`,
          fieldNotes: notes({
            symbol: 'Hibt bill rows do not include a trading symbol.',
            price: 'Hibt bill rows do not include a price.',
            amount: type === 'sell' || type === 'withdrawal' ? 'Shown as a negative coin amount.' : 'Shown as a positive coin amount.',
            fee: 'Hibt bill rows do not report a fee.',
            settlementDate: 'Hibt bill rows report one creation time.',
          }),
        });
      }
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Hibt API keys are deleted by the user in the app API management.
  }
}
