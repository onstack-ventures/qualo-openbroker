import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { CoinCatchConnector } from '../src/connectors/coincatch/index.js';
import { FmfwConnector } from '../src/connectors/fmfw/index.js';
import { YoBitConnector } from '../src/connectors/yobit/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const USER = 'user-1';

test('batch 23 cex connectors expose read-only metadata', () => {
  const expected = [
    [new CoinCatchConnector(), 'COINCATCH', 'assets/icons/COINCATCH.svg'],
    [new FmfwConnector(), 'FMFW', 'assets/icons/FMFW.svg'],
    [new YoBitConnector(), 'YOBIT', 'assets/icons/YOBIT.svg'],
  ] as const;
  for (const [connector, id, icon] of expected) {
    assert.equal(connector.metadata.id, id);
    assert.equal(connector.metadata.version, '1.0.0');
    assert.equal(connector.metadata.authType, 'credentials');
    assert.deepEqual(connector.metadata.capabilities, { read: true, write: false });
    assert.ok(connector.metadata.documentationUrl?.startsWith('https://'));
    assert.equal(connector.metadata.icon, icon);
  }
});

test('connect rejects missing credentials and oauth for all three', async () => {
  const http = new MockHttpClient(() => jsonBody({}, 500));
  for (const connector of [new CoinCatchConnector(), new FmfwConnector(), new YoBitConnector()]) {
    await assert.rejects(
      connector.connect({ auth: { type: 'credentials', credentials: {} }, http, clock, userId: USER }),
      /credentials require/,
    );
    await assert.rejects(
      connector.connect({ auth: { type: 'oauth', stage: 'begin' }, http, clock, userId: USER }),
      /API key/,
    );
  }
  assert.equal(http.requests.length, 0);
});

