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
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'EXTENDED';
const BASE_URL = 'https://api.starknet.extended.exchange';

type ExtendedCredentials = { apiKey: string };

function normalizeCredentials(input: Credentials): ExtendedCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (apiKey.length === 0) {
    throw new OpenBrokerError(
      'INVALID_INPUT',
      'Extended credentials require apiKey (the per-sub-account API key from API management; do not supply the Stark private key).',
      { brokerId: BROKER_ID },
    );
  }
  // The Stark private key authorizes writes; refuse it if it is ever passed in.
  for (const field of ['privateKey', 'starkPrivateKey', 'starkKey', 'apiSecret']) {
    if (typeof input[field] === 'string' && input[field].trim().length > 0) {
      throw new OpenBrokerError(
        'INVALID_INPUT',
        'Extended read-only access uses only the API key; do not supply a Stark private key or secret.',
        { brokerId: BROKER_ID },
      );
    }
  }
  return { apiKey };
}

interface Envelope<T> {
  status?: string;
  data?: T;
  error?: { code?: number; message?: string };
  pagination?: { cursor?: number; count?: number };
}

async function extendedGet<T>(
  http: ConnectorContext['http'],
  credentials: ExtendedCredentials,
  path: string,
  query: Record<string, string | number | undefined> = {},
): Promise<T> {
  const envelope = await requestJson<Envelope<T>>(
    http,
    {
      url: `${BASE_URL}${path}`,
      query,
      headers: { 'X-Api-Key': credentials.apiKey, 'User-Agent': 'OpenBroker/1.0' },
    },
    BROKER_ID,
    [credentials.apiKey],
  );
  if (envelope === null || typeof envelope !== 'object' || envelope.data === undefined) {
    throw new OpenBrokerError('INVALID_BROKER_RESPONSE', 'Extended response is missing data.', {
      brokerId: BROKER_ID,
    });
  }
  if (envelope.status !== undefined && envelope.status !== 'OK') {
    throw new OpenBrokerError('BROKER_ERROR', 'Extended rejected the request.', { brokerId: BROKER_ID });
  }
  return envelope.data;
}

function quoteCurrency(market: string): string {
  const parts = market.split('-');
  return (parts.length > 1 ? parts[parts.length - 1] : 'USD')?.toUpperCase() ?? 'USD';
}

/**
 * Extended (perpetuals DEX) connector, read only. The per-sub-account API key
 * alone grants read-only access; write operations additionally require a Stark
 * signature, which this connector never holds.
 */
