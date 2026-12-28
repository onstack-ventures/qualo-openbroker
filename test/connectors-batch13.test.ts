import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  BiconomyConnector,
  BigoneConnector,
  LatokenConnector,
  StarlingConnector,
  UpbitIdConnector,
  UpbitSgConnector,
  UpbitThConnector,
  WeexConnector,
  createDefaultRegistry,
} from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const TS = '1797336000000';
const BATCH_IDS = ['LATOKEN', 'BICONOMY', 'BIGONE', 'WEEX', 'UPBIT_SG', 'UPBIT_ID', 'UPBIT_TH', 'STARLING'];

test('batch 13 connectors are registered read-only', () => {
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

test('LATOKEN connector signs with HMAC-SHA256 and reads balances and trades', async () => {
  const credentials: Credentials = { apiKey: 'lt-key', apiSecret: 'lt-secret' };
  const http = new MockHttpClient((request, url) => {
    if (url.pathname === '/v2/currency') {
      return jsonBody([
        { id: 'uuid-btc', tag: 'BTC' },
        { id: 'uuid-usdt', tag: 'USDT' },
        { id: 'uuid-doge', tag: 'DOGE' },
      ]);
    }
    const signed = `${url.pathname}${url.search.slice(1)}`;
    const expected = createHmac('sha256', 'lt-secret').update(`GET${signed}`).digest('hex');
    assert.equal(request.headers?.['X-LA-APIKEY'], 'lt-key');
    assert.equal(request.headers?.['X-LA-SIGNATURE'], expected);
    if (url.pathname === '/v2/auth/account') {
      assert.equal(url.search, '?zeros=false');
      return jsonBody([
        { status: 'ACCOUNT_STATUS_ACTIVE', type: 'ACCOUNT_TYPE_SPOT', currency: 'uuid-btc', available: '0.5', blocked: '0.1' },
        { status: 'ACCOUNT_STATUS_ACTIVE', type: 'ACCOUNT_TYPE_WALLET', currency: 'uuid-btc', available: '0.1', blocked: '0' },
        { status: 'ACCOUNT_STATUS_ACTIVE', type: 'ACCOUNT_TYPE_SPOT', currency: 'uuid-usdt', available: '1000', blocked: '0' },
        { status: 'ACCOUNT_STATUS_ACTIVE', type: 'ACCOUNT_TYPE_SPOT', currency: 'uuid-doge', available: '0', blocked: '0' },
      ]);
    }
    if (url.pathname === '/v2/auth/trade') {
      return jsonBody([
        {
          id: 't1',
          direction: 'TRADE_DIRECTION_BUY',
          baseCurrency: 'uuid-btc',
          quoteCurrency: 'uuid-usdt',
          price: '60000',
          quantity: '0.01',
          cost: '600',
          fee: '0.6',
          timestamp: 1796119200000,
        },
      ]);
    }
    throw new Error(`Unexpected LATOKEN URL: ${url.toString()}`);
  });
  const connector = new LatokenConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'latoken-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.7');
  assert.equal(balances[0]?.buyingPower, '0.6');
  assert.equal(balances[1]?.currency, 'USDT');
  const positions = await connector.getPositions(context, 'latoken-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  assert.equal(positions[0]?.quantity, '0.7');
  const transactions = await connector.getTransactions(context, 'latoken-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.symbol, 'BTC/USDT');
  assert.equal(transactions[0]?.amount, '-600');
  assert.equal(transactions[0]?.fee, '0.6');
  assert.equal(transactions[0]?.currency, 'USDT');
  assert.equal(transactions[0]?.tradeDate, '2026-12-01T10:00:00.000Z');
});

test('Biconomy connector signs sorted query payloads and reads assets and trades', async () => {
  const credentials: Credentials = { apiKey: 'bc-key', apiSecret: 'bc-secret', symbol: 'BTC_USDT' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-API-KEY'], 'bc-key');
    assert.equal(request.headers?.['X-API-TIMESTAMP'], TS);
    const params = new URLSearchParams(url.search);
    const sorted = [...params.keys()].sort().map((key) => `${key}=${params.get(key) ?? ''}`).join('&');
    const payload = sorted.length > 0 ? `${sorted}&timestamp=${TS}` : `timestamp=${TS}`;
    const expected = createHmac('sha256', 'bc-secret').update(payload).digest('hex');
    assert.equal(request.headers?.['X-API-SIGN'], expected);
    if (url.pathname === '/api/v3/account/assets') {
      return jsonBody({
        code: 0,
        message: 'Success',
        data: [
          { coin: 'BTC', available: '0.5', freeze: '0.1' },
          { coin: 'USDT', available: '1000', freeze: '0' },
          { coin: 'DOGE', available: '0', freeze: '0' },
        ],
      });
    }
    if (url.pathname === '/api/v3/trade/myTrades') {
      assert.equal(params.get('symbol'), 'BTC_USDT');
      return jsonBody({
        code: 0,
        message: 'Success',
        data: [
          {
            id: 25503,
            symbol: 'BTC_USDT',
            type: 'LIMIT',
            side: 'BUY',
            role: 'TAKER',
            price: '60000',
            amount: '0.01',
            total: '600',
            fee: '0.0001',
            orderId: 32730,
            time: 1796119200000,
          },
        ],
      });
    }
    throw new Error(`Unexpected Biconomy URL: ${url.toString()}`);
  });
  const connector = new BiconomyConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'biconomy-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.6');
  assert.equal(balances[0]?.buyingPower, '0.5');
  const positions = await connector.getPositions(context, 'biconomy-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  const transactions = await connector.getTransactions(context, 'biconomy-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.symbol, 'BTC_USDT');
  assert.equal(transactions[0]?.amount, '-600');
  assert.equal(transactions[0]?.fee, '0.0001');
  assert.equal(transactions[0]?.currency, 'USDT');
  assert.equal(transactions[0]?.tradeDate, '2026-12-01T10:00:00.000Z');
});

test('WEEX connector signs timestamp, method, path and query with base64 HMAC-SHA256', async () => {
  const credentials: Credentials = { apiKey: 'wx-key', apiSecret: 'wx-secret', passphrase: 'wx-pass', symbol: 'BTCUSDT' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['ACCESS-KEY'], 'wx-key');
    assert.equal(request.headers?.['ACCESS-PASSPHRASE'], 'wx-pass');
    assert.equal(request.headers?.['ACCESS-TIMESTAMP'], TS);
    const payload = `${TS}GET${url.pathname}${url.search}`;
    const expected = createHmac('sha256', 'wx-secret').update(payload).digest('base64');
    assert.equal(request.headers?.['ACCESS-SIGN'], expected);
    if (url.pathname === '/api/v3/account') {
      return jsonBody({
        accountType: 'SPOT',
        balances: [
          { asset: 'BTC', free: '0.5', locked: '0.1' },
          { asset: 'USDT', free: '1000', locked: '0' },
          { asset: 'DOGE', free: '0', locked: '0' },
        ],
      });
    }
    if (url.pathname === '/api/v3/myTrades') {
      assert.equal(url.searchParams.get('symbol'), 'BTCUSDT');
      return jsonBody([
        {
          symbol: 'BTCUSDT',
          id: 12345,
          orderId: 999,
          price: '60000',
          qty: '0.01',
          quoteQty: '600',
          commission: '0.0001',
          commissionAsset: 'BTC',
          time: 1796119200000,
          isBuyer: true,
        },
      ]);
    }
    throw new Error(`Unexpected WEEX URL: ${url.toString()}`);
  });
  const connector = new WeexConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'weex-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.6');
  const positions = await connector.getPositions(context, 'weex-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  const transactions = await connector.getTransactions(context, 'weex-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '-600');
  assert.equal(transactions[0]?.fee, '0.0001');
  assert.equal(transactions[0]?.currency, 'BTC');
  assert.equal(transactions[0]?.tradeDate, '2026-12-01T10:00:00.000Z');
});

