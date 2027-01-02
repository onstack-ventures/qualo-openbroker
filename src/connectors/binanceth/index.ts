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
  requireIsoTimestamp,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BINANCE_TH';
const BASE_URL = 'https://api.binance.th';

type BinanceThCredentials = {
  apiKey: string;
  apiSecret: string;
  symbol: string;
  quoteCurrency: string;
};

function normalizeCredentials(input: Credentials): BinanceThCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Binance TH credentials require apiKey and apiSecret.', {
      brokerId: BROKER_ID,
    });
  }
  const rawSymbols = typeof input.symbol === 'string' ? input.symbol : typeof input.symbols === 'string' ? input.symbols : '';
  const symbol = rawSymbols
    .split(',')
    .map((value) => value.trim().toUpperCase())
    .filter((value) => value.length > 0)
    .join(',');
  const quoteCurrency =
    (typeof input.quoteCurrency === 'string' ? input.quoteCurrency : 'THB').trim().toUpperCase() || 'THB';
  return { apiKey, apiSecret, symbol, quoteCurrency };
}

function storedCredentials(credentials: BinanceThCredentials): Credentials {
  const stored: Credentials = { apiKey: credentials.apiKey, apiSecret: credentials.apiSecret };
  if (credentials.symbol.length > 0) stored.symbol = credentials.symbol;
  if (credentials.quoteCurrency !== 'THB') stored.quoteCurrency = credentials.quoteCurrency;
  return stored;
}

