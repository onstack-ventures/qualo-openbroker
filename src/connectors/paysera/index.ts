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
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'PAYSERA';
const BASE_URL = 'https://api.paysera.com';
const DAY_MS = 86_400_000;

type PayseraCredentials = { accessToken: string; accountNumber: string; currency?: string };

function normalizeCredentials(input: Credentials): PayseraCredentials {
  const accessToken =
    typeof input.accessToken === 'string' && input.accessToken.trim().length > 0
      ? input.accessToken.trim()
      : typeof input.token === 'string' && input.token.trim().length > 0
        ? input.token.trim()
        : typeof input.apiKey === 'string'
          ? input.apiKey.trim()
          : '';
  const accountNumber =
    typeof input.accountNumber === 'string' ? input.accountNumber.trim().toUpperCase() : '';
  if (accessToken.length === 0 || accountNumber.length === 0) {
    throw new OpenBrokerError(
      'INVALID_INPUT',
      'Paysera credentials require accessToken (personal access token) and accountNumber (for example EVP1234567890).',
      { brokerId: BROKER_ID },
    );
  }
  if (!/^EVP\d+$/.test(accountNumber)) {
    throw new OpenBrokerError(
      'INVALID_INPUT',
      'Paysera accountNumber must be EVP followed by digits, for example EVP1234567890.',
      { brokerId: BROKER_ID },
    );
  }
  const currency =
    typeof input.currency === 'string' && input.currency.trim().length > 0
      ? input.currency.trim().toUpperCase()
      : undefined;
  return currency === undefined ? { accessToken, accountNumber } : { accessToken, accountNumber, currency };
}