test('BigONE connector uses per-request JWT and reads balances, transfers and trades', async () => {
  const credentials: Credentials = { apiKey: 'bo-key', apiSecret: 'bo-secret', symbol: 'BTC-USDT' };
  const http = new MockHttpClient((request, url) => {
    const auth = request.headers?.Authorization ?? '';
    assert.ok(auth.startsWith('Bearer '));
    const [header, payload, signature] = auth.slice(7).split('.');
    assert.ok(header && payload && signature);
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, string>;
    assert.equal(decoded.type, 'OpenAPIV2');
    assert.equal(decoded.sub, 'bo-key');
    assert.equal(decoded.nonce, '1797336000000000000');
    const expected = createHmac('sha256', 'bo-secret').update(`${header}.${payload}`).digest('base64url');
    assert.equal(signature, expected);
    if (url.pathname === '/api/v3/viewer/accounts') {
      return jsonBody({
        code: 0,
        data: [
          { asset_symbol: 'BTC', balance: '0.5', locked_balance: '0.1' },
          { asset_symbol: 'USDT', balance: '1000', locked_balance: '0' },
          { asset_symbol: 'DOGE', balance: '0', locked_balance: '0' },
        ],
      });
    }
    if (url.pathname === '/api/v3/viewer/deposits') {
      return jsonBody({
        code: 0,
        data: [{ id: 6, amount: '14.0', asset_symbol: 'BTC', state: 'COMPLETED', txid: 'abc', inserted_at: '2026-12-01T10:00:00.000Z' }],
      });
    }
    if (url.pathname === '/api/v3/viewer/withdrawals') {
      return jsonBody({
        code: 0,
        data: [{ id: 7, amount: '5.0', asset_symbol: 'ETH', state: 'PENDING', txid: '', inserted_at: '2026-12-02T10:00:00.000Z' }],
      });
    }
    if (url.pathname === '/api/v3/viewer/trades') {
      assert.equal(url.searchParams.get('asset_pair_name'), 'BTC-USDT');
      return jsonBody({
        code: 0,
        data: [
          {
            id: 10854280,
            asset_pair_name: 'BTC-USDT',
            price: '60000',
            amount: '0.01',
            taker_side: 'BID',
            side: 'BID',
            maker_fee: '0',
            taker_fee: '0.0001',
            inserted_at: '2026-12-03T10:00:00.000Z',
          },
        ],
      });
    }
    throw new Error(`Unexpected BigONE URL: ${url.toString()}`);
  });
  const connector = new BigoneConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'bigone-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.6');
  assert.equal(balances[0]?.buyingPower, '0.5');
  const positions = await connector.getPositions(context, 'bigone-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  const transactions = await connector.getTransactions(context, 'bigone-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions.length, 3);
  assert.equal(transactions[0]?.id, 'bigone-trade-10854280');
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '-600');
  assert.equal(transactions[0]?.fee, '0.0001');
  assert.equal(transactions[0]?.tradeDate, '2026-12-03T10:00:00.000Z');
  const withdrawal = transactions.find((tx) => tx.id === 'bigone-withdrawal-7');
  assert.equal(withdrawal?.type, 'withdrawal');
  assert.equal(withdrawal?.status, 'pending');
  assert.equal(withdrawal?.amount, '-5');
  const deposit = transactions.find((tx) => tx.id === 'bigone-deposit-6');
  assert.equal(deposit?.type, 'deposit');
  assert.equal(deposit?.status, 'settled');
  assert.equal(deposit?.amount, '14');
  const noSymbol = await connector.getTransactions({ userId: 'u', credentials: { apiKey: 'bo-key', apiSecret: 'bo-secret' }, http, clock }, 'bigone-main');
  assert.equal(noSymbol.length, 2);
});

