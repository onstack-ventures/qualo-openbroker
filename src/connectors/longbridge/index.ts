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

const BROKER_ID = 'LONGBRIDGE';
const BASE_URL = 'https://openapi.longbridge.com';

type LongbridgeCredentials = { accessToken: string };

function normalizeCredentials(input: Credentials): LongbridgeCredentials {
  const accessToken = (typeof input.accessToken === 'string' ? input.accessToken : typeof input.apiKey === 'string' ? input.apiKey : '').trim();
  if (accessToken.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Longbridge requires an OAuth access token with account.read and trade.read scope.', { brokerId: BROKER_ID });
  }
  return { accessToken };
}

async function longbridgeGet<T>(http: HttpClient, credentials: LongbridgeCredentials, path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  const response = await requestJson<T>(
    http,
    {
      url: `${BASE_URL}${path}`,
      headers: { Authorization: `Bearer ${credentials.accessToken}`, accept: 'application/json' },
      query,
    },
    BROKER_ID,
    [credentials.accessToken],
  );
  if (response !== null && typeof response === 'object') {
    const root = response as Record<string, unknown>;
    if (typeof root.code === 'number' && root.code !== 0) {
      const message = optionalString(root.message) ?? 'Longbridge rejected the request.';
      throw new OpenBrokerError(root.code === 403308 ? 'PERMISSION_DENIED' : 'BROKER_ERROR', message.slice(0, 300), { brokerId: BROKER_ID });
    }
  }
  return response;
}

function dataOf(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object') {
    const root = value as Record<string, unknown>;
    if (root.data !== null && typeof root.data === 'object') return root.data as Record<string, unknown>;
    return root;
  }
  return {};
}

function directionInflow(value: unknown): boolean {
  return optionalString(value) === '2' || (optionalString(value) ?? '').toLowerCase() === 'inflow';
}

function mapFlowType(name: string, inflow: boolean): TransactionType {
  const text = name.toLowerCase();
  if (text.includes('buy')) return 'buy';
  if (text.includes('sell')) return 'sell';
  if (text.includes('dividend') || text.includes('interest')) return 'dividend';
  if (text.includes('fee') || text.includes('commission')) return 'fee';
  if (inflow) return 'deposit';
  return 'withdrawal';
}

