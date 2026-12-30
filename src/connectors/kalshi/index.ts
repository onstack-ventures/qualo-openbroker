import { constants, createPrivateKey, sign as cryptoSign } from 'node:crypto';
import { absDecimal, subtractDecimals } from '../../core/decimal.js';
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
  normalizeLimit,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'KALSHI';
const BASE_URL = 'https://external-api-read.kalshi.com/trade-api/v2';

type KalshiCredentials = { apiKey: string; privateKey: string };

function normalizeCredentials(input: Credentials): KalshiCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const rawKey = typeof input.privateKey === 'string' ? input.privateKey : '';
  const privateKey = rawKey.includes('\\n') ? rawKey.replace(/\\n/g, '\n').trim() : rawKey.trim();
  if (apiKey.length === 0 || privateKey.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Kalshi credentials require apiKey and privateKey.', { brokerId: BROKER_ID });
  }
  return { apiKey, privateKey };
}

function signMessage(privateKeyPem: string, message: string): string {
  let key: ReturnType<typeof createPrivateKey>;
  try {
    key = createPrivateKey(privateKeyPem);
  } catch {
    throw new OpenBrokerError('INVALID_INPUT', 'Kalshi privateKey is not a valid PEM private key.', { brokerId: BROKER_ID });
  }
  if (key.asymmetricKeyType === 'ed25519') {
    return cryptoSign(null, Buffer.from(message, 'utf8'), key).toString('base64');
  }
  return cryptoSign('sha256', Buffer.from(message, 'utf8'), {
    key,
    padding: constants.RSA_PKCS1_PSS_PADDING,
    saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
  }).toString('base64');
}