test('Upbit regional connectors use their own hosts and endpoints', async () => {
  const cases = [
    { connector: new UpbitSgConnector(), id: 'UPBIT_SG', host: 'sg-api.upbit.com', accountId: 'upbitsg-main', market: 'SGD-BTC', prefix: 'upbit-sg-order-' },
    { connector: new UpbitIdConnector(), id: 'UPBIT_ID', host: 'api.upbit.co.id', accountId: 'upbitid-main', market: 'IDR-BTC', prefix: 'upbit-id-order-' },
    { connector: new UpbitThConnector(), id: 'UPBIT_TH', host: 'th-api.upbit.com', accountId: 'upbitth-main', market: 'THB-BTC', prefix: 'upbit-th-order-' },
  ];
  for (const item of cases) {
    const credentials: Credentials = { apiKey: 'up-key', apiSecret: 'up-secret' };
    const http = new MockHttpClient((request, url) => {
      assert.equal(url.hostname, item.host);
      assert.ok((request.headers?.Authorization ?? '').startsWith('Bearer '));
      if (url.pathname === '/v1/accounts') {
        return jsonBody([
          { currency: 'BTC', balance: '0.6', locked: '0.1', avg_buy_price: '0' },
          { currency: 'USDT', balance: '0', locked: '0', avg_buy_price: '0' },
        ]);
      }
      if (url.pathname === '/v1/orders') {
        return jsonBody([
          {
            uuid: 'o1',
            market: item.market,
            side: 'bid',
            executed_volume: '0.01',
            price: '60000',
            executed_funds: '600',
            paid_fee: '0.6',
            created_at: '2026-12-01T10:00:00.000Z',
          },
        ]);
      }
      throw new Error(`Unexpected ${item.id} URL: ${url.toString()}`);
    });
    await item.connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
    const context = { userId: 'u', credentials, http, clock };
    const accounts = await item.connector.listAccounts(context);
    assert.equal(accounts[0]?.id, item.accountId);
    const balances = await item.connector.getBalances(context, item.accountId);
    assert.equal(balances.length, 1);
    assert.equal(balances[0]?.currency, 'BTC');
    assert.equal(balances[0]?.buyingPower, '0.5');
    const positions = await item.connector.getPositions(context, item.accountId);
    assert.equal(positions[0]?.symbol, 'BTC');
    const transactions = await item.connector.getTransactions(context, item.accountId, { from: '2026-01-01', limit: 10 });
    assert.equal(transactions.length, 1);
    assert.equal(transactions[0]?.id, `${item.prefix}o1`);
    assert.equal(transactions[0]?.type, 'buy');
    assert.equal(transactions[0]?.amount, '-600');
    assert.equal(transactions[0]?.fee, '0.6');
    assert.equal(transactions[0]?.currency, item.market.split('-')[0]);
  }
});

