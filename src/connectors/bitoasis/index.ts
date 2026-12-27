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
  notes,
  normalizeLimit,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireIsoTimestamp,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BITOASIS';
const BASE_URL = 'https://api.bitoasis.net/v1';
const CASH = new Set(['AED', 'USD', 'USDT', 'USDC', 'EUR', 'GBP']);

type BitoasisCredentials = { token: string; currency: string | null };

function normalizeCredentials(input: Credentials): BitoasisCredentials {
  const token = typeof input.token === 'string' ? input.token.trim() : typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (token.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'BitOasis credentials require a token.', { brokerId: BROKER_ID });
  }
  return { token, currency: optionalString(input.currency)?.toUpperCase() ?? null };
}

async function bitoasisGet<T>(http: ConnectorContext['http'], credentials: BitoasisCredentials, path: string): Promise<T> {
  return requestJson<T>(
    http,
    { url: `${BASE_URL}${path}`, headers: { Authorization: `Bearer ${credentials.token}` } },
    BROKER_ID,
    [credentials.token],
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function mapStatus(value: string | null): TransactionStatus {
  const text = (value ?? '').toUpperCase();
  if (text === 'DONE' || text === 'COMPLETED' || text === 'SUCCESS') return 'settled';
  if (text === 'PENDING' || text === 'PROCESSING' || text === 'NEW') return 'pending';
  if (text === 'CANCELED' || text === 'CANCELLED' || text === 'FAILED' || text === 'REJECTED') return 'cancelled';
  return 'unknown';
}

function mapType(value: string | null): TransactionType {
  const text = (value ?? '').toLowerCase();
  if (text.includes('deposit')) return 'deposit';
  if (text.includes('withdraw')) return 'withdrawal';
  if (text.includes('fee')) return 'fee';
  if (text.includes('transfer')) return 'transfer';
  return 'other';
}

function amountValue(raw: unknown): { value: string; currency: string | null } {
  const record = asRecord(raw);
  return {
    value: optionalDecimalValue(record.value) ?? '0',
    currency: optionalString(record.currency)?.toUpperCase() ?? null,
  };
}

/** BitOasis API connector, read only. Self-serve API token with selectable permissions. */
export class BitoasisConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'BitOasis',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.bitoasis.net/doc',
    icon: 'assets/icons/BITOASIS.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'BitOasis uses an API bearer token.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await bitoasisGet(request.http, credentials, '/exchange/balances');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'bitoasis-main', brokerId: BROKER_ID, name: 'BitOasis account', type: 'crypto', currency: 'AED', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = await bitoasisGet<{ balances?: unknown }>(context.http, credentials, '/exchange/balances');
    const balances = asRecord(data?.balances);
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const [currencyRaw, raw] of Object.entries(balances)) {
      const currency = currencyRaw.toUpperCase();
      const amount = optionalDecimalValue(raw) ?? '0';
      if (amount === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: amount,
        buyingPower: amount,
        marketValue: null,
        totalValue: amount,
        updatedAt,
        fieldNotes: notes({
          cash: 'Reported balance amount.',
          buyingPower: 'Reported balance amount.',
          marketValue: 'BitOasis balances do not include a market value.',
          totalValue: 'Equal to the reported balance amount.',
        }),
      });
    }
    return output;
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const balances = await this.getBalances(context, accountId);
    const now = context.clock().toISOString();
    return balances
      .filter((balance) => !CASH.has(balance.currency))
      .map((balance) => ({
        id: `${accountId}:${balance.currency}`,
        accountId,
        brokerId: BROKER_ID,
        symbol: balance.currency,
        name: balance.currency,
        assetClass: 'crypto' as const,
        currency: 'AED',
        quantity: absDecimal(balance.cash),
        side: 'long' as const,
        price: null,
        averagePrice: null,
        costBasis: null,
        marketValue: null,
        unrealizedPnl: null,
        asOf: now,
        fieldNotes: notes({
          currency: 'BitOasis balances do not give a quote currency; AED is the default label.',
          price: 'BitOasis balances do not return a unit price.',
          averagePrice: 'BitOasis balances do not return an average cost.',
          costBasis: 'BitOasis balances do not return cost basis.',
          marketValue: 'BitOasis balances do not return a market value.',
          unrealizedPnl: 'BitOasis balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = Math.min(normalizeLimit(query?.limit, 100), 1000);
    const range = parseQueryRange(query);
    const output: Transaction[] = [];
    const addRows = (
      rows: unknown,
      kind: 'deposit' | 'withdrawal',
      source: string,
      fiat: boolean,
    ): void => {
      for (const entry of asArray(rows)) {
        const raw = asRecord(entry);
        const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
        if (id === null) continue;
        const rawDate = optionalString(raw.date_created);
        if (rawDate === null) continue;
        const tradeDate = requireIsoTimestamp(BROKER_ID, rawDate, 'transaction.date_created');
        const amount = amountValue(raw.amount);
        const fee = amountValue(raw.fee ?? raw.amount_fee);
        const currency = amount.currency ?? credentials.currency ?? 'AED';
        const quantity = absDecimal(amount.value);
        output.push({
          id: `bitoasis-${kind}-${fiat ? 'fiat' : 'coin'}-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: mapType(raw.type === undefined ? kind : `${String(raw.type)} ${kind}`),
          status: mapStatus(optionalString(raw.status)),
          symbol: currency,
          name: currency,
          currency,
          quantity,
          price: null,
          costBasis: null,
          amount: kind === 'withdrawal' ? subtractDecimals('0', quantity) : quantity,
          fee: fee.currency === null && fee.value === '0' ? null : fee.value,
          tradeDate,
          settlementDate: null,
          description: `BitOasis ${source} ${currency}`,
          fieldNotes: notes({
            type: 'Mapped from the BitOasis record type and list kind.',
            amount: 'Reported amount value; withdrawals are signed negative.',
            price: 'BitOasis transaction history does not report a price.',
            costBasis: 'BitOasis transaction history does not report cost basis.',
            settlementDate: 'BitOasis transaction history does not report a settlement date.',
          }),
        });
      }
    };
    const fiatParams = `?offset=0&limit=${limit}`;
    const fiatDeposits = await bitoasisGet<{ deposits?: unknown }>(context.http, credentials, `/exchange/fiat-deposits${fiatParams}`);
    addRows(fiatDeposits?.deposits, 'deposit', 'fiat deposit', true);
    const fiatWithdrawals = await bitoasisGet<{ withdrawals?: unknown }>(context.http, credentials, `/exchange/fiat-withdrawals${fiatParams}`);
    addRows(fiatWithdrawals?.withdrawals, 'withdrawal', 'fiat withdrawal', true);
    if (credentials.currency !== null) {
      const coin = encodeURIComponent(credentials.currency);
      const coinDeposits = await bitoasisGet<{ deposits?: unknown }>(context.http, credentials, `/exchange/coin-deposits/${coin}`);
      addRows(coinDeposits?.deposits, 'deposit', 'coin deposit', false);
      const coinWithdrawals = await bitoasisGet<{ withdrawals?: unknown }>(context.http, credentials, `/exchange/coin-withdrawals/${coin}`);
      addRows(coinWithdrawals?.withdrawals, 'withdrawal', 'coin withdrawal', false);
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // BitOasis API tokens are deleted by the user on the API Token Management page.
  }
}
