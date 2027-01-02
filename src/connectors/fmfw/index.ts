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
  notes,
  optionalDecimalValue,
  optionalString,
  parseQueryRange,
  requireIsoTimestamp,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'FMFW';
const BASE_URL = 'https://api.fmfw.io/api/3';

type FmfwCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): FmfwCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'FMFW.io credentials require apiKey and apiSecret.', {
      brokerId: BROKER_ID,
    });
  }
  return { apiKey, apiSecret };
}

async function fmfwGet<T>(
  http: ConnectorContext['http'],
  credentials: FmfwCredentials,
  path: string,
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  // Officially documented Basic auth: Authorization: Basic base64(apiKey:secretKey).
  const auth = `Basic ${Buffer.from(`${credentials.apiKey}:${credentials.apiSecret}`, 'utf8').toString('base64')}`;
  return requestJson<T>(
    http,
    { url: `${BASE_URL}${path}`, headers: { Authorization: auth }, query },
    BROKER_ID,
    [credentials.apiKey, credentials.apiSecret, auth],
  );
}

interface AssetTotals {
  available: string;
  reserved: string;
}

function mergeRows(totals: Map<string, AssetTotals>, rows: unknown): void {
  for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
    const currency = requireString(BROKER_ID, raw.currency, 'balance.currency').toUpperCase();
    const existing = totals.get(currency) ?? { available: '0', reserved: '0' };
    existing.available = addDecimals(existing.available, optionalDecimalValue(raw.available) ?? '0');
    existing.reserved = addDecimals(existing.reserved, optionalDecimalValue(raw.reserved) ?? '0');
    totals.set(currency, existing);
  }
}

/**
 * FMFW.io API v3 connector, read only. Uses a self-serve API key with only the
 * "Orderbook, History, Trading balance" access right (plus optionally
 * "Payment information" for wallet balances); never "Place/cancel orders" or
 * "Withdraw cryptocurrencies".
 */
export class FmfwConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'FMFW.io',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.fmfw.io/',
    icon: 'assets/icons/FMFW.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'FMFW.io uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await fmfwGet(request.http, credentials, '/spot/balance');
    return { status: 'connected', credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'fmfw-main', brokerId: BROKER_ID, name: 'FMFW.io account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const totals = new Map<string, AssetTotals>();
    mergeRows(totals, await fmfwGet<unknown>(context.http, credentials, '/spot/balance'));
    // Wallet balances need the separate "Payment information" right; a key
    // without it still reads the trading balance, so only that denial is tolerated.
    let walletIncluded = true;
    try {
      mergeRows(totals, await fmfwGet<unknown>(context.http, credentials, '/wallet/balance'));
    } catch (error) {
      if (error instanceof OpenBrokerError && error.code === 'PERMISSION_DENIED') {
        walletIncluded = false;
      } else {
        throw error;
      }
    }
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const [currency, asset] of totals) {
      const total = addDecimals(asset.available, asset.reserved);
      if (Number(total) === 0) continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash: total,
        buyingPower: asset.available,
        marketValue: null,
        totalValue: null,
        updatedAt: now,
        fieldNotes: notes({
          cash: walletIncluded
            ? 'Derived as available + reserved across the spot trading and wallet balances.'
            : 'Derived as available + reserved from the spot trading balance only; the key lacks the Payment information right for wallet balances.',
          buyingPower: 'Reported available balance.',
          marketValue: 'FMFW.io balances are asset quantities without a quote-currency market value.',
          totalValue: 'FMFW.io balances do not return a total account value.',
        }),
      });
    }
    return output.sort((a, b) => a.currency.localeCompare(b.currency));
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const balances = await this.getBalances(context, accountId);
    const now = context.clock().toISOString();
    return balances.map((balance) => ({
      id: `${accountId}:${balance.currency}`,
      accountId,
      brokerId: BROKER_ID,
      symbol: balance.currency,
      name: balance.currency,
      assetClass: 'crypto' as const,
      currency: balance.currency,
      quantity: absDecimal(balance.cash),
      side: 'long' as const,
      price: null,
      averagePrice: null,
      costBasis: null,
      marketValue: null,
      unrealizedPnl: null,
      asOf: now,
      fieldNotes: notes({
        currency: 'FMFW.io spot holdings use the asset itself as currency.',
        price: 'FMFW.io balances do not return a price per unit.',
        averagePrice: 'FMFW.io balances do not return an average cost.',
        costBasis: 'FMFW.io balances do not return cost basis.',
        marketValue: 'FMFW.io balances do not return a quote-currency market value.',
        unrealizedPnl: 'FMFW.io balances do not return unrealized profit and loss.',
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
    const range = parseQueryRange(query);
    const rows = await fmfwGet<unknown>(context.http, credentials, '/spot/history/trade', {
      limit: Math.min(limit, 1000),
      sort: 'DESC',
      ...(range.fromMs === null && range.toMs === null
        ? {}
        : {
            by: 'timestamp',
            from: range.fromMs === null ? undefined : new Date(range.fromMs).toISOString(),
            till: range.toMs === null ? undefined : new Date(range.toMs).toISOString(),
          }),
    });
    const output: Transaction[] = [];
    for (const raw of asArray(rows) as Array<Record<string, unknown>>) {
      const id = requireString(BROKER_ID, raw.id === undefined ? undefined : String(raw.id), 'trade.id');
      const symbol = requireString(BROKER_ID, raw.symbol, 'trade.symbol');
      const isSell = optionalString(raw.side)?.toLowerCase() === 'sell';
      const quantity = absDecimal(optionalDecimalValue(raw.quantity) ?? '0');
      const price = optionalDecimalValue(raw.price);
      const gross = price === null ? null : multiplyDecimals(price, quantity);
      output.push({
        id: `fmfw-trade-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: isSell ? 'sell' : 'buy',
        status: 'settled',
        symbol,
        name: symbol,
        currency: 'USDT',
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : isSell ? gross : subtractDecimals('0', gross),
        fee: optionalDecimalValue(raw.fee),
        tradeDate: requireIsoTimestamp(BROKER_ID, raw.timestamp, 'trade.timestamp'),
        settlementDate: null,
        description: `FMFW.io ${isSell ? 'sell' : 'buy'} ${quantity} ${symbol}`,
        fieldNotes: notes({
          currency: 'FMFW.io spot trades do not state the quote/fee currency in the trade record; USDT is the default label.',
          costBasis: 'FMFW.io trade history does not report cost basis.',
          amount: 'Derived as quantity × price, signed by side.',
          fee: 'Reported fee; can be negative for a rebate.',
          settlementDate: 'FMFW.io spot trades settle immediately.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // FMFW.io API keys are revoked by the user in API settings.
  }
}