export class ExtendedConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Extended',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://api.docs.extended.exchange/',
    icon: 'assets/icons/EXTENDED.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Extended uses a per-sub-account API key.', {
        brokerId: BROKER_ID,
      });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    // Positions validates the key even for a zero-balance account (balance 404s then).
    await extendedGet(request.http, credentials, '/api/v1/user/positions');
    return { status: 'connected', credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      {
        id: 'extended-main',
        brokerId: BROKER_ID,
        name: 'Extended sub-account',
        type: 'crypto',
        currency: 'USDC',
        isDemo: false,
        status: 'active',
      },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    let raw: Record<string, unknown>;
    try {
      raw = await extendedGet<Record<string, unknown>>(context.http, credentials, '/api/v1/user/balance');
    } catch (error) {
      // Documented: the balance endpoint returns 404 when the balance is 0.
      if (error instanceof OpenBrokerError && error.code === 'NOT_FOUND') {
        return [
          {
            accountId,
            brokerId: BROKER_ID,
            currency: 'USDC',
            cash: '0',
            buyingPower: '0',
            marketValue: '0',
            totalValue: '0',
            updatedAt: context.clock().toISOString(),
            fieldNotes: notes({
              cash: 'Extended returns 404 for a zero balance; reported as 0 USDC.',
              buyingPower: 'Zero-balance account.',
              marketValue: 'Zero-balance account.',
              totalValue: 'Zero-balance account.',
            }),
          },
        ];
      }
      throw error;
    }
    const currency = (optionalString(raw.collateralName) ?? 'USDC').toUpperCase();
    const cash = optionalDecimalValue(raw.balance) ?? '0';
    const equity = optionalDecimalValue(raw.equity);
    const updatedMs =
      typeof raw.updatedTime === 'number' && raw.updatedTime > 0 && raw.updatedTime < 1e11
        ? raw.updatedTime * 1000
        : raw.updatedTime;
    const updatedAt = isoFromUnix(updatedMs, 'ms') ?? context.clock().toISOString();
    return [
      {
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: optionalDecimalValue(raw.availableForTrade),
        marketValue: equity === null ? null : subtractDecimals(equity, cash),
        totalValue: equity,
        updatedAt,
        fieldNotes: notes({
          cash: 'Reported balance (wallet balance in the collateral asset).',
          buyingPower: 'Reported availableForTrade.',
          marketValue:
            equity === null
              ? 'Extended did not report equity.'
              : 'Derived as equity minus balance (unrealised PnL plus spot equity contribution).',
          totalValue: equity === null ? 'Extended did not report equity.' : 'Reported equity.',
        }),
      },
    ];
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = await extendedGet<unknown>(context.http, credentials, '/api/v1/user/positions');
    const output: Position[] = [];
    for (const row of asArray(rows) as Array<Record<string, unknown>>) {
      if (row === null || typeof row !== 'object') continue;
      const market = optionalString(row.market);
      const size = optionalDecimalValue(row.size);
      if (market === null || size === null || size === '0') continue;
      const side = (optionalString(row.side) ?? '').toUpperCase() === 'SHORT' ? 'short' : 'long';
      const openPrice = optionalDecimalValue(row.openPrice);
      const value = optionalDecimalValue(row.value);
      output.push({
        id: `extended-${optionalString(row.id) ?? (row.id === undefined ? market : String(row.id))}`,
        accountId,
        brokerId: BROKER_ID,
        symbol: market,
        name: market,
        assetClass: 'crypto',
        currency: quoteCurrency(market),
        quantity: absDecimal(size),
        side,
        price: optionalDecimalValue(row.markPrice),
        averagePrice: openPrice,
        costBasis: openPrice === null ? null : multiplyDecimals(openPrice, absDecimal(size)),
        marketValue: value === null ? null : absDecimal(value),
        unrealizedPnl: optionalDecimalValue(row.unrealisedPnl),
        asOf: isoFromUnix(row.updatedAt, 'ms') ?? context.clock().toISOString(),
        fieldNotes: notes({
          currency: 'Quote asset parsed from the market name; values are denominated in the collateral asset.',
          price: 'Reported markPrice.',
          averagePrice: 'Reported openPrice.',
          costBasis: openPrice === null ? 'Extended did not report openPrice.' : 'Derived as openPrice × size.',
          marketValue: value === null ? 'Extended did not report position value.' : 'Reported value (absolute).',
          unrealizedPnl: 'Reported unrealisedPnl.',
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
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const range = parseQueryRange(query);
    const output: Transaction[] = [];

    const trades = await extendedGet<unknown>(context.http, credentials, '/api/v1/user/trades', {
      limit: Math.min(limit, 10_000),
      endTime: range.toMs ?? undefined,
    });
    for (const row of asArray(trades) as Array<Record<string, unknown>>) {
      if (row === null || typeof row !== 'object') continue;
      const market = optionalString(row.market);
      const tradeDate = isoFromUnix(row.createdTime, 'ms');
      if (market === null || tradeDate === null) continue;
      const isSell = (optionalString(row.side) ?? '').toUpperCase() === 'SELL';
      const value = optionalDecimalValue(row.value);
      output.push({
        id: `extended-trade-${row.id === undefined ? `${market}-${tradeDate}` : String(row.id)}`,
        accountId,
        brokerId: BROKER_ID,
        type: isSell ? 'sell' : 'buy',
        status: 'settled',
        symbol: market,
        name: market,
        currency: quoteCurrency(market),
        quantity: optionalDecimalValue(row.qty) === null ? null : absDecimal(optionalDecimalValue(row.qty) as string),
        price: optionalDecimalValue(row.price),
        costBasis: null,
        amount: value === null ? null : isSell ? absDecimal(value) : subtractDecimals('0', absDecimal(value)),
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `Extended ${isSell ? 'sell' : 'buy'} ${market}${optionalString(row.tradeType) ? ` (${optionalString(row.tradeType)})` : ''}`,
        fieldNotes: notes({
          currency: 'Quote asset parsed from the market name; value is denominated in the collateral asset.',
          costBasis: 'Extended trades do not report cost basis.',
          amount: 'Reported value (absolute nominal value), signed by side.',
          fee: 'Reported fee.',
          settlementDate: 'Extended trades do not report a settlement date.',
        }),
      });
    }

    const operations = await extendedGet<unknown>(context.http, credentials, '/api/v1/user/assetOperations', {
      limit: Math.min(limit, 1000),
      startTime: range.fromMs ?? undefined,
      endTime: range.toMs ?? undefined,
    });
    for (const row of asArray(operations) as Array<Record<string, unknown>>) {
      if (row === null || typeof row !== 'object') continue;
      const rawType = (optionalString(row.type) ?? '').toUpperCase();
      const tradeDate = isoFromUnix(row.time, 'ms');
      const amount = optionalDecimalValue(row.amount);
      if (tradeDate === null || amount === null) continue;
      let type: TransactionType = 'other';
      if (rawType === 'DEPOSIT' || rawType === 'VAULT_DEPOSIT' || rawType === 'CLAIM') type = 'deposit';
      else if (rawType === 'WITHDRAWAL' || rawType === 'VAULT_WITHDRAWAL') type = 'withdrawal';
      else if (rawType === 'TRANSFER') type = 'transfer';
      const rawStatus = (optionalString(row.status) ?? '').toUpperCase();
      const status: TransactionStatus =
        rawStatus === 'COMPLETED'
          ? 'settled'
          : rawStatus === 'REJECTED'
            ? 'cancelled'
            : rawStatus === 'CREATED' || rawStatus === 'IN_PROGRESS'
              ? 'pending'
              : 'unknown';
      // The docs call amount absolute, but examples are signed for outflows; keep the sign when present.
      const signed =
        amount.startsWith('-') || type === 'deposit' || type === 'other'
          ? amount
          : subtractDecimals('0', absDecimal(amount));
      output.push({
        id: `extended-op-${row.id === undefined ? `${rawType}-${tradeDate}` : String(row.id)}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status,
        symbol: null,
        name: null,
        currency: 'USDC',
        quantity: null,
        price: null,
        costBasis: null,
        amount: signed,
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: `Extended ${rawType.toLowerCase().replace(/_/g, ' ')}`,
        fieldNotes: notes({
          symbol: 'Asset operations have no trading symbol.',
          currency: 'Collateral asset (USDC); the asset field is an asset id in examples.',
          quantity: 'Asset operations report a cash amount, not a quantity.',
          price: 'Asset operations have no price.',
          costBasis: 'Asset operations do not report cost basis.',
          amount: 'Reported amount; sign preserved when Extended sends one, otherwise signed by type.',
          fee: 'Reported fee.',
          settlementDate: 'Asset operations do not report a settlement date.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Extended API keys are managed by the user on the API management page.
  }
}
