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
  isoFromUnix,
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BRASILBITCOIN';
const BASE_URL = 'https://brasilbitcoin.com.br/api/v2';

type BrasilBitcoinCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): BrasilBitcoinCredentials {
  const apiKey = (typeof input.apiKey === 'string' ? input.apiKey : '').trim();
  const apiSecret = (typeof input.apiSecret === 'string' ? input.apiSecret : '').trim();
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Brasil Bitcoin credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

async function brasilGet<T>(
  http: HttpClient,
  credentials: BrasilBitcoinCredentials,
  path: string,
  query: Record<string, string | number | undefined>,
  now: Date,
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.append(key, String(value));
  }
  search.append('timestamp', String(Math.floor(now.getTime() / 1000)));
  const queryString = search.toString();
  const signature = createHmac('sha256', credentials.apiSecret).update(queryString).digest('hex');
  const response = await requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${queryString}`,
      headers: { 'X-API-KEY': credentials.apiKey, SIGNATURE: signature, accept: 'application/json' },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
  if (response !== null && typeof response === 'object') {
    const root = response as Record<string, unknown>;
    if (root.success === false) {
      throw new OpenBrokerError('BROKER_ERROR', optionalString(root.message) ?? 'Brasil Bitcoin rejected the request.', { brokerId: BROKER_ID });
    }
  }
  return response;
}

function dataRows(value: unknown): unknown[] {
  if (value !== null && typeof value === 'object') {
    const root = value as Record<string, unknown>;
    if (root.data !== undefined) return asArray(root.data);
  }
  return asArray(value);
}

function mapType(value: unknown): TransactionType {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text.includes('buy') || text.includes('compra')) return 'buy';
  if (text.includes('sell') || text.includes('venda')) return 'sell';
  if (text.includes('deposit') || text.includes('deposito') || text.includes('depósito')) return 'deposit';
  if (text.includes('withdraw') || text.includes('saque')) return 'withdrawal';
  if (text.includes('fee') || text.includes('taxa')) return 'fee';
  if (text.includes('transfer')) return 'transfer';
  return 'other';
}

function mapStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (['credited', 'sent', 'completed', 'concluded', 'settled', 'filled', 'executed', 'success'].some((word) => text.includes(word))) return 'settled';
  if (['pending', 'processing', 'open', 'waiting'].some((word) => text.includes(word))) return 'pending';
  if (['cancelled', 'canceled', 'failed', 'rejected'].some((word) => text.includes(word))) return 'cancelled';
  return 'unknown';
}

/** Brasil Bitcoin REST v2 connector, read only. API keys are created self-serve in the dashboard under Seguranca & API; read endpoints need no trade or withdraw permission. */
export class BrasilBitcoinConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Brasil Bitcoin',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://brasilbitcoin.com.br/api/docs/',
    icon: 'assets/icons/BRASILBITCOIN.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'Brasil Bitcoin uses an API key and secret.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    await brasilGet(request.http, credentials, '/getUserBalances', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'brasilbitcoin-main', brokerId: BROKER_ID, name: 'Brasil Bitcoin account', type: 'crypto', currency: 'BRL', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = dataRows(await brasilGet<unknown>(context.http, credentials, '/getUserBalances', {}, context.clock()));
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of rows) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const currency = requireString(BROKER_ID, row.coin ?? row.currency ?? row.asset, 'balance.coin').toUpperCase();
      const available = optionalDecimalValue(row.available ?? row.free);
      const locked = optionalDecimalValue(row.locked ?? row.blocked) ?? '0';
      const reported = optionalDecimalValue(row.balance ?? row.total ?? row.amount);
      const cash = reported ?? addDecimals(available ?? '0', locked);
      const buyingPower = available ?? (reported === null ? null : reported);
      if (cash === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: reported !== null ? 'Reported total balance.' : 'Derived as available plus locked balance.',
          buyingPower: available !== null ? 'Reported available balance.' : 'Reported total balance is used when an available balance is absent.',
          marketValue: 'Brasil Bitcoin balances do not include a quote-currency market value.',
          totalValue: 'Equal to the reported total balance.',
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
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const output: Transaction[] = [];
    const cryptoDeposits = dataRows(await brasilGet<unknown>(context.http, credentials, '/getUserCryptoDeposits', {}, context.clock()));
    for (const raw of cryptoDeposits) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'crypto_deposit.id');
      const tradeDate = isoFromUnix(row.timestamp ?? row.createdAt, 's');
      if (tradeDate === null) continue;
      const currency = requireString(BROKER_ID, row.coin ?? row.currency, 'crypto_deposit.coin').toUpperCase();
      const amount = optionalDecimalValue(row.amount) ?? '0';
      output.push({
        id: `brasilbitcoin-deposit-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: mapStatus(row.status),
        symbol: null,
        name: optionalString(row.networkName ?? row.network),
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: absDecimal(amount),
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `Brasil Bitcoin crypto deposit ${amount} ${currency}`,
        fieldNotes: notes({
          symbol: 'Brasil Bitcoin deposits do not include a traded symbol.',
          quantity: 'Deposits report the asset amount in amount.',
          price: 'Deposits do not report a unit price.',
          costBasis: 'Deposits do not report cost basis.',
        }),
      });
    }
    const cryptoWithdrawals = dataRows(await brasilGet<unknown>(context.http, credentials, '/getUserCryptoWithdraws', {}, context.clock()));
    for (const raw of cryptoWithdrawals) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'crypto_withdraw.id');
      const tradeDate = isoFromUnix(row.timestamp ?? row.createdAt, 's');
      if (tradeDate === null) continue;
      const currency = requireString(BROKER_ID, row.coin ?? row.currency, 'crypto_withdraw.coin').toUpperCase();
      const amount = optionalDecimalValue(row.amount) ?? '0';
      output.push({
        id: `brasilbitcoin-withdraw-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapStatus(row.status),
        symbol: null,
        name: optionalString(row.networkName ?? row.network),
        currency,
        quantity: null,
        price: null,
        costBasis: null,
        amount: `-${absDecimal(amount)}`,
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `Brasil Bitcoin crypto withdrawal ${amount} ${currency}`,
        fieldNotes: notes({
          symbol: 'Brasil Bitcoin withdrawals do not include a traded symbol.',
          quantity: 'Withdrawals report the asset amount in amount.',
          price: 'Withdrawals do not report a unit price.',
          costBasis: 'Withdrawals do not report cost basis.',
        }),
      });
    }
    const fiatDeposits = dataRows(await brasilGet<unknown>(context.http, credentials, '/getUserFiatDeposits', {}, context.clock()));
    for (const raw of fiatDeposits) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'fiat_deposit.id');
      const tradeDate = isoFromUnix(row.timestamp ?? row.createdAt, 's');
      if (tradeDate === null) continue;
      const amount = optionalDecimalValue(row.value ?? row.amount) ?? '0';
      output.push({
        id: `brasilbitcoin-fiat-deposit-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: mapStatus(row.status),
        symbol: null,
        name: optionalString(row.bank),
        currency: (optionalString(row.coin) ?? 'BRL').toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount: absDecimal(amount),
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Brasil Bitcoin fiat deposit ${amount}`,
        fieldNotes: notes({
          symbol: 'Fiat deposits do not include a traded symbol.',
          quantity: 'Fiat deposits report the cash amount in amount.',
          price: 'Fiat deposits do not report a unit price.',
          costBasis: 'Fiat deposits do not report cost basis.',
          fee: 'Fiat deposits do not report a fee.',
        }),
      });
    }
    const fiatWithdrawals = dataRows(await brasilGet<unknown>(context.http, credentials, '/getUserFiatWithdraws', {}, context.clock()));
    for (const raw of fiatWithdrawals) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'fiat_withdraw.id');
      const tradeDate = isoFromUnix(row.timestamp ?? row.createdAt, 's');
      if (tradeDate === null) continue;
      const amount = optionalDecimalValue(row.value ?? row.amount) ?? '0';
      output.push({
        id: `brasilbitcoin-fiat-withdraw-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status: mapStatus(row.status),
        symbol: null,
        name: optionalString(row.bank),
        currency: (optionalString(row.coin) ?? 'BRL').toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount: `-${absDecimal(amount)}`,
        fee: optionalDecimalValue(row.withdrawFee ?? row.fee),
        tradeDate,
        settlementDate: null,
        description: `Brasil Bitcoin fiat withdrawal ${amount}`,
        fieldNotes: notes({
          symbol: 'Fiat withdrawals do not include a traded symbol.',
          quantity: 'Fiat withdrawals report the cash amount in amount.',
          price: 'Fiat withdrawals do not report a unit price.',
          costBasis: 'Fiat withdrawals do not report cost basis.',
        }),
      });
    }
    const trades = dataRows(await brasilGet<unknown>(context.http, credentials, '/getUserTrades', {}, context.clock()));
    for (const raw of trades) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'trade.id');
      const tradeDate = isoFromUnix(row.timestamp ?? row.createdAt ?? row.date, 's') ?? optionalString(row.createdAt);
      if (tradeDate === null) continue;
      const side = mapType(row.side ?? row.type);
      const type: TransactionType = side === 'sell' ? 'sell' : 'buy';
      const symbol = optionalString(row.market ?? row.pair ?? row.symbol);
      const quantity = absDecimal(optionalDecimalValue(row.amount ?? row.quantity ?? row.qty) ?? '0');
      const price = optionalDecimalValue(row.price);
      const gross = optionalDecimalValue(row.total ?? row.value) ?? (price === null ? null : multiplyDecimals(price, quantity));
      const currency = optionalString(row.quote ?? row.quoteCurrency)?.toUpperCase() ?? (symbol !== null && symbol.includes('-') ? symbol.split('-')[1]?.toUpperCase() : null) ?? 'BRL';
      output.push({
        id: `brasilbitcoin-trade-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: mapStatus(row.status ?? 'filled'),
        symbol,
        name: symbol,
        currency,
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : type === 'sell' ? absDecimal(gross) : subtractDecimals('0', absDecimal(gross)),
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `Brasil Bitcoin ${type} ${quantity} ${symbol ?? ''}`.trim(),
        fieldNotes: notes({
          amount: 'Derived from total/value or price times quantity, negative for buys.',
          costBasis: 'Brasil Bitcoin trades do not report cost basis.',
          settlementDate: 'Brasil Bitcoin trades do not report a settlement date.',
          currency: 'Parsed from the market quote or reported quote currency; defaults to BRL.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Brasil Bitcoin API keys are managed in the account dashboard.
  }
}
