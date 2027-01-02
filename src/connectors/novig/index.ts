import { createHash, createPrivateKey, sign as cryptoSign } from 'node:crypto';
import { addDecimals, multiplyDecimals, subtractDecimals } from '../../core/decimal.js';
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

const BROKER_ID = 'NOVIG';
const BASE_URL = 'https://api.novig.com';

type NovigCredentials = { apiKeyId: string; privateKey: string };

function normalizeCredentials(input: Credentials): NovigCredentials {
  const apiKeyId = typeof input.apiKeyId === 'string' ? input.apiKeyId.trim() : '';
  const rawKey = typeof input.privateKey === 'string' ? input.privateKey : '';
  const privateKey = rawKey.includes('\\n') ? rawKey.replace(/\\n/g, '\n').trim() : rawKey.trim();
  if (apiKeyId.length === 0 || privateKey.length === 0) {
    throw new OpenBrokerError(
      'INVALID_INPUT',
      'Novig credentials require apiKeyId and privateKey (the PKCS#8 PEM of a management::read key).',
      { brokerId: BROKER_ID },
    );
  }
  return { apiKeyId, privateKey };
}

function loadPrivateKey(pem: string): ReturnType<typeof createPrivateKey> {
  let key: ReturnType<typeof createPrivateKey>;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw new OpenBrokerError('INVALID_INPUT', 'Novig privateKey is not a valid PKCS#8 PEM private key.', {
      brokerId: BROKER_ID,
    });
  }
  const isEd25519 = key.asymmetricKeyType === 'ed25519';
  const isP256 = key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1';
  if (!isEd25519 && !isP256) {
    throw new OpenBrokerError('INVALID_INPUT', 'Novig privateKey must be an Ed25519 or P-256 key.', {
      brokerId: BROKER_ID,
    });
  }
  return key;
}

/** Canonical query encoding: keep ALPHA DIGIT - . _ ~, percent-encode the rest (uppercase hex). */
function canonicalEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

function canonicalQuery(query: Record<string, string | number | undefined>): string {
  const pairs: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) pairs.push([canonicalEncode(key), canonicalEncode(String(value))]);
  }
  pairs.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  return pairs.map(([key, value]) => `${key}=${value}`).join('&');
}

async function novigGet<T>(
  http: ConnectorContext['http'],
  credentials: NovigCredentials,
  path: string,
  query: Record<string, string | number | undefined>,
  clock: () => Date,
): Promise<T> {
  const key = loadPrivateKey(credentials.privateKey);
  const timestamp = String(clock().getTime());
  const queryString = canonicalQuery(query);
  const bodyHash = createHash('sha256').update('').digest('hex');
  const canonical = ['NOVIG-V3', timestamp, 'GET', path, queryString, bodyHash].join('\n');
  const signature =
    key.asymmetricKeyType === 'ed25519'
      ? cryptoSign(null, Buffer.from(canonical, 'utf8'), key).toString('base64')
      : cryptoSign('sha256', Buffer.from(canonical, 'utf8'), { key, dsaEncoding: 'der' }).toString('base64');
  try {
    return await requestJson<T>(
      http,
      {
        url: `${BASE_URL}${path}${queryString.length > 0 ? `?${queryString}` : ''}`,
        headers: {
          'Novig-Key-Id': credentials.apiKeyId,
          'Novig-Timestamp': timestamp,
          'Novig-Signature': signature,
        },
      },
      BROKER_ID,
      [credentials.apiKeyId, credentials.privateKey, signature],
    );
  } catch (error) {
    if (error instanceof OpenBrokerError && error.details?.httpStatus === 451) {
      throw new OpenBrokerError(
        'PERMISSION_DENIED',
        'Novig refused the request on location checks (HTTP 451). Open the Novig app so your device geolocates in an allowed state, and avoid VPN/proxy/Tor egress.',
        { brokerId: BROKER_ID, details: error.details },
      );
    }
    throw error;
  }
}

type Row = Record<string, unknown>;

/** Personal reads return a bare body for a trading key, or an object keyed by wallet key id for a management key. */
function unwrapKeyed(raw: unknown, accountId: string): unknown {
  if (Array.isArray(raw)) return raw;
  if (raw !== null && typeof raw === 'object') {
    const record = raw as Row;
    if (accountId in record) return record[accountId];
    if ('items' in record) return raw;
  }
  return raw;
}

