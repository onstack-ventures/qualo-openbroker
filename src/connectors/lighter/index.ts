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
  TransactionStatus,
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
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'LIGHTER';
const BASE_URL = 'https://mainnet.zklighter.elliot.ai';

type LighterCredentials = {
  accessToken: string;
  accountIndex: string;
  scope: 'single' | 'all';
  expiryUnix: number;
};

/**
 * Only read-only tokens are accepted: ro:{account_index}:{single|all}:{expiry_unix}:{random_hex}.
 * API-key-signed auth tokens ({expiry}:{account_index}:{api_key_index}:{random}) and API
 * private keys are rejected, so this connector can never sign a transaction.
 */
function normalizeCredentials(input: Credentials, now: Date): LighterCredentials {
  const accessToken = typeof input.accessToken === 'string' ? input.accessToken.trim() : '';
  const match = /^ro:(\d+):(single|all):(\d+):([0-9a-fA-F]+)$/.exec(accessToken);
  if (match === null) {
    throw new OpenBrokerError(
      'INVALID_INPUT',
      'Lighter credentials require a read-only token (accessToken starting with "ro:"); API keys and API-key-signed auth tokens are not accepted.',
      { brokerId: BROKER_ID },
    );
  }
  const expiryUnix = Number(match[3]);
  if (!Number.isSafeInteger(expiryUnix) || expiryUnix * 1000 <= now.getTime()) {
    throw new OpenBrokerError('INVALID_INPUT', 'Lighter read-only token is expired.', { brokerId: BROKER_ID });
  }
  return {
    accessToken,
    accountIndex: match[1] as string,
    scope: match[2] as 'single' | 'all',
    expiryUnix,
  };
}

async function lighterGet<T>(
  http: ConnectorContext['http'],
  credentials: LighterCredentials,
  path: string,
  query: Record<string, string | number | boolean | undefined> = {},
): Promise<T> {
  // Documented presentation is a bare Authorization header (no Bearer prefix).
  return requestJson<T>(
    http,
    { url: `${BASE_URL}${path}`, query, headers: { Authorization: credentials.accessToken } },
    BROKER_ID,
    [credentials.accessToken],
  );
}

type Row = Record<string, unknown>;

async function fetchAccount(
  http: ConnectorContext['http'],
  credentials: LighterCredentials,
  accountIndex: string,
): Promise<Row> {
  const raw = await lighterGet<Row>(http, credentials, '/api/v1/account', {
    by: 'index',
    value: accountIndex,
  });
  const accounts = asArray(raw.accounts) as Row[];
  const account = accounts.find(
    (row) => row !== null && typeof row === 'object' && String(row.account_index ?? row.index) === accountIndex,
  ) ?? accounts[0];
  if (account === undefined || account === null || typeof account !== 'object') {
    throw new OpenBrokerError('NOT_FOUND', 'Lighter account was not found for the read-only token.', {
      brokerId: BROKER_ID,
    });
  }
  return account;
}

function resolveAccountIndex(credentials: LighterCredentials, accountId: string): string {
  if (accountId === 'lighter-main') return credentials.accountIndex;
  const match = /^lighter-(\d+)$/.exec(accountId);
  if (match !== null && (credentials.scope === 'all' || match[1] === credentials.accountIndex)) {
    return match[1] as string;
  }
  throw new OpenBrokerError('INVALID_INPUT', 'Unknown Lighter account id for this read-only token.', {
    brokerId: BROKER_ID,
  });
}

function isoFromTimestamp(value: unknown): string | null {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(num) || num <= 0) return null;
  if (num >= 1e14) return isoFromUnix(num, 'us');
  if (num >= 1e11) return isoFromUnix(num, 'ms');
  return isoFromUnix(num, 's');
}

function assetSymbol(account: Row, assetId: unknown): string {
  for (const asset of asArray(account.assets) as Row[]) {
    if (asset !== null && typeof asset === 'object' && String(asset.asset_id) === String(assetId)) {
      const symbol = optionalString(asset.symbol);
      if (symbol !== null) return symbol.toUpperCase();
    }
  }
  // USDC is Lighter's collateral asset (asset index 3).
  return String(assetId) === '3' ? 'USDC' : `ASSET${String(assetId)}`;
}

/**
 * Lighter connector, read only. Accepts only ro: read-only tokens (created in the
 * Lighter app under read-only tokens); they cannot place trades or withdraw.
 */
