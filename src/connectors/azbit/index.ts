import { createHmac } from 'node:crypto';
import { absDecimal, addDecimals, multiplyDecimals, subtractDecimals } from '../../core/decimal.js';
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

const BROKER_ID = 'AZBIT';
const BASE_URL = 'https://data.azbit.com';

type AzbitCredentials = { apiKey: string; apiSecret: string; currencyPair: string | null };

function normalizeCredentials(input: Credentials): AzbitCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Azbit credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  const pair = optionalString(input.currencyPair) ?? optionalString(input.symbol);
  return { apiKey, apiSecret, currencyPair: pair?.trim().toUpperCase() ?? null };
}

async function azbitGet<T>(
  http: ConnectorContext['http'],
  credentials: AzbitCredentials,
  path: string,
  query: Record<string, string | undefined> = {},
  now: Date = new Date(),
): Promise<T> {
  const pairs = Object.entries(query)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  const url = `${BASE_URL}${path}${pairs.length > 0 ? `?${pairs.join('&')}` : ''}`;
  const timestamp = String(now.getTime());
  const signature = createHmac('sha256', credentials.apiSecret).update(`${credentials.apiKey}${url}${timestamp}`).digest('hex');
  return requestJson<T>(
    http,
    {
      url,
      headers: {
        'API-PublicKey': credentials.apiKey,
        'API-Signature': signature,
        'API-Timestamp': timestamp,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

/** Azbit spot API connector, read only. Keys with the "User info" permission can read balances and deals. */
export class AzbitConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Azbit',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://data.azbit.com/docs',
    icon: 'assets/icons/AZBIT.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Azbit uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await azbitGet(request.http, credentials, '/api/wallets/balances', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'azbit-main', brokerId: BROKER_ID, name: 'Azbit account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await azbitGet<Record<string, unknown>>(context.http, credentials, '/api/wallets/balances', {}, context.clock());
    const blocked = new Map<string, string>();
    for (const raw of asArray(data?.balancesBlockedInOrder) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = optionalString(raw.currencyCode)?.toUpperCase();
      const amount = optionalDecimalValue(raw.amount);
      if (currency !== null && currency !== undefined && amount !== null) blocked.set(currency, amount);
    }
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of asArray(data?.balances) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.currencyCode, 'balance.currencyCode').toUpperCase();
      const available = optionalDecimalValue(raw.amount) ?? '0';
      const locked = blocked.get(currency) ?? '0';
      if (available === '0' && locked === '0') continue;
      const cash = addDecimals(available, locked);
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: available,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Sum of the available balance and the blocked-in-orders balance.',
          buyingPower: 'Reported available balance amount.',
          marketValue: 'Azbit wallet balances do not include a market value.',
          totalValue: 'Equal to the wallet balance.',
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
    const maxPages = normalizeMaxPages(query?.maxPages, 3);
    const range = parseQueryRange(query);
    const pageSize = Math.min(limit, 100);
    const output: Transaction[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const params: Record<string, string | undefined> = {
        pageNumber: String(page),
        pageSize: String(pageSize),
        sinceDate: range.fromMs === null ? undefined : new Date(range.fromMs).toISOString(),
        endDate: range.toMs === null ? undefined : new Date(range.toMs).toISOString(),
        currencyPairCode: credentials.currencyPair ?? undefined,
      };
      const rows = asArray(await azbitGet<unknown>(context.http, credentials, '/api/user/deals', params, context.clock()));
      for (const raw of rows as Array<Record<string, unknown>>) {
        if (raw === null || typeof raw !== 'object') continue;
        const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
        const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.dealDateUtc, 'deal.dealDateUtc');
        if (id === null || tradeDate === null) continue;
        const isBuy = typeof raw.isUserBuyer === 'boolean' ? raw.isUserBuyer : raw.isBuy === true;
        const quantity = absDecimal(optionalDecimalValue(raw.volume) ?? '0');
        const price = optionalDecimalValue(raw.price);
        const symbol = optionalString(raw.currencyPairCode)?.toUpperCase() ?? credentials.currencyPair ?? 'UNKNOWN';
        const gross = price === null ? null : multiplyDecimals(price, quantity);
        const fee = optionalDecimalValue(raw.commissionAmount);
        output.push({
          id: `azbit-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: isBuy ? 'buy' : 'sell',
          status: 'settled',
          symbol,
          name: symbol,
          currency: optionalString(raw.commissionCurrencyCode)?.toUpperCase() ?? symbol.split('_')[1] ?? 'USDT',
          quantity,
          price,
          costBasis: null,
          amount: gross === null ? null : isBuy ? subtractDecimals('0', absDecimal(gross)) : absDecimal(gross),
          fee: fee === null ? null : absDecimal(fee),
          tradeDate,
          settlementDate: null,
          description: `Azbit ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
          fieldNotes: notes({
            type: 'Mapped from isUserBuyer when present, otherwise isBuy.',
            amount: 'Derived as price × volume; buys are negative and sells positive.',
            fee: 'Reported commissionAmount as an absolute value.',
            costBasis: 'Azbit deal history does not report cost basis.',
            settlementDate: 'Azbit spot deals settle immediately.',
            currency: 'Uses commissionCurrencyCode when present, otherwise the quote part of the pair or USDT.',
          }),
        });
      }
      if (rows.length < pageSize) break;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Azbit API keys are deleted by the user on the Azbit API settings page.
  }
}
