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
  TransactionType,
  TransactionQuery,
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
  requireIsoTimestamp,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BIGONE';
const BASE_URL = 'https://api.big.one/api/v3';
const CASH = new Set(['USDT', 'USDC', 'USD', 'EUR', 'BUSD', 'DAI']);

type BigoneCredentials = { apiKey: string; apiSecret: string; symbol: string | null };
type Envelope<T> = { code?: unknown; message?: unknown; data?: T };

function normalizeCredentials(input: Credentials): BigoneCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'BigONE credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret, symbol: optionalString(input.symbol)?.toUpperCase() ?? null };
}

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function bigoneToken(credentials: BigoneCredentials, now: Date): string {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const nonce = (BigInt(now.getTime()) * 1000000n).toString();
  const payload = base64Url(JSON.stringify({ type: 'OpenAPIV2', sub: credentials.apiKey, nonce }));
  const signature = base64Url(createHmac('sha256', credentials.apiSecret).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${signature}`;
}

async function bigoneGet<T>(
  http: ConnectorContext['http'],
  credentials: BigoneCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const token = bigoneToken(credentials, now);
  const search = new URLSearchParams(query).toString();
  const response = await requestJson<Envelope<T>>(
    http,
    {
      url: `${BASE_URL}${path}${search.length > 0 ? `?${search}` : ''}`,
      headers: { Authorization: `Bearer ${token}` },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, token],
  );
  const code = optionalDecimalValue(response.code);
  if (code !== null && Number(code) !== 0) {
    throw new OpenBrokerError('BROKER_ERROR', optionalString(response.message) ?? 'BigONE rejected the request.', {
      brokerId: BROKER_ID,
      details: { bigoneCode: String(code) },
    });
  }
  return (Array.isArray(response) ? response : response.data) as T;
}

function bigoneStatus(state: string | null): Transaction['status'] {
  const normalized = (state ?? '').toUpperCase();
  if (normalized === 'COMPLETED') return 'settled';
  if (normalized === 'CANCELLED') return 'cancelled';
  if (normalized === 'PENDING' || normalized === 'WITHHOLD') return 'pending';
  return 'pending';
}

/** BigONE spot API connector, read only. API keys have selectable read scopes. */
export class BigoneConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'BigONE',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://open.big.one/docs',
    icon: 'assets/icons/BIGONE.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'BigONE uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await bigoneGet(request.http, credentials, '/viewer/accounts', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'bigone-main', brokerId: BROKER_ID, name: 'BigONE spot account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = await bigoneGet<unknown>(context.http, credentials, '/viewer/accounts', {}, context.clock());
    const updatedAt = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const currency = requireString(BROKER_ID, raw.asset_symbol, 'account.asset_symbol').toUpperCase();
      const balance = optionalDecimalValue(raw.balance) ?? '0';
      const locked = optionalDecimalValue(raw.locked_balance) ?? '0';
      const cash = addDecimals(balance, locked);
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: balance,
        marketValue: null,
        totalValue: cash,
        updatedAt,
        fieldNotes: notes({
          cash: 'Derived as balance plus locked_balance.',
          buyingPower: 'Reported balance (available to trade).',
          marketValue: 'BigONE spot balances do not include a market value.',
          totalValue: 'Equal to balance plus locked_balance.',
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
        currency: 'USDT',
        quantity: absDecimal(balance.cash),
        side: 'long' as const,
        price: null,
        averagePrice: null,
        costBasis: null,
        marketValue: null,
        unrealizedPnl: null,
        asOf: now,
        fieldNotes: notes({
          currency: 'BigONE spot balances do not give a quote currency; USDT is the default label.',
          price: 'BigONE spot balances do not return a unit price.',
          averagePrice: 'BigONE spot balances do not return an average cost.',
          costBasis: 'BigONE spot balances do not return cost basis.',
          marketValue: 'BigONE spot balances do not return a market value.',
          unrealizedPnl: 'BigONE spot balances do not return unrealized profit and loss.',
        }),
      }));
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = Math.min(normalizeLimit(query?.limit, 100), 200);
    const range = parseQueryRange(query);
    const pageParams: Record<string, string> = { limit: String(limit) };
    const [deposits, withdrawals] = await Promise.all([
      bigoneGet<unknown>(context.http, credentials, '/viewer/deposits', pageParams, context.clock()),
      bigoneGet<unknown>(context.http, credentials, '/viewer/withdrawals', pageParams, context.clock()),
    ]);
    const output: Transaction[] = [];
    const addTransfers = (rows: unknown, kind: 'deposit' | 'withdrawal'): void => {
      for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
        if (raw === null || typeof raw !== 'object') continue;
        const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
        const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.inserted_at, 'transfer.inserted_at');
        if (id === null || tradeDate === null) continue;
        const amount = absDecimal(optionalDecimalValue(raw.amount) ?? '0');
        const currency = requireString(BROKER_ID, raw.asset_symbol, 'transfer.asset_symbol').toUpperCase();
        const state = optionalString(raw.state);
        const txid = optionalString(raw.txid);
        const type: TransactionType = kind === 'deposit' ? 'deposit' : 'withdrawal';
        output.push({
          id: `bigone-${kind}-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type,
          status: bigoneStatus(state),
          symbol: currency,
          name: currency,
          currency,
          quantity: amount,
          price: null,
          costBasis: null,
          amount: kind === 'deposit' ? amount : subtractDecimals('0', amount),
          fee: null,
          tradeDate,
          settlementDate: null,
          description: txid === null ? `BigONE ${kind} ${amount} ${currency}` : `BigONE ${kind} ${amount} ${currency} (${txid})`,
          fieldNotes: notes({
            status: 'Mapped from state; COMPLETED is settled, CANCELLED is cancelled, PENDING and WITHHOLD are pending.',
            amount: kind === 'deposit' ? 'Reported deposit amount, positive.' : 'Reported withdrawal amount, signed negative.',
            fee: 'BigONE transfer records do not report a fee.',
            price: 'BigONE transfer records do not report a price.',
          }),
        });
      }
    };
    addTransfers(deposits, 'deposit');
    addTransfers(withdrawals, 'withdrawal');
    if (credentials.symbol !== null) {
      const trades = await bigoneGet<unknown>(
        context.http,
        credentials,
        '/viewer/trades',
        { asset_pair_name: credentials.symbol, limit: String(limit) },
        context.clock(),
      );
      for (const raw of asArray(trades) as Array<Record<string, unknown>>) {
        if (raw === null || typeof raw !== 'object') continue;
        const id = optionalString(raw.id === undefined ? undefined : String(raw.id));
        const tradeDate = optionalIsoTimestamp(BROKER_ID, raw.inserted_at, 'trade.inserted_at');
        if (id === null || tradeDate === null) continue;
        const side = (optionalString(raw.side) ?? '').toUpperCase();
        const takerSide = (optionalString(raw.taker_side) ?? '').toUpperCase();
        const effectiveSide = side === 'BID' || side === 'ASK' ? side : takerSide;
        const isBuy = effectiveSide === 'BID';
        const quantity = absDecimal(optionalDecimalValue(raw.amount) ?? '0');
        const price = optionalDecimalValue(raw.price);
        const total = price === null ? null : multiplyDecimals(price, quantity);
        const symbol = optionalString(raw.asset_pair_name)?.toUpperCase() ?? credentials.symbol;
        const wasTaker = effectiveSide === takerSide;
        const feeValue = wasTaker ? optionalDecimalValue(raw.taker_fee) : optionalDecimalValue(raw.maker_fee);
        const fee = feeValue ?? optionalDecimalValue(raw.taker_fee) ?? optionalDecimalValue(raw.maker_fee);
        output.push({
          id: `bigone-trade-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: isBuy ? 'buy' : 'sell',
          status: 'settled',
          symbol,
          name: symbol,
          currency: symbol.split('-')[1] ?? 'USDT',
          quantity,
          price,
          costBasis: null,
          amount: total === null ? null : isBuy ? subtractDecimals('0', absDecimal(total)) : absDecimal(total),
          fee: fee === null ? null : absDecimal(fee),
          tradeDate,
          settlementDate: null,
          description: `BigONE ${isBuy ? 'buy' : 'sell'} ${quantity} ${symbol}`,
          fieldNotes: notes({
            type: 'Mapped from side (BID is buy, ASK is sell), or taker_side when side is SELF_TRADING.',
            amount: 'Derived as price × amount, signed negative for buys and positive for sells.',
            fee: 'Uses taker_fee when the user was the taker, otherwise maker_fee; reported as an absolute value.',
            costBasis: 'BigONE trade history does not report cost basis.',
            settlementDate: 'BigONE trade history does not report a settlement date.',
            currency: 'Quote asset from the asset pair name (BTC-USDT gives USDT).',
          }),
        });
      }
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // BigONE API keys are deleted by the user in API Settings.
  }
}
