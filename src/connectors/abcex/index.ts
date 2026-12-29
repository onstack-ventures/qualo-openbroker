import { createHmac } from 'node:crypto';
import { addDecimals, subtractDecimals } from '../../core/decimal.js';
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
  inRange,
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'ABCEX';
const BASE_URL = 'https://api.abcex.io';

type AbcexCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): AbcexCredentials {
  const apiKey = (typeof input.apiKey === 'string' ? input.apiKey : typeof input.publicKey === 'string' ? input.publicKey : '').trim();
  const apiSecret = (
    typeof input.apiSecret === 'string' ? input.apiSecret : typeof input.secretKey === 'string' ? input.secretKey : ''
  ).trim();
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'ABCEX credentials require a public key and secret key.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function abcexGet<T>(
  http: ConnectorContext['http'],
  credentials: AbcexCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const search = new URLSearchParams(query).toString();
  const fullPath = `${path}${search.length > 0 ? `?${search}` : ''}`;
  const timestamp = String(now.getTime());
  const message = `${timestamp}\nGET\n${fullPath}\n`;
  const signature = createHmac('sha256', credentials.apiSecret).update(message).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${fullPath}`,
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': credentials.apiKey,
        'X-API-Timestamp': timestamp,
        'X-API-Signature': signature,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

function mapStatus(raw: unknown): TransactionStatus {
  const text = (optionalString(raw) ?? '').toLowerCase();
  if (text === 'completed') return 'settled';
  if (text === 'canceled' || text === 'cancelled' || text === 'rejected') return 'cancelled';
  if (text === 'creating' || text === 'submitted' || text === 'processing') return 'pending';
  return 'unknown';
}

/** ABCEX spot API connector, read only. Keys can be set to "Reading" level per category. */
export class AbcexConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'ABCEX',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://abcex.readme.io/reference/intro',
    icon: 'assets/icons/ABCEX.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'ABCEX uses a public key and secret key.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await abcexGet(request.http, credentials, '/api/v1/accounting/client/report-account/accounts/overview', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'abcex-main', brokerId: BROKER_ID, name: 'ABCEX account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await abcexGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/api/v1/accounting/client/report-account/accounts/overview',
      {},
      context.clock(),
    );
    const accounts = data?.accounts;
    const merged = new Map<string, { cash: string; buyingPower: string }>();
    if (accounts !== null && typeof accounts === 'object') {
      for (const list of Object.values(accounts as Record<string, unknown>)) {
        for (const raw of asArray(list) as Array<Record<string, unknown>>) {
          if (raw === null || typeof raw !== 'object') continue;
          const currency = requireString(BROKER_ID, raw.currencyId, 'balance.currencyId').toUpperCase();
          const available = optionalDecimalValue(raw.serviceBalance) ?? '0';
          const held = optionalDecimalValue(raw.heldBalance) ?? '0';
          if (available === '0' && held === '0') continue;
          const current = merged.get(currency);
          merged.set(currency, {
            cash: addDecimals(current?.cash ?? '0', addDecimals(available, held)),
            buyingPower: addDecimals(current?.buyingPower ?? '0', available),
          });
        }
      }
    }
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const [currency, values] of merged) {
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: values.cash,
        buyingPower: values.buyingPower,
        marketValue: null,
        totalValue: values.cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of serviceBalance and heldBalance across all ABCEX accounts for the currency.',
          buyingPower: 'Sum of serviceBalance across all ABCEX accounts for the currency.',
          marketValue: 'ABCEX wallet balances do not include a market value.',
          totalValue: 'Equal to the combined wallet balance.',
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
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const data = await abcexGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/api/v1/wallet/transactions/list/my',
      { limit: String(Math.min(limit, 100)), page: '1' },
      context.clock(),
    );
    const rows = Array.isArray(data) ? data : asArray(data?.data);
    const output: Transaction[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id);
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.createdAt, 'transaction.createdAt');
      if (id === null || tradeDate === null) continue;
      const direction = (optionalString(raw.direction) ?? '').toLowerCase();
      const isIncoming = direction === 'in' || direction === 'incoming';
      const amount = optionalDecimalValue(raw.amount);
      output.push({
        id: `abcex-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isIncoming ? 'deposit' : 'withdrawal',
        status: mapStatus(raw.status),
        symbol: null,
        name: optionalString(raw.method),
        currency: (optionalString(raw.currencyId) ?? 'UNKNOWN').toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount: amount === null ? null : isIncoming ? amount : subtractDecimals('0', amount),
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `ABCEX ${optionalString(raw.method) ?? 'transaction'} ${direction || 'unknown'}`,
        fieldNotes: notes({
          type: 'Mapped from direction; incoming is deposit, outgoing is withdrawal.',
          symbol: 'ABCEX wallet transactions are deposits, withdrawals and transfers; no trading symbol is reported.',
          amount: 'Reported amount; incoming is positive and outgoing is negative.',
          fee: 'ABCEX transaction history does not report a fee.',
          settlementDate: 'ABCEX transaction history does not report a settlement date.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // ABCEX API keys are deleted by the user on the ABCEX API keys page.
  }
}