async function payseraGet<T>(
  http: ConnectorContext['http'],
  credentials: PayseraCredentials,
  path: string,
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}`,
      headers: { Authorization: `Bearer ${credentials.accessToken}`, accept: 'application/json' },
      query,
    },
    BROKER_ID,
    [credentials.accessToken],
  );
}

function accountPath(credentials: PayseraCredentials, suffix: string): string {
  return `/public/account/rest/v1/accounts/${encodeURIComponent(credentials.accountNumber)}${suffix}`;
}

/** Money objects are { amount: "1250.00", currency: "EUR" }. */
function moneyAmount(value: unknown): string | null {
  if (value !== null && typeof value === 'object') {
    return optionalDecimalValue((value as Record<string, unknown>).amount);
  }
  return optionalDecimalValue(value);
}

function moneyCurrency(value: unknown): string | null {
  if (value !== null && typeof value === 'object') {
    return optionalString((value as Record<string, unknown>).currency)?.toUpperCase() ?? null;
  }
  return null;
}

function mapTransactionType(rawType: string | null, direction: string | null): TransactionType {
  const type = rawType?.toLowerCase() ?? '';
  if (type.includes('fee') || type.includes('commission') || type.includes('charge')) return 'fee';
  if (type.includes('interest')) return 'interest';
  if (direction === 'in') return 'deposit';
  if (direction === 'out') return 'withdrawal';
  return 'other';
}

/**
 * Paysera read-only connector. Uses a self-created personal access token
 * (Settings > Profile settings > Security settings > Personal access tokens)
 * with only the read scopes accounts:read and statements:read. A token cannot
 * list accounts, so the account number is part of the credentials.
 */
export class PayseraConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Paysera',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://developers.paysera.com/guides/personal-access-token',
    icon: 'assets/icons/PAYSERA.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Paysera uses a personal access token.', {
        brokerId: BROKER_ID,
      });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await payseraGet(request.http, credentials, accountPath(credentials, '/full-balance'));
    return { status: 'connected', credentials, accountCount: 1 };
  }

  async listAccounts(context: ConnectorContext): Promise<Account[]> {
    const credentials = normalizeCredentials(context.credentials);
    // No list-accounts endpoint exists for personal access tokens, and the
    // balance endpoint is rate limited per account, so this makes no request.
    // The account currency defaults to EUR unless a currency credential is set;
    // getBalances reports the real per-currency balances.
    return [
      {
        id: credentials.accountNumber,
        brokerId: BROKER_ID,
        name: `Paysera ${credentials.accountNumber}`,
        type: 'cash',
        currency: credentials.currency ?? 'EUR',
        isDemo: false,
        status: 'active',
      },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await payseraGet<{ balance?: unknown }>(
      context.http,
      credentials,
      accountPath(credentials, '/full-balance'),
    );
    const now = context.clock().toISOString();
    const balances: Balance[] = [];
    for (const raw of asArray(response?.balance) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency =
        optionalString(raw.currency)?.toUpperCase() ??
        moneyCurrency(raw.at_disposal) ??
        moneyCurrency(raw.reserved) ??
        credentials.currency ??
        'EUR';
      const atDisposal = moneyAmount(raw.at_disposal) ?? '0';
      const reserved = moneyAmount(raw.reserved) ?? '0';
      const cash = addDecimals(atDisposal, reserved);
      balances.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: atDisposal,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Derived as at_disposal + reserved from the full-balance response.',
          buyingPower: 'Reported at_disposal (what can be spent now); reserved is held for pending operations.',
          marketValue: 'Paysera is a payment account and does not hold securities, so market value is not reported.',
          totalValue: 'Derived as at_disposal + reserved.',
        }),
      });
    }
    return balances;
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    // Paysera payment accounts hold cash balances per currency, not securities positions.
    return [];
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    // Each statements page counts toward a per-account limit of one request a
    // minute once that limit starts, so only page further when asked to.
    const maxPages = query?.maxPages === undefined ? 1 : normalizeMaxPages(query.maxPages, 1);
    const range = parseQueryRange(query);
    const nowMs = context.clock().getTime();
    const toMs = range.toMs ?? nowMs;
    const fromMs = range.fromMs ?? toMs - 90 * DAY_MS;
    if (fromMs > toMs) {
      throw new OpenBrokerError('INVALID_INPUT', 'Transaction from date is after the to date.', {
        brokerId: BROKER_ID,
      });
    }
    range.fromMs = fromMs;
    range.toMs = toMs;

    const output: Transaction[] = [];
    let after: string | undefined;
    for (let page = 0; page < maxPages; page += 1) {
      const response = await payseraGet<{ statements?: unknown; _metadata?: unknown }>(
        context.http,
        credentials,
        accountPath(credentials, '/statements'),
        {
          from: Math.floor(fromMs / 1000),
          to: Math.floor(toMs / 1000),
          limit: Math.min(limit, 2000),
          after,
        },
      );
      const rows = asArray(response?.statements) as Array<Record<string, unknown>>;
      for (const raw of rows) {
        if (raw === null || typeof raw !== 'object') continue;
        const id =
          typeof raw.id === 'number' || typeof raw.id === 'string' ? String(raw.id) : null;
        const tradeDate = isoFromUnix(raw.date, 's');
        if (id === null || id.length === 0 || tradeDate === null) continue;
        const direction = optionalString(raw.direction)?.toLowerCase() ?? null;
        const rawAmount = optionalDecimalValue(raw.amount) ?? moneyAmount(raw.amount_money);
        const amount =
          rawAmount === null
            ? null
            : direction === 'in'
              ? absDecimal(rawAmount)
              : direction === 'out'
                ? subtractDecimals('0', absDecimal(rawAmount))
                : rawAmount;
        const otherParty =
          raw.other_party !== null && typeof raw.other_party === 'object'
            ? optionalString((raw.other_party as Record<string, unknown>).name)
            : null;
        const details = optionalString(raw.details);
        const rawType = optionalString(raw.type);
        output.push({
          id: `paysera-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: mapTransactionType(rawType, direction),
          status: 'settled',
          symbol: null,
          name: otherParty ?? details ?? rawType,
          currency:
            optionalString(raw.currency)?.toUpperCase() ??
            moneyCurrency(raw.amount_money) ??
            credentials.currency ??
            'EUR',
          quantity: null,
          price: null,
          costBasis: null,
          amount,
          fee: null,
          tradeDate,
          settlementDate: null,
          description: details ?? otherParty ?? (rawType === null ? null : `Paysera ${rawType}`),
          fieldNotes: notes({
            type: 'Mapped from statement direction (in is deposit, out is withdrawal); fee/commission/charge and interest statement types map to fee and interest.',
            status: 'Statement entries are booked entries and are reported as settled.',
            symbol: 'Paysera statement entries are cash movements and have no security symbol.',
            quantity: 'Paysera statement entries report a cash amount, not a unit quantity.',
            price: 'Paysera statement entries do not report a price per unit.',
            costBasis: 'Paysera statement entries do not report cost basis.',
            amount: 'Reported statement amount, signed by direction (in positive, out negative).',
            fee: 'Paysera statement entries do not report a separate fee field; any fee is its own statement entry.',
            settlementDate: 'Paysera statement entries do not report a separate settlement date.',
          }),
        });
      }
      const metadata =
        response?._metadata !== null && typeof response?._metadata === 'object'
          ? (response._metadata as Record<string, unknown>)
          : {};
      const cursors =
        metadata.cursors !== null && typeof metadata.cursors === 'object'
          ? (metadata.cursors as Record<string, unknown>)
          : {};
      const nextAfter = optionalString(cursors.after);
      if (metadata.has_next !== true || nextAfter === null || rows.length === 0) break;
      if (output.length >= limit) break;
      after = nextAfter;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Personal access tokens are suspended or revoked by the user in Paysera online banking.
  }
}