async function kalshiGet<T>(
  http: ConnectorContext['http'],
  credentials: KalshiCredentials,
  path: string,
  query: Record<string, string> = {},
  now: Date = new Date(),
): Promise<T> {
  const entries = Object.entries(query);
  const queryString = entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  const timestamp = String(now.getTime());
  const signature = signMessage(credentials.privateKey, `${timestamp}GET/trade-api/v2${path}`);
  return requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}${queryString.length > 0 ? `?${queryString}` : ''}`,
      headers: {
        'KALSHI-ACCESS-KEY': credentials.apiKey,
        'KALSHI-ACCESS-SIGNATURE': signature,
        'KALSHI-ACCESS-TIMESTAMP': timestamp,
      },
    },
    BROKER_ID,
    [credentials.apiKey, credentials.privateKey, signature],
  );
}

function mapCreditStatus(value: unknown): TransactionStatus {
  const text = (optionalString(value) ?? '').toLowerCase();
  if (text === 'applied') return 'settled';
  if (text === 'pending') return 'pending';
  if (text === 'failed') return 'cancelled';
  return 'unknown';
}

function mapCreditType(raw: Record<string, unknown>, amount: string | null): TransactionType {
  const text = `${optionalString(raw.type) ?? ''} ${optionalString(raw.reason) ?? ''}`.toLowerCase();
  if (text.includes('withdraw')) return 'withdrawal';
  if (text.includes('deposit')) return 'deposit';
  if (text.includes('fee')) return 'fee';
  if (text.includes('settle')) return 'other';
  if (amount !== null && amount.startsWith('-')) return 'withdrawal';
  return 'other';
}

/** Kalshi Exchange API connector, read only. Self-serve API keys can be created with the read scopes only (for example read::portfolio_balance). */
export class KalshiConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Kalshi',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.kalshi.com/',
    icon: 'assets/icons/KALSHI.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Kalshi uses an API key ID and private key.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await kalshiGet(request.http, credentials, '/portfolio/balance', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'kalshi-main', brokerId: BROKER_ID, name: 'Kalshi account', type: 'individual', currency: 'USD', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const raw = await kalshiGet<Record<string, unknown>>(context.http, credentials, '/portfolio/balance', {}, context.clock());
    const cash = optionalDecimalValue(raw.balance_dollars) ?? '0';
    const portfolio = optionalDecimalValue(raw.portfolio_value_dollars) ?? cash;
    const updatedMs = typeof raw.updated_ts === 'number' && Number.isFinite(raw.updated_ts) ? raw.updated_ts : null;
    const updatedAt = updatedMs === null ? context.clock().toISOString() : new Date(updatedMs).toISOString();
    return [
      {
        accountId,
        brokerId: BROKER_ID,
        currency: 'USD',
        cash,
        buyingPower: cash,
        marketValue: subtractDecimals(portfolio, cash),
        totalValue: portfolio,
        updatedAt,
        fieldNotes: notes({
          cash: 'Reported balance_dollars (available account balance).',
          buyingPower: 'Equal to the available balance.',
          marketValue: 'Derived as portfolio_value_dollars minus balance_dollars.',
          totalValue: 'Reported portfolio_value_dollars.',
        }),
      },
    ];
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const raw = await kalshiGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/portfolio/positions',
      { limit: '1000' },
      context.clock(),
    );
    const rows = asArray(raw.market_positions);
    const output: Position[] = [];
    for (const item of rows as Array<Record<string, unknown>>) {
      if (item === null || typeof item !== 'object') continue;
      const ticker = optionalString(item.ticker);
      const position = optionalDecimalValue(item.position_fp);
      if (ticker === null || position === null) continue;
      if (position === '0') continue;
      const side = position.startsWith('-') ? 'short' : 'long';
      const asOf = optionalIsoTimestamp(BROKER_ID, item.last_updated_ts, 'position.last_updated_ts') ?? context.clock().toISOString();
      output.push({
        id: `kalshi-${ticker}`,
        accountId,
        brokerId: BROKER_ID,
        symbol: ticker,
        name: null,
        assetClass: 'other',
        currency: 'USD',
        quantity: absDecimal(position),
        side,
        price: null,
        averagePrice: null,
        costBasis: optionalDecimalValue(item.market_exposure_dollars),
        marketValue: null,
        unrealizedPnl: null,
        asOf,
        fieldNotes: notes({
          name: 'Kalshi positions are identified by market ticker.',
          price: 'Kalshi positions do not include a current market price.',
          averagePrice: 'Not reported.',
          costBasis: 'Reported market_exposure_dollars (cost basis excluding fees).',
          marketValue: 'Not reported by the positions endpoint.',
          unrealizedPnl: 'Not reported; realized_pnl_dollars is separate and not used here.',
        }),
      });
    }
    return output;
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const limit = normalizeLimit(query?.limit, 100);
    const fetchLimit = String(Math.min(limit, 1000));
    const range = parseQueryRange(query);
    const output: Transaction[] = [];

    const fills = await kalshiGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/portfolio/fills',
      { limit: fetchLimit },
      context.clock(),
    );
    for (const raw of asArray(fills.fills) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.fill_id) ?? optionalString(raw.trade_id);
      const ticker = optionalString(raw.ticker) ?? optionalString(raw.market_ticker);
      const created = optionalIsoTimestamp(BROKER_ID, raw.created_time, 'fill.created_time');
      if (id === null || ticker === null || created === null) continue;
      const action = (optionalString(raw.action) ?? '').toLowerCase();
      const type: TransactionType = action === 'buy' ? 'buy' : action === 'sell' ? 'sell' : 'other';
      const outcome = (optionalString(raw.outcome_side) ?? optionalString(raw.side) ?? 'yes').toLowerCase();
      const price =
        outcome === 'no'
          ? optionalDecimalValue(raw.no_price_dollars) ?? optionalDecimalValue(raw.yes_price_dollars)
          : optionalDecimalValue(raw.yes_price_dollars) ?? optionalDecimalValue(raw.no_price_dollars);
      output.push({
        id: `kalshi-fill-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: 'settled',
        symbol: ticker,
        name: outcome === 'no' ? 'NO' : 'YES',
        currency: 'USD',
        quantity: optionalDecimalValue(raw.count_fp),
        price,
        costBasis: null,
        amount: null,
        fee: optionalDecimalValue(raw.fee_cost),
        tradeDate: created,
        settlementDate: null,
        description: `Kalshi ${outcome.toUpperCase()} contract fill`,
        fieldNotes: notes({
          type: action.length > 0 ? 'Mapped from the fill action field.' : 'Fill action was not returned; direction is shown as other.',
          amount: 'Kalshi fills report quantity and price, not a cash amount.',
          fee: 'Reported fee_cost.',
          settlementDate: 'Kalshi fills report no settlement date.',
        }),
      });
    }

    const credits = await kalshiGet<Record<string, unknown>>(
      context.http,
      credentials,
      '/portfolio/credit_history',
      { limit: fetchLimit },
      context.clock(),
    );
    for (const raw of asArray(credits.credits) as Array<Record<string, unknown>>) {
      if (raw === null || typeof raw !== 'object') continue;
      const id = optionalString(raw.credit_id);
      const created = optionalIsoTimestamp(BROKER_ID, raw.created_time, 'credit.created_time');
      if (id === null || created === null) continue;
      const amount = optionalDecimalValue(raw.amount_dollars);
      const reason = optionalString(raw.reason);
      output.push({
        id: `kalshi-credit-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: mapCreditType(raw, amount),
        status: mapCreditStatus(raw.status),
        symbol: null,
        name: optionalString(raw.type),
        currency: 'USD',
        quantity: null,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate: created,
        settlementDate: null,
        description: reason === null ? 'Kalshi account credit' : `Kalshi account credit: ${reason}`,
        fieldNotes: notes({
          type: 'Mapped from the credit type, reason and amount sign.',
          symbol: 'Kalshi credit history entries have no trading symbol.',
          fee: 'Kalshi credit history does not report a separate fee.',
          settlementDate: 'Kalshi credit history reports no settlement date.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Kalshi API keys are deleted by the user in Account Settings.
  }
}