function parseDecimalParts(value: string): { int: bigint; scale: number } | null {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(value.trim());
  if (match === null) return null;
  const digits = `${match[2] ?? ''}${match[3] ?? ''}`.replace(/^0+(?=\d)/, '') || '0';
  return { int: (match[1] === '-' ? -1n : 1n) * BigInt(digits), scale: (match[3] ?? '').length };
}

/** Exact decimal division to a bounded scale (for cost-per-contract derivations). */
function divideDecimals(numerator: string, denominator: string, scale = 10): string | null {
  const a = parseDecimalParts(numerator);
  const b = parseDecimalParts(denominator);
  if (a === null || b === null || b.int === 0n) return null;
  const scaled = (a.int * 10n ** BigInt(b.scale + scale)) / (b.int * 10n ** BigInt(a.scale));
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction.length > 0 ? `.${fraction}` : ''}`;
}

async function fetchSubaccounts(
  http: ConnectorContext['http'],
  credentials: NovigCredentials,
  clock: () => Date,
): Promise<Row[]> {
  const raw = await novigGet<unknown>(http, credentials, '/v3/account/subaccounts', {}, clock);
  return (asArray(raw) as Row[]).filter((row) => row !== null && typeof row === 'object');
}

async function fetchPositionRows(
  context: ConnectorContext,
  credentials: NovigCredentials,
  accountId: string,
): Promise<Row[]> {
  const raw = await novigGet<unknown>(context.http, credentials, '/v3/portfolio/positions', {}, context.clock);
  const rows = unwrapKeyed(raw, accountId);
  return (asArray(rows) as Row[]).filter((row) => row !== null && typeof row === 'object');
}

/**
 * Novig connector, read only. Requires a management::read key (created with
 * POST /v3/keys signed by the management key); connect verifies the scope via
 * GET /v3/keys/{id} and rejects management/trading keys. Signed routes also run
 * Novig location checks and can answer 451.
 */
export class NovigConnector implements Connector {
  readonly metadata: ConnectorMetadata = {
    id: BROKER_ID,
    name: 'Novig',
    version: '1.0.0',
    authType: 'credentials',
    capabilities: { read: true, write: false },
    documentationUrl: 'https://docs.novig.com/api/api-keys',
    icon: 'assets/icons/NOVIG.svg',
  };

  async connect(request: ConnectRequest): Promise<ConnectResponse> {
    if (request.auth.type === 'oauth') {
      throw new OpenBrokerError('NOT_SUPPORTED', 'Novig uses a signed management::read API key.', {
        brokerId: BROKER_ID,
      });
    }
    const credentials = normalizeCredentials(request.auth.credentials);
    loadPrivateKey(credentials.privateKey);
    let keyRow: Row;
    try {
      keyRow = await novigGet<Row>(
        request.http,
        credentials,
        `/v3/keys/${encodeURIComponent(credentials.apiKeyId)}`,
        {},
        request.clock,
      );
    } catch (error) {
      if (error instanceof OpenBrokerError && error.code === 'PERMISSION_DENIED') {
        throw new OpenBrokerError(
          'INVALID_INPUT',
          'Novig key scope could not be verified as management::read. Create a management::read key with POST /v3/keys; do not supply a management or trading key.',
          { brokerId: BROKER_ID },
        );
      }
      throw error;
    }
    if (optionalString(keyRow.scope) !== 'management::read') {
      throw new OpenBrokerError(
        'INVALID_INPUT',
        'Novig key is not a read-only management::read key; refusing an over-privileged credential.',
        { brokerId: BROKER_ID },
      );
    }
    const subaccounts = await fetchSubaccounts(request.http, credentials, request.clock);
    return { status: 'connected', credentials, accountCount: subaccounts.length };
  }

  async listAccounts(context: ConnectorContext): Promise<Account[]> {
    const credentials = normalizeCredentials(context.credentials);
    const subaccounts = await fetchSubaccounts(context.http, credentials, context.clock);
    const output: Account[] = [];
    for (const row of subaccounts) {
      const keyId = optionalString(row.keyId);
      if (keyId === null) continue;
      output.push({
        id: keyId,
        brokerId: BROKER_ID,
        name: optionalString(row.label) ?? 'Novig subaccount',
        type: 'individual',
        currency: 'USD',
        isDemo: false,
        status: 'active',
      });
    }
    return output;
  }

  async getBalances(context: ConnectorContext, accountId: string): Promise<Balance[]> {
    const credentials = normalizeCredentials(context.credentials);
    const raw = await novigGet<Row>(
      context.http,
      credentials,
      `/v3/account/subaccounts/${encodeURIComponent(accountId)}/balance`,
      {},
      context.clock,
    );
    const cash = optionalDecimalValue(raw.balance) ?? '0';
    const positions = await fetchPositionRows(context, credentials, accountId);
    let marketValue: string | null = '0';
    for (const row of positions) {
      const qty = optionalDecimalValue(row.qty);
      const last = optionalDecimalValue(row.last);
      if (qty === null || qty === '0') continue;
      if (last === null) {
        marketValue = null;
        break;
      }
      // One contract pays 1 cent; last is a probability, so value = qty × last × $0.01.
      marketValue = addDecimals(marketValue as string, multiplyDecimals(multiplyDecimals(qty, last), '0.01'));
    }
    return [
      {
        accountId,
        brokerId: BROKER_ID,
        currency: 'USD',
        cash,
        buyingPower: cash,
        marketValue,
        totalValue: marketValue === null ? null : addDecimals(cash, marketValue),
        updatedAt: context.clock().toISOString(),
        fieldNotes: notes({
          cash: 'Reported subaccount balance (dollars).',
          buyingPower: 'Equal to the subaccount balance.',
          marketValue:
            marketValue === null
              ? 'A held outcome has no last trade price, so position value cannot be derived.'
              : 'Derived from open positions at last trade price (qty × last × $0.01; one contract pays 1 cent).',
          totalValue: marketValue === null ? 'Position value unavailable.' : 'Derived as balance plus position value.',
        }),
      },
    ];
  }

  async getPositions(context: ConnectorContext, accountId: string): Promise<Position[]> {
    const credentials = normalizeCredentials(context.credentials);
    const rows = await fetchPositionRows(context, credentials, accountId);
    const now = context.clock().toISOString();
    const output: Position[] = [];
    for (const row of rows) {
      const outcomeId = optionalString(row.outcomeId);
      const qty = optionalDecimalValue(row.qty);
      if (outcomeId === null || qty === null || qty === '0') continue;
      const cost = optionalDecimalValue(row.cost);
      const last = optionalDecimalValue(row.last);
      const price = last === null ? null : multiplyDecimals(last, '0.01');
      const marketValue = price === null ? null : multiplyDecimals(qty, price);
      output.push({
        id: `novig-${accountId}-${outcomeId}`,
        accountId,
        brokerId: BROKER_ID,
        symbol: outcomeId,
        name: null,
        assetClass: 'other',
        currency: 'USD',
        quantity: qty,
        side: 'long',
        price,
        averagePrice: cost === null ? null : divideDecimals(cost, qty),
        costBasis: cost,
        marketValue,
        unrealizedPnl: marketValue === null || cost === null ? null : subtractDecimals(marketValue, cost),
        asOf: now,
        fieldNotes: notes({
          name: 'Novig positions are identified by outcome id; market names come from the catalog.',
          price:
            last === null
              ? 'No last trade on this outcome yet.'
              : 'Derived as last (probability) × $0.01; one contract pays 1 cent.',
          averagePrice: cost === null ? 'Novig did not report cost.' : 'Derived as cost / qty (dollars per contract).',
          costBasis: 'Reported cost (net dollars paid).',
          marketValue: marketValue === null ? 'No last trade price.' : 'Derived as qty × price.',
          unrealizedPnl:
            marketValue === null || cost === null ? 'Position value or cost unavailable.' : 'Derived as market value minus cost.',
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

    const fillsRaw = await novigGet<unknown>(
      context.http,
      credentials,
      '/v3/portfolio/fills',
      {
        limit: Math.min(limit, 5000),
        startsAfter: range.fromMs === null ? undefined : range.fromMs - 1,
        startsBefore: range.toMs === null ? undefined : range.toMs + 1,
      },
      context.clock,
    );
    const fillsPage = unwrapKeyed(fillsRaw, accountId) as Row;
    for (const row of asArray(fillsPage?.items) as Row[]) {
      if (row === null || typeof row !== 'object') continue;
      const fillId = optionalString(row.fillId);
      const outcomeId = optionalString(row.outcomeId);
      const tradeDate = isoFromUnix(row.ts, 'ms');
      if (fillId === null || outcomeId === null || tradeDate === null) continue;
      const qty = optionalDecimalValue(row.qty);
      const cost = optionalDecimalValue(row.cost);
      output.push({
        id: `novig-fill-${fillId}`,
        accountId,
        brokerId: BROKER_ID,
        type: 'buy',
        status: 'settled',
        symbol: outcomeId,
        name: null,
        currency: 'USD',
        quantity: qty,
        price: cost === null || qty === null ? null : divideDecimals(cost, qty),
        costBasis: null,
        amount: cost === null ? null : subtractDecimals('0', cost),
        fee: optionalDecimalValue(row.fee),
        tradeDate,
        settlementDate: null,
        description: 'Novig contract fill',
        fieldNotes: notes({
          name: 'Novig fills are identified by outcome id.',
          price: 'Derived as cost / qty (dollars per contract; one contract pays 1 cent).',
          costBasis: 'Novig fills do not report cost basis.',
          amount: 'Negative reported cost (dollars paid for the contracts).',
          fee: 'Reported fee when charged.',
          settlementDate: 'Novig fills report no settlement date; settlement appears in the ledger.',
        }),
      });
    }

    const ledgerRaw = await novigGet<Row>(
      context.http,
      credentials,
      `/v3/account/subaccounts/${encodeURIComponent(accountId)}/transactions`,
      {
        limit: Math.min(limit, 5000),
        startsAfter: range.fromMs === null ? undefined : range.fromMs - 1,
        startsBefore: range.toMs === null ? undefined : range.toMs + 1,
      },
      context.clock,
    );
    for (const row of asArray(ledgerRaw.items) as Row[]) {
      if (row === null || typeof row !== 'object') continue;
      const kind = (optionalString(row.kind) ?? '').toUpperCase();
      // FILL/FEE ledger rows duplicate the fills above (fee is on the fill).
      if (kind === 'FILL' || kind === 'FEE' || kind.length === 0) continue;
      const amount = optionalDecimalValue(row.amount);
      const tradeDate =
        isoFromUnix(row.ts, 'ms') ??
        isoFromUnix(row.timestamp, 'ms') ??
        (typeof row.createdAt === 'string' ? row.createdAt : null);
      if (amount === null || tradeDate === null) continue;
      let type: TransactionType = 'other';
      if (kind === 'DEPOSIT') type = 'deposit';
      else if (kind === 'WITHDRAWAL') type = 'withdrawal';
      else if (kind === 'TRANSFER_IN' || kind === 'TRANSFER_OUT') type = 'transfer';
      const id = optionalString(row.id) ?? optionalString(row.transactionId) ?? `${kind}-${tradeDate}-${amount}`;
      output.push({
        id: `novig-ledger-${id}`,
        accountId,
        brokerId: BROKER_ID,
        type,
        status: 'settled',
        symbol: optionalString(row.ref),
        name: null,
        currency: 'USD',
        quantity: null,
        price: null,
        costBasis: null,
        amount,
        fee: null,
        tradeDate,
        settlementDate: null,
        description: `Novig ${kind.toLowerCase().replace(/_/g, ' ')}`,
        fieldNotes: notes({
          symbol: 'Ledger ref when present (for example the settled instrument); otherwise none.',
          quantity: 'Ledger rows report a cash amount, not a quantity.',
          price: 'Ledger rows have no price.',
          costBasis: 'Ledger rows do not report cost basis.',
          amount: 'Reported signed dollar amount (negative leaves the balance).',
          fee: 'Fees are reported on fills, not on this ledger row.',
          settlementDate: 'Ledger rows report no settlement date.',
        }),
      });
    }

    return sortTransactionsNewestFirst(output.filter((tx) => inRange(tx.tradeDate, range))).slice(0, limit);
  }

  async disconnect(_context: ConnectorContext): Promise<void> {
    // Novig keys are revoked by the user (DELETE /v3/keys/{id} or Profile settings).
  }
}
