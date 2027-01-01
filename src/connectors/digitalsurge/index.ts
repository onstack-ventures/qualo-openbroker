import { addDecimals, multiplyDecimals } from '../../core/decimal.js';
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
  TransactionStatus,
  TransactionType,
} from '../../core/types.js';
import {
  asArray,
  inRange,
  normalizeLimit,
  normalizeMaxPages,
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'DIGITALSURGE';
const BASE_URL = 'https://app.digitalsurge.com.au';

type DigitalSurgeCredentials = { apiKey: string };

function normalizeCredentials(input: Credentials): DigitalSurgeCredentials {
  const apiKey = (typeof input.apiKey === 'string' ? input.apiKey : typeof input.accessToken === 'string' ? input.accessToken : '').trim();
  if (apiKey.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Digital Surge requires a read-only API key.', { brokerId: BROKER_ID });
  }
  return { apiKey };
}

async function digitalSurgeGet<T>(http: HttpClient, credentials: DigitalSurgeCredentials, path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}`,
      headers: { Authorization: `Bearer ${credentials.apiKey}`, accept: 'application/json' },
      query,
    },
    BROKER_ID,
    [credentials.apiKey],
  );
}

function mapType(value: unknown): TransactionType {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'buy') return 'buy';
  if (text === 'sell') return 'sell';
  if (text === 'deposit') return 'deposit';
  if (text === 'withdrawal') return 'withdrawal';
  if (text === 'commission' || text === 'fee') return 'fee';
  if (text === 'airdrop') return 'dividend';
  if (text === 'swap' || text === 'stake' || text === 'unstake') return 'transfer';
  return 'other';
}

function mapStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'completed' || text === 'complete' || text === 'settled' || text === 'success') return 'settled';
  if (text === 'pending' || text === 'processing' || text === 'awaiting') return 'pending';
  if (text === 'failed' || text === 'cancelled' || text === 'canceled' || text === 'rejected') return 'cancelled';
  return 'unknown';
}

/** Digital Surge connector, read only. API keys are created in the app under Account Settings > API Keys with the read-only option. */
export class DigitalSurgeConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Digital Surge',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://digitalsurge.com.au/docs/guides/authentication',
    icon: 'assets/icons/DIGITALSURGE.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'Digital Surge uses a Bearer API key.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    await digitalSurgeGet(request.http, credentials, '/api/private/balances/');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'digitalsurge-main', brokerId: BROKER_ID, name: 'Digital Surge account', type: 'crypto', currency: 'AUD', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await digitalSurgeGet<unknown>(context.http, credentials, '/api/private/balances/');
    const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
    const merged = new Map<string, { total: string; available: string }>();
    for (const raw of asArray(root.results)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const totals = row.total !== null && typeof row.total === 'object' ? (row.total as Record<string, unknown>) : {};
      const available = row.available !== null && typeof row.available === 'object' ? (row.available as Record<string, unknown>) : {};
      for (const [asset, value] of Object.entries(totals)) {
        const currency = asset.toUpperCase();
        const total = optionalDecimalValue(value) ?? '0';
        const free = optionalDecimalValue(available[asset]) ?? '0';
        const current = merged.get(currency) ?? { total: '0', available: '0' };
        merged.set(currency, { total: addDecimals(current.total, total), available: addDecimals(current.available, free) });
      }
    }
    const now = context.clock().toISOString();
    return Array.from(merged.entries()).filter(([, values]) => values.total !== '0' || values.available !== '0').map(([currency, values]) => ({
      accountId,
      brokerId: BROKER_ID,
      currency,
      cash: values.total,
      buyingPower: values.available,
      marketValue: null,
      totalValue: values.total,
      updatedAt: now,
      fieldNotes: notes({
        cash: 'Reported total balance, summed across the paginated balance results.',
        buyingPower: 'Reported available balance.',
        marketValue: 'Digital Surge balances do not include a separate market value.',
        totalValue: 'Equal to the reported total balance.',
      }),
    }));
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const maxPages = normalizeMaxPages(query?.maxPages, 5);
    const output: Transaction[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const response = await digitalSurgeGet<unknown>(context.http, credentials, '/api/private/wallet/all-transactions/', { page, page_size: 100 });
      const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
      const rows = asArray(root.results);
      for (const raw of rows) {
        if (raw === null || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const id = String(row.summary_id ?? row.id ?? '').trim();
        const tradeDate = optionalString(row.created);
        if (id.length === 0 || tradeDate === null) continue;
        const type = mapType(row.transaction_type);
        const srcAsset = optionalString(row.src_asset)?.toUpperCase() ?? null;
        const dstAsset = optionalString(row.dst_asset)?.toUpperCase() ?? null;
        const srcAmount = optionalDecimalValue(row.src_amount);
        const dstAmount = optionalDecimalValue(row.dst_amount);
        const cost = optionalDecimalValue(row.quote_cost) ?? optionalDecimalValue(row.cost);
        const currency = type === 'buy' || type === 'withdrawal' ? srcAsset ?? dstAsset ?? 'AUD' : dstAsset ?? srcAsset ?? 'AUD';
        const quantity = type === 'buy' ? dstAmount : type === 'sell' ? srcAmount : null;
        const price = optionalDecimalValue(row.exchange_rate);
        const amount = cost === null ? null : type === 'buy' || type === 'withdrawal' || type === 'fee' ? `-${cost.replace(/^-/, '')}` : cost;
        output.push({
          id: `digitalsurge-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type,
          status: mapStatus(row.status),
          symbol: srcAsset !== null && dstAsset !== null ? `${srcAsset}/${dstAsset}` : dstAsset ?? srcAsset,
          name: optionalString(row.transaction_subtype),
          currency,
          quantity,
          price,
          costBasis: null,
          amount,
          fee: optionalDecimalValue(row.fee),
          tradeDate,
          settlementDate: null,
          description: optionalString(row.transaction_subtype) ?? optionalString(row.transaction_type),
          fieldNotes: notes({
            symbol: 'Built from src_asset and dst_asset when both are present.',
            quantity: 'Uses dst_amount for buys and src_amount for sells; other types report null.',
            price: 'Reported exchange_rate.',
            costBasis: 'Digital Surge transactions do not report cost basis.',
            amount: 'Uses quote_cost or cost, negative for buys, withdrawals and fees.',
            fee: 'Reported fee in fee_currency.',
            settlementDate: 'Digital Surge transactions report one created time; use tradeDate.',
          }),
        });
      }
      const count = Number(root.count ?? 0);
      if (rows.length < 100 || (Number.isFinite(count) && page * 100 >= count)) break;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Digital Surge API keys are deleted in Account Settings > API Keys.
  }
}