test('Starling Bank connector uses a bearer token and reads accounts, balance and feed items', async () => {
  const credentials: Credentials = { token: 'st-token' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, 'Bearer st-token');
    if (url.pathname === '/api/v2/accounts') {
      return jsonBody({
        accounts: [
          {
            accountUid: 'acc-1',
            accountType: 'PERSONAL',
            defaultCategory: 'cat-1',
            currency: 'GBP',
            createdAt: '2026-01-01T00:00:00.000Z',
            name: 'Personal',
          },
        ],
      });
    }
    if (url.pathname === '/api/v2/accounts/acc-1/balance') {
      return jsonBody({
        clearedBalance: { currency: 'GBP', minorUnits: 120000 },
        effectiveBalance: { currency: 'GBP', minorUnits: 123456 },
        pendingTransactions: { currency: 'GBP', minorUnits: -3456 },
        acceptedOverdraft: { currency: 'GBP', minorUnits: 0 },
        amount: { currency: 'GBP', minorUnits: 120000 },
      });
    }
    if (url.pathname === '/api/v2/feed/account/acc-1/category/cat-1/paginated-transactions') {
      assert.ok(url.searchParams.get('minTransactionTimestamp'));
      assert.ok(url.searchParams.get('maxTransactionTimestamp'));
      return jsonBody({
        feedItems: [
          {
            feedItemUid: 'f1',
            amount: { currency: 'GBP', minorUnits: 1500 },
            direction: 'IN',
            transactionTime: '2026-12-01T10:00:00.000Z',
            settlementTime: '2026-12-01T10:05:00.000Z',
            status: 'SETTLED',
            source: 'FASTER_PAYMENTS_IN',
            counterPartyName: 'ACME',
            reference: 'Salary',
          },
          {
            feedItemUid: 'f2',
            amount: { currency: 'GBP', minorUnits: 250 },
            direction: 'OUT',
            transactionTime: '2026-12-02T10:00:00.000Z',
            status: 'PENDING',
            source: 'MASTER_CARD',
            counterPartyName: 'Shop',
            reference: null,
            totalFeeAmount: { currency: 'GBP', minorUnits: 5 },
          },
        ],
      });
    }
    throw new Error(`Unexpected Starling URL: ${url.toString()}`);
  });
  const connector = new StarlingConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const accounts = await connector.listAccounts(context);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0]?.id, 'acc-1');
  assert.equal(accounts[0]?.name, 'Personal');
  assert.equal(accounts[0]?.currency, 'GBP');
  const balances = await connector.getBalances(context, 'acc-1');
  assert.equal(balances.length, 1);
  assert.equal(balances[0]?.currency, 'GBP');
  assert.equal(balances[0]?.cash, '1234.56');
  assert.equal(balances[0]?.buyingPower, '1234.56');
  assert.equal(balances[0]?.totalValue, '1200');
  const positions = await connector.getPositions(context, 'acc-1');
  assert.deepEqual(positions, []);
  const transactions = await connector.getTransactions(context, 'acc-1', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0]?.id, 'starling-f2');
  assert.equal(transactions[0]?.type, 'withdrawal');
  assert.equal(transactions[0]?.status, 'pending');
  assert.equal(transactions[0]?.amount, '-2.5');
  assert.equal(transactions[0]?.fee, '0.05');
  assert.equal(transactions[0]?.name, 'Shop');
  assert.equal(transactions[1]?.id, 'starling-f1');
  assert.equal(transactions[1]?.type, 'deposit');
  assert.equal(transactions[1]?.status, 'settled');
  assert.equal(transactions[1]?.amount, '15');
  assert.equal(transactions[1]?.settlementDate, '2026-12-01T10:05:00.000Z');
});
