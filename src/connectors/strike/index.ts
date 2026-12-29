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

const BROKER_ID = 'STRIKE';
const BASE_URL = 'https://api.strike.me';

type StrikeCredentials = { apiKey: string };

function normalizeCredentials(input: Credentials): StrikeCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (apiKey.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Strike credentials require apiKey.', { brokerId: BROKER_ID });
  }
  return { apiKey };
}

async function strikeGet<T>(
  http: ConnectorContext['http'],
  credentials: StrikeCredentials,
  path: string,
  query: Record<string, string> = {},
): Promise<T> {
  const entries = Object.entries(query);
  const queryString = entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${queryString.length > 0 ? `?${queryString}` : ''}`,
      headers: { Authorization: `Bearer ${credentials.apiKey}` },
    },
    BROKER_ID,
    [credentials.apiKey],
  );
}

function rowsOf(value: unknown, key: string): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    return asArray((value as Record<string, unknown>)[key]);
  }
  return [];
}

function mapPayoutStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toUpperCase();
  if (text === 'COMPLETED') return 'settled';
  if (text === 'NEW' || text === 'INITIATED') return 'pending';
  if (text === 'FAILED' || text === 'REVERSED') return 'cancelled';
  return 'unknown';
}

/** Strike API connector, read only. Self-serve Strike Dashboard keys can select the read scopes partner.balances.read, partner.payout.read and partner.invoice.read. */
export class StrikeConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Strike',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.strike.me/',
    icon: 'assets/icons/STRIKE.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Strike uses an API key created in the Strike Dashboard.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await strikeGet(request.http, credentials, '/v1/balances');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'strike-main', brokerId: BROKER_ID, name: 'Strike account', type: 'crypto', currency: 'USD', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = rowsOf(await strikeGet<unknown>(context.http, credentials, '/v1/balances'), 'balances');
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.currency, 'balance.currency').toUpperCase();
      const available = optionalDecimalValue(raw.available) ?? '0';
      const reportedTotal = optionalDecimalValue(raw.total);
      let cash = reportedTotal ?? addDecimals(available, optionalDecimalValue(raw.outgoing) ?? '0');
      let stacksTotal = '0';
      for (const stack of asArray(raw.stacks) as Array<Record<string, unknown>>) {
        if (stack === null || typeof stack !== 'object') continue;
        stacksTotal = addDecimals(stacksTotal, optionalDecimalValue(stack.amount) ?? '0');
      }
      if (stacksTotal !== '0') cash = addDecimals(cash, stacksTotal);
      if (cash === '0' && available === '0') continue;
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
          cash: stacksTotal !== '0' ? 'Reported total plus the BTC amount held in Stacks.' : 'Reported total balance (available plus outgoing).',
          buyingPower: 'Reported available balance (funds available to spend or send).',
          marketValue: 'Strike balances do not include a market value.',
          totalValue: stacksTotal !== '0' ? 'Equal to total plus the BTC amount held in Stacks.' : 'Equal to the reported total balance.',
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
    const top = String(Math.min(limit, 100));
    const range = parseQueryRange(query);
    const output: Transaction[] = [];

    const payouts = rowsOf(
      await strikeGet<unknown>(context.http, credentials, '/v1/payouts', { $top: top }),
      'items',
    );
    for (const raw of payouts as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.id);
      const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.created, 'payout.created');
      if (id === null || tradeDate === null) continue;
      const amountObj = raw.amount !== null && typeof raw.amount === 'object' ? (raw.amount as Record<string, unknown>) : {};
      const feeObj = raw.fee !== null && typeof raw.fee === 'object' ? (raw.fee as Record<string, unknown>) : null;
      const amount = optionalDecimalValue(amountObj.amount);
      const currency = optionalString(amountObj.currency)?.toUpperCase() ?? 'USD';
      const state = optionalString(raw.state);
      const reference = optionalString(raw.reference);
      output.push({
        id: `strike-payout-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapPayoutStatus(state),
        symbol: null,
        name: 'Payout',
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: amount === null ? null : subtractDecimals('0', amount),
        fee: feeObj === null ? null : optionalDecimalValue(feeObj.amount),
        tradeDate,
        settlementDate: optionalIsoTimestamp(BROKER_ID, raw.completed, 'payout.completed'),
        description: reference === null ? 'Strike payout' : `Strike payout: ${reference}`,
        fieldNotes: notes({
          type: 'Strike bank payouts are outgoing cash movements.',
          symbol: 'Strike payouts have no trading symbol.',
          amount: 'Payout amounts are negative.',
          fee: feeObj === null ? 'No payout fee reported.' : 'Reported payout fee.',
          settlementDate: 'Payout completion time; absent while the payout is not complete.',
        }),
      });
    }

    const invoices = rowsOf(
      await strikeGet<unknown>(context.http, credentials, '/v1/invoices', {
        $top: top,
        $orderby: 'created desc',
        includeTransactions: 'true',
      }),
      'items',
    );
    for (const raw of invoices as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.invoiceId);
      const state = (optionalString(raw.state) ?? '').toUpperCase();
      if (id === null || (state !== 'PAID' && state !== 'PENDING')) continue;
      const amountObj = raw.amount !== null && typeof raw.amount === 'object' ? (raw.amount as Record<string, unknown>) : {};
      const firstTx = (asArray(raw.transactions)[0] ?? null) as Record<string, unknown> | null;
      const completedDate = firstTx === null ? null : optionalIsoTimestamp(BROKER_ID, firstTx.completed, 'invoice.transactions.completed');
      const txCreated = firstTx === null ? null : optionalIsoTimestamp(BROKER_ID, firstTx.created, 'invoice.transactions.created');
      const invoiceCreated = optionalIsoTimestamp(BROKER_ID, raw.created, 'invoice.created');
      const tradeDate = completedDate ?? txCreated ?? invoiceCreated;
      if (tradeDate === null) continue;
      const amount = optionalDecimalValue(amountObj.amount);
      const currency = optionalString(amountObj.currency)?.toUpperCase() ?? 'USD';
      const description = optionalString(raw.description);
      output.push({
        id: `strike-invoice-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: state === 'PAID' ? 'settled' : 'pending',
        symbol: null,
        name: 'Invoice',
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate,
        settlementDate: completedDate,
        description: description === null ? 'Strike invoice payment' : `Strike invoice: ${description}`,
        fieldNotes: notes({
          type: 'Only paid or pending invoices are listed; unpaid and cancelled invoices are not cash movements.',
          symbol: 'Strike invoices have no trading symbol.',
          amount: 'Invoice amounts are positive incoming payments.',
          fee: 'Strike invoices report no fee here.',
          settlementDate: 'Completion time of the first invoice transaction when reported.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Strike API keys are revoked by the user in the Strike Dashboard.
  }
}