export class LighterConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Lighter',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.lighter.xyz/developers/integration-guides/api-keys',
    icon: 'assets/icons/LIGHTER.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Lighter uses a read-only (ro:) token.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials, request.clock());
    await fetchAccount(request.http, credentials, credentials.accountIndex);
    return {
      status: 'connected',
      credentials: { accessToken: credentials.accessToken },
      accountCount: 1,
    };
  }

  async listAccounts(context: ConnectorContext): Promise<Account[]> {
    const credentials = normalizeCredentials(context.credentials, context.clock());
    if (credentials.scope === 'single') {
      return [
        {
          id: 'lighter-main',
          brokerId: BROKER_ID,
          name: 'Lighter account',
          type: 'crypto',
          currency: 'USDC',
          isDemo: false,
          status: 'active',
        },
      ];
    }
    const master = await fetchAccount(context.http, credentials, credentials.accountIndex);
    const l1Address = optionalString(master.l1_address);
    if (l1Address === null) {
      return [
        {
          id: `lighter-${credentials.accountIndex}`,
          brokerId: BROKER_ID,
          name: 'Lighter account',
          type: 'crypto',
          currency: 'USDC',
          isDemo: false,
          status: 'active',
        },
      ];
    }
    const raw = await lighterGet<Row>(context.http, credentials, '/api/v1/accountsByL1Address', {
      l1_address: l1Address,
    });
    const output: Account[] = [];
    for (const row of asArray(raw.sub_accounts) as Row[]) {
      if (row === null || typeof row !== 'object') continue;
      const index = row.index ?? row.account_index;
      if (index === undefined || index === null) continue;
      output.push({
        id: `lighter-${String(index)}`,
        brokerId: BROKER_ID,
        name: optionalString(row.name) ?? `Lighter account ${String(index)}`,
        type: 'crypto',
        currency: 'USDC',
        isDemo: false,
        status: 'active',
      });
    }
    return output.length > 0
      ? output
      : [
          {
            id: `lighter-${credentials.accountIndex}`,
            brokerId: BROKER_ID,
            name: 'Lighter account',
            type: 'crypto',
            currency: 'USDC',
            isDemo: false,
            status: 'active',
          },
        ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials, context.clock());
    const account = await fetchAccount(
      context.http,
      credentials,
      resolveAccountIndex(credentials, accountId),
    );
    const now = context.clock().toISOString();
    const collateral = optionalDecimalValue(account.collateral) ?? '0';
    const total = optionalDecimalValue(account.total_asset_value);
    const output: Balance[] = [
      {
        accountId,
        brokerId: BROKER_ID,
        currency: 'USDC',
        cash: collateral,
        buyingPower: optionalDecimalValue(account.available_balance),
        marketValue: total === null ? null : subtractDecimals(total, collateral),
        totalValue: total,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported collateral (USDC collateral balance before unrealised PnL).',
          buyingPower: 'Reported available_balance.',
          marketValue:
            total === null
              ? 'Lighter did not report total_asset_value.'
              : 'Derived as total_asset_value minus collateral.',
          totalValue: total === null ? 'Lighter did not report total_asset_value.' : 'Reported total_asset_value.',
        }),
      },
    ];
    for (const asset of asArray(account.assets) as Row[]) {
      if (asset === null || typeof asset !== 'object') continue;
      const symbol = optionalString(asset.symbol)?.toUpperCase();
      const balance = optionalDecimalValue(asset.balance);
      if (symbol === undefined || symbol === 'USDC' || balance === null || balance === '0') continue;
      const locked = optionalDecimalValue(asset.locked_balance) ?? '0';
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency: symbol,
        cash: balance,
        buyingPower: subtractDecimals(balance, locked),
        marketValue: null,
        totalValue: null,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported asset balance.',
          buyingPower: 'Derived as balance minus locked_balance.',
          marketValue: 'Lighter account assets do not report a per-asset market value.',
          totalValue: 'Lighter account assets do not report a per-asset total value.',
        }),
      });
    }
    return output;
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials, context.clock());
    const account = await fetchAccount(
      context.http,
      credentials,
      resolveAccountIndex(credentials, accountId),
    );
    const now = context.clock().toISOString();
    const output: Position[] = [];
    for (const row of asArray(account.positions) as Row[]) {
      if (row === null || typeof row !== 'object') continue;
      const symbol = optionalString(row.symbol);
      const position = optionalDecimalValue(row.position);
      if (symbol === null || position === null || position === '0') continue;
      const sign = typeof row.sign === 'number' ? row.sign : position.startsWith('-') ? -1 : 1;
      const quantity = absDecimal(position);
      const avgEntry = optionalDecimalValue(row.avg_entry_price);
      const value = optionalDecimalValue(row.position_value);
      output.push({
        id: `lighter-${accountId}-${symbol}`,
        accountId,
        brokerId: BROKER_ID,
        symbol,
        name: symbol,
        assetClass: 'crypto',
        currency: 'USDC',
        quantity,
        side: sign < 0 ? 'short' : 'long',
        price: null,
        averagePrice: avgEntry,
        costBasis: avgEntry === null ? null : multiplyDecimals(avgEntry, quantity),
        marketValue: value === null ? null : absDecimal(value),
        unrealizedPnl: optionalDecimalValue(row.unrealized_pnl),
        asOf: now,
        fieldNotes: notes({
          currency: 'Lighter perpetuals are collateralised and settled in USDC.',
          price: 'Lighter account positions do not report a mark price; position_value is reported instead.',
          averagePrice: 'Reported avg_entry_price.',
          costBasis: avgEntry === null ? 'Lighter did not report avg_entry_price.' : 'Derived as avg_entry_price × quantity.',
          marketValue: value === null ? 'Lighter did not report position_value.' : 'Reported position_value (absolute).',
          unrealizedPnl: 'Reported unrealized_pnl.',
        }),
      });
    }
    return output;
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials, context.clock());
    const accountIndex = resolveAccountIndex(credentials, accountId);
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const account = await fetchAccount(context.http, credentials, accountIndex);
    const output: Transaction[] = [];

    const tradesRaw = await lighterGet<Row>(context.http, credentials, '/api/v1/trades', {
      account_index: accountIndex,
      sort_by: 'timestamp',
      sort_dir: 'desc',
      limit: Math.min(limit, 100),
    });
    for (const row of asArray(tradesRaw.trades) as Row[]) {
      if (row === null || typeof row !== 'object') continue;
      const tradeDate = isoFromTimestamp(row.timestamp);
      const symbol = optionalString(row.market_symbol);
      if (tradeDate === null || symbol === null) continue;
      const isBuy = String(row.bid_account_id) === accountIndex;
      const isSell = String(row.ask_account_id) === accountIndex;
      if (!isBuy && !isSell) continue;
      const usdAmount = optionalDecimalValue(row.usd_amount);
      output.push({
        id: `lighter-trade-${optionalString(row.trade_id_str) ?? String(row.trade_id ?? `${symbol}-${tradeDate}`)}`,
        accountId,
        brokerId: BROKER_ID,
        type: isBuy ? 'buy' : 'sell',
        status: 'settled',
        symbol,
        name: symbol,
        currency: 'USDC',
        quantity: optionalDecimalValue(row.size) === null ? null : absDecimal(optionalDecimalValue(row.size) as string),
        price: optionalDecimalValue(row.price),
        costBasis: null,
        amount: usdAmount === null ? null : isBuy ? subtractDecimals('0', absDecimal(usdAmount)) : absDecimal(usdAmount),
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Lighter ${isBuy ? 'buy' : 'sell'} ${symbol}`,
        fieldNotes: notes({
          costBasis: 'Lighter trades do not report cost basis.',
          amount: 'Reported usd_amount, signed by side.',
          fee: 'Lighter trades report fee rates, not a cash fee amount.',
          settlementDate: 'Lighter trades do not report a settlement date.',
        }),
      });
    }

    const l1Address = optionalString(account.l1_address);
    if (l1Address !== null) {
      const depositsRaw = await lighterGet<Row>(context.http, credentials, '/api/v1/deposit/history', {
        account_index: accountIndex,
        l1_address: l1Address,
        filter: 'all',
      });
      for (const row of asArray(depositsRaw.deposits) as Row[]) {
        if (row === null || typeof row !== 'object') continue;
        const tradeDate = isoFromTimestamp(row.timestamp);
        const amount = optionalDecimalValue(row.amount);
        if (tradeDate === null || amount === null) continue;
        const rawStatus = (optionalString(row.status) ?? '').toLowerCase();
        const status: TransactionStatus =
          rawStatus === 'completed' || rawStatus === 'claimable'
            ? 'settled'
            : rawStatus === 'pending'
              ? 'pending'
              : rawStatus === 'failed'
                ? 'cancelled'
                : 'unknown';
        output.push({
          id: `lighter-deposit-${optionalString(row.id) ?? tradeDate}`,
          accountId,
          brokerId: BROKER_ID,
          type: 'deposit',
          status,
          symbol: null,
          name: null,
          currency: assetSymbol(account, row.asset_id),
          quantity: null,
          price: null,
          costBasis: null,
          amount: absDecimal(amount),
          fee: null,
          tradeDate,
          settlementDate: null,
          description: 'Lighter deposit',
          fieldNotes: notes({
            symbol: 'Deposits have no trading symbol.',
            quantity: 'Deposits report a cash amount, not a quantity.',
            price: 'Deposits have no price.',
            costBasis: 'Deposits do not report cost basis.',
            fee: 'Deposit history does not report a fee.',
            settlementDate: 'Deposit history does not report a settlement date.',
          }),
        });
      }
    }

    const withdrawsRaw = await lighterGet<Row>(context.http, credentials, '/api/v1/withdraw/history', {
      account_index: accountIndex,
      filter: 'all',
    });
    for (const row of asArray(withdrawsRaw.withdraws) as Row[]) {
      if (row === null || typeof row !== 'object') continue;
      const tradeDate = isoFromTimestamp(row.timestamp);
      const amount = optionalDecimalValue(row.amount);
      if (tradeDate === null || amount === null) continue;
      const rawStatus = (optionalString(row.status) ?? '').toLowerCase();
      const status: TransactionStatus =
        rawStatus === 'completed' || rawStatus === 'claimable'
          ? 'settled'
          : rawStatus === 'pending'
            ? 'pending'
            : rawStatus === 'failed' || rawStatus === 'refunded'
              ? 'cancelled'
              : 'unknown';
      output.push({
        id: `lighter-withdrawal-${optionalString(row.id) ?? tradeDate}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status,
        symbol: null,
        name: null,
        currency: assetSymbol(account, row.asset_id),
        quantity: null,
        price: null,
        costBasis: null,
        amount: subtractDecimals('0', absDecimal(amount)),
        fee: null,
        tradeDate,
        settlementDate: null,
        description: 'Lighter withdrawal',
        fieldNotes: notes({
          symbol: 'Withdrawals have no trading symbol.',
          quantity: 'Withdrawals report a cash amount, not a quantity.',
          price: 'Withdrawals have no price.',
          costBasis: 'Withdrawals do not report cost basis.',
          fee: 'Withdrawal history does not report a fee.',
          settlementDate: 'Withdrawal history does not report a settlement date.',
        }),
      });
    }

    const transfersRaw = await lighterGet<Row>(context.http, credentials, '/api/v1/transfer/history', {
      account_index: accountIndex,
    });
    for (const row of asArray(transfersRaw.transfers) as Row[]) {
      if (row === null || typeof row !== 'object') continue;
      const tradeDate = isoFromTimestamp(row.timestamp);
      const amount = optionalDecimalValue(row.amount);
      if (tradeDate === null || amount === null) continue;
      const rawType = optionalString(row.type) ?? '';
      const inflow = rawType.endsWith('Inflow');
      const outflow = rawType.endsWith('Outflow');
      output.push({
        id: `lighter-transfer-${optionalString(row.id) ?? tradeDate}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'transfer',
        status: 'settled',
        symbol: null,
        name: null,
        currency: assetSymbol(account, row.asset_id),
        quantity: null,
        price: null,
        costBasis: null,
        amount: outflow ? subtractDecimals('0', absDecimal(amount)) : absDecimal(amount),
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `Lighter transfer (${rawType})`,
        fieldNotes: notes({
          symbol: 'Transfers have no trading symbol.',
          quantity: 'Transfers report a cash amount, not a quantity.',
          price: 'Transfers have no price.',
          costBasis: 'Transfers do not report cost basis.',
          amount: inflow || outflow ? 'Reported amount, signed by inflow/outflow type.' : 'Reported amount.',
          fee: 'Reported fee.',
          settlementDate: 'Transfer history does not report a settlement date.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Read-only tokens are revoked by the user in the Lighter app.
  }
}
