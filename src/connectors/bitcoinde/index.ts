import { createHash, createHmac } from 'node:crypto';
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
  HttpClient,
  Position,
  Transaction,
  TransactionQuery,
  TransactionStatus,
} from '../../core/types.js';
import {
  asArray,
  inRange,
  normalizeLimit,
  normalizeMaxPages,
  notes,
  optionalDecimalValue,
  optionalIsoTimestamp,
  optionalString,
  parseQueryRange,
  requireString,
  sortTransactionsNewestFirst,
} from '../util.js';

const BROKER_ID = 'BITCOIN_DE';
const BASE_URL = 'https://api.bitcoin.de/v4';
const EMPTY_MD5 = createHash('md5').update('').digest('hex');

type BitcoinDeCredentials = { apiKey: string; apiSecret: string };

function normalizeCredentials(input: Credentials): BitcoinDeCredentials {
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const apiSecret = typeof input.apiSecret === 'string' ? input.apiSecret.trim() : '';
  if (apiKey.length === 0 || apiSecret.length === 0) {
    throw new OpenBrokerError('INVALID_INPUT', 'Bitcoin.de credentials require apiKey and apiSecret.', { brokerId: BROKER_ID });
  }
  return { apiKey, apiSecret };
}

function mapTradeStatus(value: unknown): TransactionStatus {
  const code = optionalString(value) ?? '';
  if (code === '1') return 'settled';
  if (code === '0' || code === '-1') return code === '0' ? 'pending' : 'cancelled';
  const num = Number(value);
  if (num === 1) return 'settled';
  if (num === 0) return 'pending';
  if (num === -1) return 'cancelled';
  return 'unknown';
}

function parsePair(pair: string): { symbol: string; base: string; quote: string } {
  const lower = pair.toLowerCase();
  for (const suffix of ['usdc', 'eur', 'btc']) {
    if (lower.length > suffix.length && lower.endsWith(suffix)) {
      const base = lower.slice(0, -suffix.length).toUpperCase();
      const quote = suffix.toUpperCase();
      return { symbol: `${base}/${quote}`, base, quote };
    }
  }
  return { symbol: pair.toUpperCase(), base: pair.toUpperCase(), quote: 'EUR' };
}

