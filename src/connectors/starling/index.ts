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
  firstString,
  inRange,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'STARLING';
const BASE_URL = 'https://api.starlingbank.com';

type StarlingCredentials = { token: string };

function normalizeCredentials(input: Credentials): StarlingCredentials {
  const token =
    typeof input.token === 'string' && input.token.trim().length > 0
      ? input.token.trim()
      : typeof input.apiKey === 'string'
        ? input.apiKey.trim()
        : '';
  if (token.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Starling Bank requires a personal access token.', { brokerId: BROKER_ID });
  }
  return { token };
}

async function starlingGet<T>(
  http: ConnectorContext['http'],
  credentials: StarlingCredentials,
  path: string,
  query: Record<string, string> = {},
): Promise<T> {
  const search = new URLSearchParams(query).toString();
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${search.length > 0 ? `?${search}` : ''}`,
      headers: { Authorization: `Bearer ${credentials.token}` },
    },
    BROKER_ID,
    [credentials.token],
  );
}

function minorUnitsToDecimal(value: unknown, currency: string): string {
  const number = typeof value === 'number' ? value : Number(optionalDecimalValue(value) ?? '0');
  if (!Number.isFinite(number)) return '0';
  const exponent = currency === 'JPY' ? 0 : 2;
  const negative = number < 0;
  const digits = Math.abs(Math.trunc(number)).toString().padStart(exponent + 1, '0');
  const whole = digits.slice(0, digits.length - exponent);
  const frac = digits.slice(digits.length - exponent).replace(/0+$/, '');
  const sign = negative && (whole !== '0' || frac.length > 0) ? '-' : '';
  return frac.length > 0 ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

function moneyField(value: unknown, fallbackCurrency: string): { currency: string; amount: string } {
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const currency = optionalString(record.currency)?.toUpperCase() ?? fallbackCurrency;
    return { currency, amount: minorUnitsToDecimal(record.minorUnits, currency) };
  }
  return { currency: fallbackCurrency, amount: minorUnitsToDecimal(value, fallbackCurrency) };
}

/** Starling Bank API v2 connector, read only. Personal access tokens can be limited to read scopes. */
export class StarlingConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Starling Bank',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://developer.starlingbank.com/docs',
    icon: 'assets/icons/STARLING.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Starling Bank uses a personal access token.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    const response = await starlingGet<{ accounts?: unknown }>(request.http, credentials, '/api/v2/accounts');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: asArray(response?.accounts).length };
  }

  async listAccounts(context: ConnectorContext): Promise<Account[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await starlingGet<{ accounts?: unknown }>(context.http, credentials, '/api/v2/accounts');
    const output: Account[] = [];
    for (const raw of asArray(response?.accounts) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = requireString(BROKER_ID, raw.accountUid, 'account.accountUid');
      const currency = optionalString(raw.currency)?.toUpperCase() ?? 'GBP';
      const name = optionalString(raw.name) ?? `Starling ${optionalString(raw.accountType) ?? 'account'}`;
      output.push({
        id,
        brokerId: BROKER_ID,
        name,
        type: 'cash',
        currency,
        isDemo: false,
        status: 'active',
      });
    }
    return output;
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const balance = await starlingGet<Record<string, unknown>>(context.http, credentials, `/api/v2/accounts/${accountId}/balance`);
    const account = (await this.listAccounts(context)).find((item) => item.id === accountId);
    const fallbackCurrency = account?.currency ?? 'GBP';
    const effective = moneyField(balance.effectiveBalance ?? balance.amount, fallbackCurrency);
    const cleared = moneyField(balance.clearedBalance, effective.currency);
    const updatedAt = context.clock().toISOString();
    return [
      {
        accountId,
        brokerId: BROKER_ID,
        currency: effective.currency,
        cash: effective.amount,
        buyingPower: effective.amount,
        marketValue: null,
        totalValue: cleared.amount,
        updatedAt,
        fieldNotes: notes({
          cash: 'Reported effectiveBalance, converted from minor units (pence or cents).',
          buyingPower: 'Equal to effectiveBalance, which includes pending outgoing transactions.',
          marketValue: 'Starling bank accounts do not hold securities, so market value is not reported.',
          totalValue: 'Reported clearedBalance (settled balance only), converted from minor units.',
        }),
      },
    ];
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const accountsResponse = await starlingGet<{ accounts?: unknown }>(context.http, credentials, '/api/v2/accounts');
    const account = (asArray(accountsResponse?.accounts) as Array<Record<string, unknown>>).find(
      (raw) => raw !== null && typeof raw === 'object' && optionalString(raw.accountUid) === accountId,
    );
    const categoryUid = optionalString(account?.defaultCategory);
    if (categoryUid === null) return [];
    const accountCurrency = optionalString(account?.currency)?.toUpperCase() ?? 'GBP';
    const range = parseQueryRange(query);
    const now = context.clock();
    const maxTime = range.toMs === null ? now : new Date(range.toMs);
    const minTime = range.fromMs === null ? new Date(maxTime.getTime() - 90 * 24 * 60 * 60 * 1000) : new Date(range.fromMs);
    const response = await starlingGet<{ feedItems?: unknown }>(
      context.http,
      credentials,
      `/api/v2/feed/account/${accountId}/category/${categoryUid}/paginated-transactions`,
      {
        minTransactionTimestamp: minTime.toISOString(),
        maxTransactionTimestamp: maxTime.toISOString(),
      },
    );
    const output: Transaction[] = [];
    for (const raw of asArray(response?.feedItems) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.feedItemUid);
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.transactionTime, 'feedItem.transactionTime');
      if (id === null || tradeDate === null) continue;
      const direction = (optionalString(raw.direction) ?? '').toUpperCase();
      const isInbound = direction === 'IN';
      const money = moneyField(raw.amount, accountCurrency);
      const feeMoney = raw.totalFeeAmount === null || raw.totalFeeAmount === undefined ? null : moneyField(raw.totalFeeAmount, money.currency);
      const state = (optionalString(raw.status) ?? '').toUpperCase();
      const status = state === 'SETTLED' ? 'settled' : state === 'PENDING' ? 'pending' : 'unknown';
      const source = optionalString(raw.source);
      const counterParty = optionalString(raw.counterPartyName);
      const reference = optionalString(raw.reference);
      const settlementDate = optionalIsoTimestamp(BROKER_ID, raw.settlementTime, 'feedItem.settlementTime');
      output.push({
        id: `starling-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isInbound ? 'deposit' : 'withdrawal',
        status,
        symbol: money.currency,
        name: counterParty ?? source ?? money.currency,
        currency: money.currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: isInbound ? money.amount : money.amount.startsWith('-') ? money.amount : `-${money.amount}`,
        fee: feeMoney === null ? null : feeMoney.amount,
        tradeDate,
        settlementDate,
        description: reference ?? counterParty ?? (source === null ? null : `Starling ${source}`),
        fieldNotes: notes({
          type: 'Mapped from direction; IN is deposit and OUT is withdrawal.',
          amount: 'Reported amount converted from minor units; IN is positive and OUT is negative.',
          status: 'Mapped from feed status; SETTLED is settled, PENDING is pending, other values are unknown.',
          fee: 'Reported totalFeeAmount converted from minor units, when present.',
          settlementDate: 'Reported settlementTime, when present.',
          symbol: 'The transaction currency code.',
          quantity: 'Bank feed transactions do not report an asset quantity.',
          price: 'Bank feed transactions do not report a price.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range)));
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Starling personal access tokens are revoked by the user in the Developer Portal.
  }
}