async function signedGet<T>(
  http: HttpClient,
  credentials: BinanceThCredentials,
  path: string,
  params: Record<string, string | number | undefined>,
  clock: () => Date,
): Promise<T> {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) entries.push([key, String(value)]);
  }
  entries.push(['recvWindow', '5000']);
  entries.push(['timestamp', String(clock().getTime())]);
  const query = entries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  const signature = createHmac('sha256', credentials.apiSecret).update(query).digest('hex');
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}?${query}&signature=${signature}`,
      headers: { 'X-MBX-APIKEY': credentials.apiKey, Accept: 'application/json' },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, signature],
  );
}

interface BinanceThBalance {
  asset?: string;
  free?: string;
  locked?: string;
}

async function fetchBalances(
  http: HttpClient,
  credentials: BinanceThCredentials,
  clock: () => Date,
): Promise<Array<{ asset: string; free: string; locked: string; total: string }>> {
  const account = await signedGet<{ balances?: BinanceThBalance[] }>(
    http,
    credentials,
    '/api/v1/accountV2',
    {},
    clock,
  );
  if (typeof account !== 'object' || account === null || !Array.isArray(account.balances)) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'Binance TH returned no account balances.', {
      brokerId: BROKER_ID,
    });
  }
  const output: Array<{ asset: string; free: string; locked: string; total: string }> = [];
  for (const item of account.balances) {
    const asset = optionalString(item.asset);
    if (asset === null) continue;
    const free = optionalDecimalValue(item.free) ?? '0';
    const locked = optionalDecimalValue(item.locked) ?? '0';
    const total = addDecimals(free, locked);
    if (Number(total) === 0) continue;
    output.push({ asset, free, locked, total });
  }
  return output;
}

/**
 * Binance TH (Gulf Binance) spot connector, read only.
 * Uses a user-created API key with the Read-only permission scope; signed
 * requests use HMAC-SHA256 over the query string. Trade history is
 * symbol-scoped upstream, so set the optional `symbol` credential
 * (comma-separated, e.g. "BTCTHB,ETHTHB") to include trades; deposit and
 * withdrawal history are always read.
 */
export class BinanceThConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Binance TH',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.binance.th/api-docs/en/',
    icon: 'assets/icons/BINANCE_TH.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Binance TH uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await fetchBalances(request.http, credentials, request.clock);
    return { status: 'connected', credentials: storedCredentials(credentials), accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      {
        id: 'binanceth-main',
        brokerId: BROKER_ID,
        name: 'Binance TH account',
        type: 'crypto',
        currency: 'THB',
        isDemo: false,
        status: 'active',
      },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const balances = await fetchBalances(context.http, credentials, context.clock);
    const now = context.clock().toISOString();
    return balances.map((item) => ({
      accountId,
      brokerId: BROKER_ID,
      currency: item.asset,
      cash: item.total,
      buyingPower: item.free,
      marketValue: null,
      totalValue: null,
      updatedAt: now,
      fieldNotes: notes({
        cash: 'Derived as free + locked spot balance in asset units.',
        buyingPower: 'Reported free balance in asset units.',
        marketValue: 'Binance TH accountV2 does not return a quote-currency market value.',
        totalValue: 'Binance TH accountV2 does not return a total account value.',
      }),
    }));
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const balances = await fetchBalances(context.http, credentials, context.clock);
    const now = context.clock().toISOString();
    return balances.map((item) => ({
      id: `${accountId}:${item.asset}`,
      accountId,
      brokerId: BROKER_ID,
      symbol: item.asset,
      name: item.asset,
      assetClass: 'crypto' as const,
      currency: item.asset,
      quantity: absDecimal(item.total),
      side: 'long' as const,
      price: null,
      averagePrice: null,
      costBasis: null,
      marketValue: null,
      unrealizedPnl: null,
      asOf: now,
      fieldNotes: notes({
        currency: 'Binance TH spot holdings use the asset itself as currency.',
        price: 'Binance TH accountV2 does not return a price per unit.',
        averagePrice: 'Binance TH accountV2 does not return an average cost.',
        costBasis: 'Binance TH accountV2 does not return cost basis.',
        marketValue: 'Binance TH accountV2 does not return a quote-currency market value.',
        unrealizedPnl: 'Binance TH accountV2 does not return unrealized profit and loss.',
      }),
    }));
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    normalizeMaxPages(query?.maxPages, 5);
    const range = parseQueryRange(query);
    const output: Transaction[] = [];
    const startTime = range.fromMs === null ? undefined : Math.floor(range.fromMs);
    const endTime = range.toMs === null ? undefined : Math.floor(range.toMs);

    const symbols = credentials.symbol.length === 0 ? [] : credentials.symbol.split(',');
    for (const symbol of symbols) {
      const trades = await signedGet<Array<Record<string, unknown>>>(
        context.http,
        credentials,
        '/api/v1/userTrades',
        { symbol, limit: 1000, startTime, endTime },
        context.clock,
      );
      for (const row of asArray(trades) as Array<Record<string, unknown>>) {
        const tradeId = requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'trade.id');
        const type: 'buy' | 'sell' = row.isBuyer === false ? 'sell' : 'buy';
        const quantity = absDecimal(optionalDecimalValue(row.qty) ?? '0');
        const price = optionalDecimalValue(row.price);
        const quoteQty = optionalDecimalValue(row.quoteQty);
        const amount =
          quoteQty === null
            ? price === null
              ? null
              : type === 'buy'
                ? subtractDecimals('0', multiplyDecimals(price, quantity))
                : multiplyDecimals(price, quantity)
            : type === 'buy'
              ? subtractDecimals('0', absDecimal(quoteQty))
              : absDecimal(quoteQty);
        const commissionAsset = optionalString(row.commissionAsset);
        output.push({
          id: `binanceth-trade-${symbol}-${tradeId}`,
          accountId,
          brokerId: BROKER_ID,
          type,
          status: 'settled',
          symbol: optionalString(row.symbol) ?? symbol,
          name: optionalString(row.symbol) ?? symbol,
          currency: credentials.quoteCurrency,
          quantity,
          price,
          costBasis: null,
          amount,
          fee: optionalDecimalValue(row.commission),
          tradeDate: isoFromUnix(row.time, 'ms') ?? context.clock().toISOString(),
          settlementDate: null,
          description: `Binance TH trade ${type} ${quantity} ${symbol}`,
          fieldNotes: notes({
            currency: 'Binance TH userTrades returns quoteQty without a currency; the configured quote currency (default THB) is used.',
            costBasis: 'Binance TH userTrades does not report cost basis.',
            amount: quoteQty === null ? 'Derived as price × qty, signed by side.' : 'Derived from quoteQty, signed by side.',
            fee:
              commissionAsset === null
                ? 'Reported commission; commissionAsset is missing.'
                : `Reported commission in ${commissionAsset}.`,
            settlementDate: 'Binance TH userTrades does not report a settlement date.',
          }),
        });
      }
    }

    const deposits = await signedGet<Array<Record<string, unknown>>>(
      context.http,
      credentials,
      '/api/v1/capital/deposit/history',
      { limit: 1000, startTime, endTime },
      context.clock,
    );
    for (const row of asArray(deposits) as Array<Record<string, unknown>>) {
      const coin = requireString(BROKER_ID, row.coin, 'deposit.coin');
      const amount = absDecimal(optionalDecimalValue(row.amount) ?? '0');
      const statusCode = typeof row.status === 'number' ? row.status : null;
      output.push({
        id: `binanceth-deposit-${requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'deposit.id')}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'deposit',
        status: statusCode === 1 || statusCode === 6 ? 'settled' : statusCode === 0 ? 'pending' : 'unknown',
        symbol: coin,
        name: coin,
        currency: coin,
        quantity: amount,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate: isoFromUnix(row.insertTime, 'ms') ?? context.clock().toISOString(),
        settlementDate: null,
        description: `Binance TH deposit ${amount} ${coin}`,
        fieldNotes: notes({
          price: 'Binance TH deposit history does not report a price.',
          costBasis: 'Binance TH deposit history does not report cost basis.',
          fee: 'Binance TH deposit history does not report a fee.',
          settlementDate: 'Binance TH deposit history does not report a settlement date.',
          status: 'Mapped from Binance TH status (0 pending, 6 credited, 1 success).',
        }),
      });
    }

    const withdrawals = await signedGet<Array<Record<string, unknown>>>(
      context.http,
      credentials,
      '/api/v1/capital/withdraw/history',
      { limit: 1000, startTime, endTime },
      context.clock,
    );
    for (const row of asArray(withdrawals) as Array<Record<string, unknown>>) {
      const coin = requireString(BROKER_ID, row.coin, 'withdraw.coin');
      const amount = absDecimal(optionalDecimalValue(row.amount) ?? '0');
      const statusCode = typeof row.status === 'number' ? row.status : null;
      const applyTime = optionalString(row.applyTime);
      output.push({
        id: `binanceth-withdraw-${requireString(BROKER_ID, row.id === undefined ? undefined : String(row.id), 'withdraw.id')}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'withdrawal',
        status:
          statusCode === 6
            ? 'settled'
            : statusCode === 1 || statusCode === 3 || statusCode === 5
              ? 'cancelled'
              : statusCode === null
                ? 'unknown'
                : 'pending',
        symbol: coin,
        name: coin,
        currency: coin,
        quantity: amount,
        price: null,
        costBasis: null,
        amount: subtractDecimals('0', amount),
        fee: optionalDecimalValue(row.transactionFee),
        tradeDate:
          applyTime === null ? context.clock().toISOString() : requireIsoTimestamp(BROKER_ID, applyTime, 'withdraw.applyTime'),
        settlementDate: null,
        description: `Binance TH withdrawal ${amount} ${coin}`,
        fieldNotes: notes({
          price: 'Binance TH withdraw history does not report a price.',
          costBasis: 'Binance TH withdraw history does not report cost basis.',
          amount: 'Reported amount, signed negative as money out; transactionFee is reported separately.',
          fee: 'Reported transactionFee.',
          settlementDate: 'Binance TH withdraw history does not report a settlement date.',
          status: 'Mapped from Binance TH status (6 completed, 1 cancelled, 3 rejected, 5 failure, otherwise pending).',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Binance TH API keys are deleted by the user in API Management.
  }
}