/** Bitcoin.de Trading API v4 connector, read only. API keys are created in the account settings with selectable permissions, including read-only account access. */
export class BitcoinDeConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Bitcoin.de',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://www.bitcoin.de/de/api/tapi/doc',
    icon: 'assets/icons/BITCOIN_DE.png',
  };

  private lastNonce = 0;

  private nextNonce(now: Date): string {
    this.lastNonce = Math.max(now.getTime(), this.lastNonce + 1);
    return String(this.lastNonce);
  }

  private async get<T>(
    http: HttpClient,
    credentials: BitcoinDeCredentials,
    path: string,
    query: Record<string, string> = {},
    now: Date = new Date(),
  ): Promise<T> {
    const url = new URL(`${BASE_URL}${path}`);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.append(key, value);
    }
    const fullUrl = url.toString();
    const nonce = this.nextNonce(now);
    const data = `GET#${fullUrl}#${credentials.apiKey}#${nonce}#${EMPTY_MD5}`;
    const signature = createHmac('sha256', credentials.apiSecret).update(data).digest('hex');
    const response = await requestJson<T>(
      http,
      {
        url: fullUrl,
        headers: {
          'X-API-KEY': credentials.apiKey,
          'X-API-NONCE': nonce,
          'X-API-SIGNATURE': signature,
        },
      },
      BROKER_ID,
      [credentials.apiKey, credentials.apiSecret, signature],
    );
    if (response !== null && typeof response === 'object') {
      const errors = (response as Record<string, unknown>).errors;
      if (Array.isArray(errors) && errors.length > 0) {
        const first = errors[0];
        const message =
          first !== null && typeof first === 'object'
            ? optionalString((first as Record<string, unknown>).message) ?? 'Bitcoin.de rejected the request.'
            : 'Bitcoin.de rejected the request.';
        throw new OpenBrokerError('BROKER_ERROR', message.slice(0, 300), {
          brokerId: BROKER_ID,
          details: { brokerCode: first !== null && typeof first === 'object' ? (first as Record<string, unknown>).code : undefined },
        });
      }
    }
    return response;
  }

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Bitcoin.de uses an API key and secret.', { brokerId: BROKER_ID });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    await this.get(request.http, credentials, '/account', {}, request.clock());
    return { status: 'connected', credentials: request.auth.credentials, accountCount: 1 };
  }

  async listAccounts(_context: ConnectorContext): Promise<Account[]> {
    return [
      { id: 'bitcoin-de-main', brokerId: BROKER_ID, name: 'Bitcoin.de account', type: 'crypto', currency: 'EUR', isDemo: false, status: 'active' },
    ];
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const response = await this.get<unknown>(context.http, credentials, '/account', {}, context.clock());
    const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
    const data = root.data !== null && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : {};
    const balances = data.balances !== null && typeof data.balances === 'object' ? (data.balances as Record<string, unknown>) : {};
    const now = context.clock().toISOString();
    const output: Balance[] = [];
    for (const [rawCurrency, rawRow] of Object.entries(balances)) {
      if (rawRow === null || typeof rawRow !== 'object') continue;
      const row = rawRow as Record<string, unknown>;
      const total = optionalDecimalValue(row.total_amount);
      const available = optionalDecimalValue(row.available_amount) ?? '0';
      const reserved = optionalDecimalValue(row.reserved_amount) ?? '0';
      const cash = total ?? addDecimals(available, reserved);
      if (cash === '0' && available === '0' && reserved === '0') continue;
      output.push({
        accountId,
        brokerId: BROKER_ID,
        currency: rawCurrency.toUpperCase(),
        cash,
        buyingPower: available,
        marketValue: null,
        totalValue: cash,
        updatedAt: now,
        fieldNotes: notes({
          cash: 'Reported total_amount, or available_amount plus reserved_amount when total_amount is missing.',
          buyingPower: 'Available amount only.',
          marketValue: 'Bitcoin.de spot balances do not include a market value.',
          totalValue: 'Equal to the total reported balance.',
        }),
      });
    }
    return output;
  }

  async getPositions(_context: ConnectorContext, _accountId: string): Promise<Position[]> {
    return [];
  }

  async getTransactions(
    context: ConnectorContext,
    accountId: string,
    query?: TransactionQuery,
  ): Promise<Transaction[]> {
    const credentials = normalizeCredentials(context.credentials);
    const range = parseQueryRange({ from: query?.from, to: query?.to });
    const limit = normalizeLimit(query?.limit, 100);
    const maxPages = normalizeMaxPages(query?.maxPages, 5);
    const baseQuery: Record<string, string> = {};
    if (range.fromMs !== null) baseQuery.date_start = new Date(range.fromMs).toISOString();
    if (range.toMs !== null) baseQuery.date_end = new Date(range.toMs).toISOString();

    const output: Transaction[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const response = await this.get<unknown>(
        context.http,
        credentials,
        '/trades',
        { ...baseQuery, page: String(page) },
        context.clock(),
      );
      const root = response !== null && typeof response === 'object' ? (response as Record<string, unknown>) : {};
      const rows = asArray(root.trades);
      for (const raw of rows) {
        if (raw === null || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const id = requireString(BROKER_ID, row.trade_id, 'trade.trade_id');
        const tradeDate = optionalIsoTimestamp(BROKER_ID, row.created_at, 'created_at');
        if (tradeDate === null) continue;
        const pair = parsePair(optionalString(row.trading_pair) ?? '');
        const side = (optionalString(row.type) ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
        const volume = optionalDecimalValue(row.volume_currency_to_pay);
        const amount = volume === null ? null : side === 'sell' ? volume : subtractDecimals('0', volume);
        const fee = optionalDecimalValue(row.fee_currency_to_pay) ?? optionalDecimalValue(row.fee_currency_to_trade);
        output.push({
          id: `bitcoin-de-${id}`,
          accountId,
          brokerId: BROKER_ID,
          type: side,
          status: mapTradeStatus(row.state),
          symbol: pair.symbol,
          name: null,
          currency: pair.quote,
          quantity: optionalDecimalValue(row.amount_currency_to_trade),
          price: optionalDecimalValue(row.price),
          costBasis: null,
          amount,
          fee,
          tradeDate,
          settlementDate: optionalIsoTimestamp(BROKER_ID, row.successfully_finished_at, 'successfully_finished_at'),
          description: `Bitcoin.de ${side} ${pair.symbol}`,
          fieldNotes: notes({
            name: 'Bitcoin.de trade rows do not include an asset name.',
            amount: 'Derived from volume_currency_to_pay; negative for buys and positive for sells.',
            costBasis: 'Bitcoin.de trades do not report a cost basis.',
            fee: 'fee_currency_to_pay when reported, otherwise fee_currency_to_trade.',
            settlementDate: 'successfully_finished_at when reported.',
          }),
        });
      }
      const pageInfo =
        root.page !== null && typeof root.page === 'object' ? (root.page as Record<string, unknown>) : {};
      const current = Number(pageInfo.current ?? page);
      const last = Number(pageInfo.last ?? page);
      if (rows.length === 0 || (Number.isFinite(current) && Number.isFinite(last) && current >= last)) break;
    }
    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Bitcoin.de API keys are blocked by the user under 'mein Bitcoin.de' -> 'Trading-API'.
  }
}
