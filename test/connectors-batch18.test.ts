import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import { BitcoinDeConnector, HibtConnector, LcxConnector, NonKycConnector, createDefaultRegistry } from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const TS = '1797336000000';
const USER = 'user-1';
const BATCH_IDS = ['HIBT', 'NONKYC', 'BITCOIN_DE', 'LCX'];
const ms = (iso: string): number => Date.parse(iso);

test('batch 18 connectors are registered read-only', () => {
  const registry = createDefaultRegistry();
  for (const id of BATCH_IDS) {
    const connector = registry.get(id);
    assert.ok(connector, `${id} is registered`);
    assert.equal(connector.metadata.id, id);
    assert.deepEqual(connector.metadata.capabilities, { read: true, write: false });
    assert.ok(connector.metadata.documentationUrl);
    assert.ok(connector.metadata.icon);
  }
});

test('HIBT signs form parameters with the timestamp and reads balances and bills', async () => {
  const connector = new HibtConnector();
  const credentials: Credentials = { apiKey: 'hibt-key', apiSecret: 'hibt-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.method, 'POST');
    assert.equal(request.headers?.['X-ACCESS-KEY'], 'hibt-key');
    assert.equal(request.headers?.['X-TIMESTAMP'], TS);
    const body = new URLSearchParams(String(request.body ?? ''));
    assert.equal(body.get('reqTime'), TS);
    const signed: Record<string, string> = { reqTime: TS, timestamp: TS };
    for (const [key, value] of body.entries()) {
      if (key !== 'reqTime') signed[key] = value;
    }
    const signString = Object.keys(signed).sort().map((key) => `${key}=${signed[key]}`).join('&');
    assert.equal(request.headers?.['X-SIGNATURE'], createHmac('sha256', 'hibt-secret').update(signString).digest('hex'));
    if (url.pathname === '/user-open-api/v1/account/balance') {
      return jsonBody({
        message: 'success',
        code: '0',
        data: [
          { coin: 'BTC', balance: 1, frozenBalance: 0.1 },
          { coin: 'USDT', balance: 100, frozenBalance: 0 },
        ],
      });
    }
    if (url.pathname === '/user-open-api/v1/account/bill') {
      assert.equal(body.get('startTime'), String(ms('2026-12-01T00:00:00.000Z')));
      assert.equal(body.get('endTime'), String(ms('2026-12-15T12:00:00.000Z')));
      if (body.get('coin') === 'BTC') {
        return jsonBody({
          message: 'success',
          code: '0',
          data: [
            { uid: 42, firstLevelBillType: 2, secondLevelBillType: 4, tradeType: 1, amount: 0.05, coinUnit: 'BTC', createTime: ms('2026-12-14T10:00:00.000Z') },
            { uid: 42, firstLevelBillType: 2, secondLevelBillType: 5, tradeType: 1, amount: 0.02, coinUnit: 'BTC', createTime: ms('2026-12-13T10:00:00.000Z') },
          ],
        });
      }
      return jsonBody({ message: 'success', code: '0', data: [] });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'hibt-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '1.1');
  assert.equal(btc?.buyingPower, '1');
  assert.equal(btc?.totalValue, '1.1');
  const usdt = balances.find((balance) => balance.currency === 'USDT');
  assert.equal(usdt?.cash, '100');
  const transactions = await connector.getTransactions(context, 'hibt-main', {
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-15T12:00:00.000Z',
    limit: 10,
  });
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.quantity, '0.05');
  assert.equal(transactions[0]?.amount, '0.05');
  assert.equal(transactions[0]?.currency, 'BTC');
  assert.equal(transactions[0]?.tradeDate, '2026-12-14T10:00:00.000Z');
  assert.equal(transactions[1]?.type, 'sell');
  assert.equal(transactions[1]?.amount, '-0.02');
});

test('NONKYC signs the full URL and reads balances, deposits, withdrawals and trades', async () => {
  const connector = new NonKycConnector();
  const credentials: Credentials = { apiKey: 'nk-key', apiSecret: 'nk-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-API-KEY'], 'nk-key');
    assert.equal(request.headers?.['X-API-NONCE'], TS);
    assert.equal(
      request.headers?.['X-API-SIGN'],
      createHmac('sha256', 'nk-secret').update(`nk-key${url.toString()}${''}${TS}`).digest('hex'),
    );
    if (url.pathname === '/api/v2/balances') {
      return jsonBody([
        { asset: 'BTC', name: 'Bitcoin', available: '1', pending: '0', held: '0.5' },
        { asset: 'USDT', name: 'Tether', available: '100', pending: '0', held: '0' },
      ]);
    }
    if (url.pathname === '/api/v2/getdeposits') {
      return jsonBody([
        { id: 'd1', ticker: 'BTC', childticker: 'BTC', quantity: '0.5', status: 'Posted', firstseenat: ms('2026-12-10T10:00:00.000Z'), postedat: ms('2026-12-10T11:00:00.000Z') },
      ]);
    }
    if (url.pathname === '/api/v2/getwithdrawals') {
      return jsonBody([
        { id: 'w1', ticker: 'USDT', childticker: 'TRX', quantity: '25', fee: '1', status: 'Confirmed', requestedat: ms('2026-12-11T10:00:00.000Z') },
      ]);
    }
    if (url.pathname === '/api/v2/account/trades') {
      return jsonBody([
        { id: 't1', market: { symbol: 'BTC/USDT' }, side: 'Buy', price: '30000', quantity: '0.01', fee: '0.00001', totalWithFee: '300', timestamp: ms('2026-12-12T10:00:00.000Z') },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'nonkyc-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '1.5');
  assert.equal(btc?.buyingPower, '1');
  assert.equal(btc?.totalValue, '1.5');
  const transactions = await connector.getTransactions(context, 'nonkyc-main', {
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-15T12:00:00.000Z',
    limit: 10,
  });
  assert.equal(transactions.length, 3);
  const trade = transactions.find((tx) => tx.type === 'buy');
  assert.equal(trade?.symbol, 'BTC/USDT');
  assert.equal(trade?.currency, 'USDT');
  assert.equal(trade?.quantity, '0.01');
  assert.equal(trade?.price, '30000');
  assert.equal(trade?.amount, '-300');
  assert.equal(trade?.fee, '0.00001');
  const deposit = transactions.find((tx) => tx.type === 'deposit');
  assert.equal(deposit?.status, 'settled');
  assert.equal(deposit?.amount, '0.5');
  const withdrawal = transactions.find((tx) => tx.type === 'withdrawal');
  assert.equal(withdrawal?.status, 'settled');
  assert.equal(withdrawal?.amount, '-25');
  assert.equal(withdrawal?.fee, '1');
});

test('BITCOIN_DE signs GET requests and reads balances and trades', async () => {
  const connector = new BitcoinDeConnector();
  const credentials: Credentials = { apiKey: 'btcde-key', apiSecret: 'btcde-secret' };
  const emptyMd5 = createHash('md5').update('').digest('hex');
  const http = new MockHttpClient((request, url) => {
    const nonce = request.headers?.['X-API-NONCE'];
    assert.ok(nonce);
    assert.equal(request.headers?.['X-API-KEY'], 'btcde-key');
    const data = `GET#${url.toString()}#btcde-key#${nonce}#${emptyMd5}`;
    assert.equal(request.headers?.['X-API-SIGNATURE'], createHmac('sha256', 'btcde-secret').update(data).digest('hex'));
    if (url.pathname === '/v4/account') {
      return jsonBody({
        data: {
          balances: {
            btc: { available_amount: '19', reserved_amount: '1.3', total_amount: '20.3' },
            eth: { available_amount: '0', reserved_amount: '0', total_amount: '0' },
          },
        },
        errors: [],
        credits: 9,
      });
    }
    if (url.pathname === '/v4/trades') {
      assert.equal(url.searchParams.get('page'), '1');
      assert.equal(url.searchParams.get('date_start'), '2026-12-01T00:00:00.000Z');
      assert.equal(url.searchParams.get('date_end'), '2026-12-15T12:00:00.000Z');
      return jsonBody({
        trades: [
          {
            trade_id: 'T1',
            trading_pair: 'btceur',
            type: 'buy',
            amount_currency_to_trade: '0.1',
            price: '250.55',
            volume_currency_to_pay: '25.055',
            fee_currency_to_pay: '0.01',
            fee_currency_to_trade: '0.00004',
            state: 1,
            created_at: '2026-12-14T10:00:00+02:00',
            successfully_finished_at: '2026-12-14T10:05:00+02:00',
          },
          {
            trade_id: 'T2',
            trading_pair: 'ethbtc',
            type: 'sell',
            amount_currency_to_trade: '1',
            price: '0.05',
            volume_currency_to_pay: '0.05',
            fee_currency_to_pay: '0.0001',
            state: 0,
            created_at: '2026-12-13T10:00:00+02:00',
          },
        ],
        page: { current: 1, last: 1 },
        errors: [],
        credits: 9,
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'bitcoin-de-main');
  assert.equal(balances.length, 1);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '20.3');
  assert.equal(balances[0]?.buyingPower, '19');
  assert.equal(balances[0]?.totalValue, '20.3');
  const transactions = await connector.getTransactions(context, 'bitcoin-de-main', {
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-15T12:00:00.000Z',
    limit: 10,
  });
  assert.equal(transactions.length, 2);
  const buy = transactions.find((tx) => tx.type === 'buy');
  assert.equal(buy?.symbol, 'BTC/EUR');
  assert.equal(buy?.currency, 'EUR');
  assert.equal(buy?.quantity, '0.1');
  assert.equal(buy?.price, '250.55');
  assert.equal(buy?.amount, '-25.055');
  assert.equal(buy?.fee, '0.01');
  assert.equal(buy?.status, 'settled');
  assert.equal(buy?.settlementDate, '2026-12-14T08:05:00.000Z');
  const sell = transactions.find((tx) => tx.type === 'sell');
  assert.equal(sell?.symbol, 'ETH/BTC');
  assert.equal(sell?.currency, 'BTC');
  assert.equal(sell?.amount, '0.05');
  assert.equal(sell?.status, 'pending');
});

test('LCX signs the request with HMAC-SHA256 base64 and reads balances and trade history', async () => {
  const connector = new LcxConnector();
  const credentials: Credentials = { apiKey: 'lcx-key', apiSecret: 'lcx-secret' };
  const sign = (path: string): string => createHmac('sha256', 'lcx-secret').update(`GET${path}{}`).digest('base64');
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.method ?? 'GET', 'GET');
    assert.equal(request.headers?.['x-access-key'], 'lcx-key');
    assert.equal(request.headers?.['x-access-timestamp'], TS);
    assert.equal(request.headers?.['x-access-sign'], sign(url.pathname));
    if (url.pathname === '/api/balances') {
      return jsonBody({
        data: [
          {
            balance: { freeBalance: 911.02768906, occupiedBalance: 100, totalBalance: 1011.02768906 },
            coin: 'LCX',
            equivalentUSDBalance: { freeBalance: 100, occupiedBalance: 11, totalBalance: 111 },
            fullName: 'LCX Token',
          },
          { balance: { freeBalance: 0, occupiedBalance: 0, totalBalance: 0 }, coin: 'ETH', fullName: 'Ethereum' },
        ],
        message: 'Wallets fetched successfully',
        status: 'success',
        totalBalance: { inBTC: 1, inUSD: 111 },
      });
    }
    if (url.pathname === '/api/uHistory') {
      assert.equal(url.searchParams.get('offset'), '1');
      assert.equal(url.searchParams.get('fromDate'), String(ms('2026-12-01T00:00:00.000Z')));
      assert.equal(url.searchParams.get('toDate'), String(ms('2026-12-15T12:00:00.000Z')));
      return jsonBody({
        data: [
          {
            Amount: 10,
            CreatedAt: 1797246000,
            Fee: 0.02,
            FeeCoin: 'LCX',
            Id: 'trade-1',
            OrderId: 'order-1',
            OrderType: 'LIMIT',
            Pair: 'LCX/EUR',
            Price: 2,
            Side: 'BUY',
            Status: 'CLOSED',
            UserId: 'user-1',
          },
        ],
        message: 'Successfully Api response',
        status: 'success',
        totalCount: 1,
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'lcx-main');
  assert.equal(balances.length, 1);
  assert.equal(balances[0]?.currency, 'LCX');
  assert.equal(balances[0]?.cash, '1011.02768906');
  assert.equal(balances[0]?.buyingPower, '911.02768906');
  assert.equal(balances[0]?.totalValue, '1011.02768906');
  const transactions = await connector.getTransactions(context, 'lcx-main', {
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-15T12:00:00.000Z',
    limit: 10,
  });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.status, 'settled');
  assert.equal(transactions[0]?.symbol, 'LCX/EUR');
  assert.equal(transactions[0]?.currency, 'EUR');
  assert.equal(transactions[0]?.quantity, '10');
  assert.equal(transactions[0]?.price, '2');
  assert.equal(transactions[0]?.amount, '-20');
  assert.equal(transactions[0]?.fee, '0.02');
  assert.equal(transactions[0]?.tradeDate, '2026-12-14T11:00:00.000Z');
});