/** Longbridge OpenAPI connector, read only. Uses an OAuth token with the read-only account.read and trade.read scopes. */
export class LongbridgeConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Longbridge',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://open.longbridge.com/docs/getting-started',
    icon: 'assets/icons/LONGBRIDGE.png',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') throw new OpenBrokerError('NOT_SUPPORTED', 'Connect with a Longbridge OAuth access token as a credential.', { brokerId: BROKER_ID });
    const credentials = normalizeCredentials(request.auth.credentials);
    await longbridgeGet(request.http, credentials, '/v1/asset/account');
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [{ id: 'longbridge-main', brokerId: BROKER_ID, name: 'Longbridge account', type: 'other', currency: 'HKD', isDemo: false, status: 'active' }];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = dataOf(await longbridgeGet<unknown>(context.http, credentials, '/v1/asset/account'));
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const raw of asArray(data.list)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const infos = asArray(row.cash_infos);
      const info = infos.length > 0 && infos[0] !== null && typeof infos[0] === 'object' ? (infos[0] as Record<string, unknown>) : {};
      const currency = (optionalString(row.currency) ?? optionalString(info.currency) ?? 'HKD').toUpperCase();
      const cash = optionalDecimalValue(row.total_cash) ?? '0';
      const available = optionalDecimalValue(info.available_cash) ?? optionalDecimalValue(info.withdraw_cash);
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency,
        cash,
        buyingPower: available,
        marketValue: null,
        totalValue: optionalDecimalValue(row.net_assets) ?? cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported total cash for the currency.',
          buyingPower: 'Reported available cash, or withdrawable cash when available cash is absent.',
          marketValue: 'Longbridge account assets are reported separately from stock positions; marketValue is null.',
          totalValue: 'Reported net assets when present; otherwise equal to total cash.',
        }),
      });
    }
    return output.filter((balance) => balance.cash !== '0' || balance.totalValue !== '0');
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const data = dataOf(await longbridgeGet<unknown>(context.http, credentials, '/v1/asset/stock'));
    const now = context.clock().toISOString();
    const output: Position[] = [];
    for (const groupRaw of asArray(data.list)) {
      if (groupRaw === null || typeof groupRaw !== 'object') continue;
      const group = groupRaw as Record<string, unknown>;
      for (const raw of asArray(group.stock_info)) {
        if (raw === null || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const symbol = requireString(BROKER_ID, row.symbol, 'stock_info.symbol');
        const quantityText = optionalDecimalValue(row.quantity) ?? '0';
        const isShort = quantityText.startsWith('-');
        const quantity = absDecimal(quantityText);
        const averagePrice = optionalDecimalValue(row.cost_price);
        output.push({
          id: `${accountId}:${symbol}`,
          accountId,
          brokerId: BROKER_ID,
          symbol,
          name: optionalString(row.symbol_name),
          assetClass: 'equity',
          currency: (optionalString(row.currency) ?? 'USD').toUpperCase(),
          quantity,
          side: isShort ? 'short' : 'long',
          price: null,
          averagePrice,
          costBasis: averagePrice === null ? null : multiplyDecimals(averagePrice, quantity),
          marketValue: null,
          unrealizedPnl: null,
          asOf: now,
          fieldNotes: notes({
            price: 'Longbridge stock positions do not include a current price.',
            costBasis: 'Derived as cost_price times absolute quantity.',
            marketValue: 'Longbridge stock positions do not include a market value.',
            unrealizedPnl: 'Longbridge stock positions do not include unrealized profit and loss.',
            quantity: 'Absolute holding quantity; side shows long or short.',
          }),
        });
      }
    }
    return output;
  }

  async getTransactions(context: ConnectorContext, accountId: string, query?: TransactionQuery): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange(query);
    const limit = normalizeLimit(query?.limit, 100);
    const flowQuery: Record<string, string | number | undefined> = {};
    if (range.fromMs !== null) flowQuery.start_time = Math.floor(range.fromMs / 1000);
    if (range.toMs !== null) flowQuery.end_time = Math.floor(range.toMs / 1000);
    const flowData = dataOf(await longbridgeGet<unknown>(context.http, credentials, '/v1/asset/cashflow', flowQuery));
    const output: Transaction[] = [];
    let flowIndex = 0;
    for (const raw of asArray(flowData.list)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const tradeDate = isoFromUnix(row.business_time, 's');
      if (tradeDate === null) continue;
      const name = optionalString(row.transaction_flow_name) ?? 'Cash flow';
      const amount = optionalDecimalValue(row.balance);
      const inflow = directionInflow(row.direction);
      const type = mapFlowType(name, inflow);
      output.push({
        id: `longbridge-flow-${flowIndex}-${tradeDate}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: 'settled',
        symbol: optionalString(row.symbol),
        name: optionalString(row.description),
        currency: (optionalString(row.currency) ?? 'HKD').toUpperCase(),
        quantity: null,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate,
        settlementDate: null,
        description: name,
        fieldNotes: notes({
          quantity: 'Cash-flow rows report cash amounts, not quantities.',
          price: 'Cash-flow rows do not report a unit price.',
          costBasis: 'Cash-flow rows do not report cost basis.',
          fee: 'Cash-flow rows do not report a separate fee.',
          settlementDate: 'Cash-flow rows do not report a settlement date.',
        }),
      });
      flowIndex += 1;
    }
    const execQuery: Record<string, string | number | undefined> = {};
    if (range.fromMs !== null) execQuery.start_at = Math.floor(range.fromMs / 1000);
    if (range.toMs !== null) execQuery.end_at = Math.floor(range.toMs / 1000);
    const execData = dataOf(await longbridgeGet<unknown>(context.http, credentials, '/v1/trade/execution/history', execQuery));
    for (const raw of asArray(execData.trades)) {
      if (raw === null || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const id = requireString(BROKER_ID, row.trade_id, 'execution.trade_id');
      const tradeDate = isoFromUnix(row.trade_done_at, 's');
      if (tradeDate === null) continue;
      const side = (optionalString(row.side) ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
      const quantity = absDecimal(optionalDecimalValue(row.quantity) ?? '0');
      const price = optionalDecimalValue(row.price);
      const gross = price === null ? null : multiplyDecimals(price, quantity);
      output.push({
        id: `longbridge-exec-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type: side,
        status: 'settled',
        symbol: optionalString(row.symbol),
        name: optionalString(row.symbol),
        currency: 'USD',
        quantity,
        price,
        costBasis: null,
        amount: gross === null ? null : side === 'sell' ? absDecimal(gross) : subtractDecimals('0', absDecimal(gross)),
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Longbridge ${side} ${quantity} ${optionalString(row.symbol) ?? ''}`.trim(),
        fieldNotes: notes({
          currency: 'Execution history does not include a currency; USD is used as the default.',
          costBasis: 'Longbridge executions do not report cost basis.',
          amount: 'Derived as price times quantity, signed by side.',
          fee: 'Longbridge executions do not report a fee.',
          settlementDate: 'Longbridge executions do not report a settlement date.',
        }),
      });
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async getOrders(): Promise<never[]> {
    return [];
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Longbridge OAuth grants are revoked in the Longbridge account.
  }
}