test('COINCATCH signs timestamp+method+path+body and reads assets and bills', async () => {
  const connector = new CoinCatchConnector();
  const credentials: Credentials = { apiKey: 'cc-key', apiSecret: 'cc-secret', passphrase: 'cc-pass' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['ACCESS-KEY'], 'cc-key');
    assert.equal(request.headers?.['ACCESS-PASSPHRASE'], 'cc-pass');
    const timestamp = request.headers?.['ACCESS-TIMESTAMP'];
    assert.equal(timestamp, String(clock().getTime()));
    const body = typeof request.body === 'string' ? request.body : '';
    const expected = createHmac('sha256', 'cc-secret')
      .update(`${timestamp}${request.method ?? 'GET'}${url.pathname}${body}`)
      .digest('base64');
    assert.equal(request.headers?.['ACCESS-SIGN'], expected);
    if (url.pathname === '/api/spot/v1/account/assets') {
      return jsonBody({
        code: '00000',
        message: 'success',
        data: [
          { coinId: '2', coinName: 'btc', available: '0.5', frozen: '0.1', lock: '0.05', uTime: '1797336000' },
          { coinId: '10012', coinName: 'usdt', available: '100', frozen: '0', lock: '0', uTime: '1797336000' },
          { coinId: '3', coinName: 'eth', available: '0', frozen: '0', lock: '0', uTime: '1797336000' },
        ],
      });
    }
    if (url.pathname === '/api/spot/v1/account/bills') {
      assert.equal(request.method, 'POST');
      assert.deepEqual(JSON.parse(body), { limit: '10' });
      return jsonBody({
        code: '00000',
        message: 'success',
        data: [
          { cTime: '1797249600', coinId: '2', coinName: 'btc', groupType: 'transaction', bizType: 'buy', quantity: '0.5', balance: '0', fees: '0.001', billId: '1291' },
          { cTime: '1797163200', coinId: '10012', coinName: 'usdt', groupType: 'deposit', bizType: 'deposit', quantity: '100', balance: '0', fees: '0', billId: '1290' },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  const connected = await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal(connected.status, 'connected');
  assert.deepEqual(await connector.listAccounts(context), [
    { id: 'coincatch-main', brokerId: 'COINCATCH', name: 'CoinCatch account', type: 'crypto', currency: 'USDT', isDemo: false, status: 'active' },
  ]);
  const balances = await connector.getBalances(context, 'coincatch-main');
  assert.equal(balances.length, 2);
  assert.equal(balances.find((b) => b.currency === 'BTC')?.cash, '0.65');
  assert.equal(balances.find((b) => b.currency === 'BTC')?.buyingPower, '0.5');
  const positions = await connector.getPositions(context, 'coincatch-main');
  assert.equal(positions.find((p) => p.symbol === 'BTC')?.quantity, '0.65');
  assert.equal(positions[0]?.side, 'long');
  const transactions = await connector.getTransactions(context, 'coincatch-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '0.5');
  assert.equal(transactions[0]?.fee, '0.001');
  assert.equal(transactions[1]?.type, 'deposit');
});

test('COINCATCH maps 401 and redacts secrets from broker messages', async () => {
  const connector = new CoinCatchConnector();
  const credentials: Credentials = { apiKey: 'cc-key-401', apiSecret: 'cc-secret-401', passphrase: 'cc-pass-401' };
  const http401 = new MockHttpClient(() => jsonBody({ msg: 'bad key cc-secret-401 cc-pass-401' }, 401));
  await assert.rejects(
    connector.connect({ auth: { type: 'credentials', credentials }, http: http401, clock, userId: USER }),
    (error: unknown) => {
      const text = JSON.stringify(error) + String((error as Error).message);
      assert.match(text, /AUTH_FAILED|rejected the credentials/);
      assert.ok(!text.includes('cc-secret-401'));
      assert.ok(!text.includes('cc-pass-401'));
      return true;
    },
  );
  const httpEnvelope = new MockHttpClient(() =>
    jsonBody({ code: '40001', msg: 'invalid sign cc-secret-401' }),
  );
  await assert.rejects(
    connector.getBalances({ http: httpEnvelope, credentials, clock, userId: USER }, 'coincatch-main'),
    (error: unknown) => {
      assert.ok(!String((error as Error).message).includes('cc-secret-401'));
      return true;
    },
  );
});

test('FMFW uses Basic auth and merges spot and wallet balances and trade history', async () => {
  const connector = new FmfwConnector();
  const credentials: Credentials = { apiKey: 'fm-key', apiSecret: 'fm-secret' };
  const expectedAuth = `Basic ${Buffer.from('fm-key:fm-secret', 'utf8').toString('base64')}`;
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, expectedAuth);
    if (url.pathname === '/api/3/spot/balance') {
      return jsonBody([
        { currency: 'ETH', available: '10', reserved: '0.56', reserved_margin: '0', cross_margin_reserved: '0' },
        { currency: 'BTC', available: '0.01', reserved: '0', reserved_margin: '0', cross_margin_reserved: '0' },
      ]);
    }
    if (url.pathname === '/api/3/wallet/balance') {
      return jsonBody([
        { currency: 'BTC', available: '0.00005821', reserved: '0.00001' },
        { currency: 'USDT', available: '0.01', reserved: '0' },
      ]);
    }
    if (url.pathname === '/api/3/spot/history/trade') {
      assert.equal(url.searchParams.get('limit'), '10');
      return jsonBody([
        { id: 9535486, order_id: 816088377, symbol: 'ETHBTC', side: 'sell', quantity: '0.061', price: '0.045487', fee: '0.000002775', timestamp: '2026-12-14T12:32:57.848Z', taker: true },
        { id: 9535437, order_id: 816088021, symbol: 'ETHBTC', side: 'buy', quantity: '0.038', price: '0.046', fee: '-0.000000174', timestamp: '2026-12-13T12:30:57.848Z', taker: true },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal((await connector.listAccounts(context))[0]?.id, 'fmfw-main');
  const balances = await connector.getBalances(context, 'fmfw-main');
  assert.equal(balances.find((b) => b.currency === 'ETH')?.cash, '10.56');
  assert.equal(balances.find((b) => b.currency === 'BTC')?.cash, '0.01006821');
  assert.equal(balances.find((b) => b.currency === 'BTC')?.buyingPower, '0.01005821');
  const positions = await connector.getPositions(context, 'fmfw-main');
  assert.equal(positions.find((p) => p.symbol === 'ETH')?.quantity, '10.56');
  const transactions = await connector.getTransactions(context, 'fmfw-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0]?.type, 'sell');
  assert.equal(transactions[0]?.amount, '0.002774707');
  assert.equal(transactions[1]?.type, 'buy');
  assert.equal(transactions[1]?.amount, '-0.001748');
  assert.equal(transactions[1]?.fee, '-0.000000174');
});

test('FMFW tolerates a missing Payment information right and maps 401 without leaking the secret', async () => {
  const connector = new FmfwConnector();
  const credentials: Credentials = { apiKey: 'fm-key-2', apiSecret: 'fm-secret-2' };
  const http = new MockHttpClient((_request, url) => {
    if (url.pathname === '/api/3/spot/balance') {
      return jsonBody([{ currency: 'BTC', available: '1', reserved: '0' }]);
    }
    if (url.pathname === '/api/3/wallet/balance') {
      return jsonBody({ error: { code: 403, message: 'forbidden fm-secret-2' } }, 403);
    }
    return jsonBody({}, 404);
  });
  const balances = await connector.getBalances({ http, credentials, clock, userId: USER }, 'fmfw-main');
  assert.equal(balances[0]?.cash, '1');
  assert.match(balances[0]?.fieldNotes?.cash ?? '', /Payment information/);

  const http401 = new MockHttpClient(() => jsonBody({ error: 'bad fm-secret-2' }, 401));
  await assert.rejects(
    connector.connect({ auth: { type: 'credentials', credentials }, http: http401, clock, userId: USER }),
    (error: unknown) => {
      const text = JSON.stringify(error) + String((error as Error).message);
      assert.ok(!text.includes('fm-secret-2'));
      assert.ok(!text.includes(Buffer.from('fm-key-2:fm-secret-2').toString('base64')));
      return true;
    },
  );
});

test('YOBIT signs the form body with HMAC-SHA512, increases nonce, reads info and history', async () => {
  const connector = new YoBitConnector();
  const credentials: Credentials = { apiKey: 'yb-key', apiSecret: 'yb-secret' };
  const nonces: number[] = [];
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.href, 'https://yobit.net/tapi/');
    assert.equal(request.method, 'POST');
    assert.equal(request.headers?.Key, 'yb-key');
    assert.equal(request.headers?.['content-type'], 'application/x-www-form-urlencoded');
    const body = String(request.body);
    const expected = createHmac('sha512', 'yb-secret').update(body).digest('hex');
    assert.equal(request.headers?.Sign, expected);
    const params = new URLSearchParams(body);
    const nonce = Number(params.get('nonce'));
    assert.ok(nonce >= Math.floor(clock().getTime() / 1000));
    assert.ok(nonce <= 2147483646);
    nonces.push(nonce);
    if (params.get('method') === 'getInfo') {
      return jsonBody({
        success: 1,
        return: {
          funds: { ltc: 22, btc: 0.5, ppc: 0 },
          funds_incl_orders: { ltc: 32, btc: 0.5, ppc: 0 },
          rights: { info: 1, trade: 0, withdraw: 0 },
          transaction_count: 0,
          open_orders: 0,
          server_time: 1797336000,
        },
      });
    }
    if (params.get('method') === 'TradeHistory') {
      assert.equal(params.get('count'), '10');
      assert.equal(params.get('order'), 'DESC');
      return jsonBody({
        success: 1,
        return: {
          '24523': { pair: 'ltc_btc', type: 'sell', amount: 11.4, rate: 0.145, order_id: 100025362, is_your_order: 1, timestamp: 1797249600 },
          '24522': { pair: 'ltc_btc', type: 'buy', amount: 2, rate: 0.1, order_id: 100025361, is_your_order: 0, timestamp: 1797163200 },
        },
      });
    }
    return jsonBody({ success: 0, error: 'unknown method' });
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal((await connector.listAccounts(context))[0]?.id, 'yobit-main');
  const balances = await connector.getBalances(context, 'yobit-main');
  assert.equal(balances.length, 2);
  assert.equal(balances.find((b) => b.currency === 'LTC')?.cash, '32');
  assert.equal(balances.find((b) => b.currency === 'LTC')?.buyingPower, '22');
  const positions = await connector.getPositions(context, 'yobit-main');
  assert.equal(positions.find((p) => p.symbol === 'LTC')?.quantity, '32');
  const transactions = await connector.getTransactions(context, 'yobit-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0]?.type, 'sell');
  assert.equal(transactions[0]?.symbol, 'LTC_BTC');
  assert.equal(transactions[0]?.currency, 'BTC');
  assert.equal(transactions[0]?.amount, '1.653');
  assert.equal(transactions[0]?.fee, null);
  assert.equal(transactions[1]?.amount, '-0.2');
  for (let i = 1; i < nonces.length; i += 1) {
    assert.ok((nonces[i] ?? 0) > (nonces[i - 1] ?? 0), 'nonce strictly increases');
  }
});

test('YOBIT rejects over-privileged and non-info keys', async () => {
  const connector = new YoBitConnector();
  const makeHttp = (rights: Record<string, number>) =>
    new MockHttpClient(() =>
      jsonBody({ success: 1, return: { funds: {}, funds_incl_orders: {}, rights, server_time: 1797336000 } }),
    );
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { apiKey: 'yb-trade', apiSecret: 's1' } },
      http: makeHttp({ info: 1, trade: 1, withdraw: 0 }),
      clock,
      userId: USER,
    }),
    /info-only key/,
  );
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { apiKey: 'yb-withdraw', apiSecret: 's2' } },
      http: makeHttp({ info: 1, trade: 0, withdraw: 1 }),
      clock,
      userId: USER,
    }),
    /info-only key/,
  );
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { apiKey: 'yb-noinfo', apiSecret: 's3' } },
      http: makeHttp({ info: 0, trade: 0, withdraw: 0 }),
      clock,
      userId: USER,
    }),
    /info privilege/,
  );
});

test('YOBIT maps 401 and success:0 errors without leaking the secret or signature', async () => {
  const connector = new YoBitConnector();
  const credentials: Credentials = { apiKey: 'yb-key-401', apiSecret: 'yb-secret-401' };
  const http401 = new MockHttpClient(() => jsonBody({ error: 'bad yb-secret-401' }, 401));
  await assert.rejects(
    connector.connect({ auth: { type: 'credentials', credentials }, http: http401, clock, userId: USER }),
    (error: unknown) => {
      const text = JSON.stringify(error) + String((error as Error).message);
      assert.ok(!text.includes('yb-secret-401'));
      return true;
    },
  );
  const httpEnvelope = new MockHttpClient((request) =>
    jsonBody({ success: 0, error: `invalid sign ${request.headers?.Sign} yb-secret-401` }),
  );
  await assert.rejects(
    connector.getBalances({ http: httpEnvelope, credentials, clock, userId: USER }, 'yobit-main'),
    (error: unknown) => {
      const message = String((error as Error).message);
      assert.ok(!message.includes('yb-secret-401'));
      assert.match(message, /\[redacted\]/);
      return true;
    },
  );
});
