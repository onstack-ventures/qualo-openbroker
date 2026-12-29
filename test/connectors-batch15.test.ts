import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { FoxbitConnector, IndodaxConnector, WazirxConnector, createDefaultRegistry } from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const TS = '1797336000000';
const BATCH_IDS = ['WAZIRX', 'FOXBIT', 'INDODAX'];
const USER = 'user-1';

test('batch 15 connectors are registered read-only', () => {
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

test('WAZIRX signs the query string and reads funds, withdrawals and transfers', async () => {
  const connector = new WazirxConnector();
  const credentials: Credentials = { apiKey: 'wx-key', apiSecret: 'wx-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-Api-Key'], 'wx-key');
    const canonical = Array.from(url.searchParams.entries())
      .filter(([key]) => key !== 'signature')
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join('&');
    assert.equal(url.searchParams.get('signature'), createHmac('sha256', 'wx-secret').update(canonical).digest('hex'));
    assert.equal(url.searchParams.get('timestamp'), TS);
    if (url.pathname === '/sapi/v1/account') {
      return jsonBody({ accountType: 'default', canTrade: false, canWithdraw: false });
    }
    if (url.pathname === '/sapi/v2/funds') {
      return jsonBody({
        spot: [{ asset: 'btc', free: '1', locked: '0.5', reservedFee: '0' }],
        futures: [{ asset: 'btc', free: '0.25', locked: '0' }],
      });
    }
    if (url.pathname === '/sapi/v1/crypto/withdraws') {
      return jsonBody([
        {
          id: 'w1',
          amount: '0.1',
          transactionFee: '0.0001',
          coin: 'btc',
          network: 'BTC',
          status: 6,
          createdAt: '2026-12-15 10:00:00',
        },
      ]);
    }
    if (url.pathname === '/sapi/v1/asset/transfer') {
      if (url.searchParams.get('type') === 'MAIN_TO_FUTURE') {
        return jsonBody({
          total: 1,
          rows: [{ asset: 'INR', amount: '500', type: 'MAIN_TO_FUTURE', status: 'CONFIRMED', id: 9000123, timestamp: Number(TS) }],
        });
      }
      return jsonBody({ total: 0, rows: [] });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'wazirx-main');
  assert.equal(balances.length, 1);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '1.75');
  assert.equal(balances[0]?.buyingPower, '1.25');
  const transactions = await connector.getTransactions(context, 'wazirx-main');
  assert.equal(transactions.length, 2);
  const withdrawal = transactions.find((tx) => tx.type === 'withdrawal');
  const transfer = transactions.find((tx) => tx.type === 'transfer');
  assert.equal(withdrawal?.amount, '-0.1');
  assert.equal(withdrawal?.fee, '0.0001');
  assert.equal(withdrawal?.status, 'settled');
  assert.equal(transfer?.amount, '-500');
  assert.equal(transfer?.currency, 'INR');
});

test('FOXBIT signs timestamp, method, path and raw query and reads accounts and movements', async () => {
  const connector = new FoxbitConnector();
  const credentials: Credentials = { apiKey: 'fb-key', apiSecret: 'fb-secret', currency: 'btc' };
  const http = new MockHttpClient((request, url) => {
    const timestamp = String(request.headers?.['X-FB-ACCESS-TIMESTAMP']);
    assert.equal(timestamp, TS);
    assert.equal(request.headers?.['X-FB-ACCESS-KEY'], 'fb-key');
    const rawQuery = Array.from(url.searchParams.entries())
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
    const prehash = `${timestamp}GET${url.pathname}${rawQuery}`;
    assert.equal(request.headers?.['X-FB-ACCESS-SIGNATURE'], createHmac('sha256', 'fb-secret').update(prehash).digest('hex'));
    if (url.pathname === '/rest/v3/accounts') {
      return jsonBody({
        data: [
          { currency_symbol: 'btc', balance: '2', balance_available: '1.5', balance_locked: '0.5' },
          { currency_symbol: 'brl', balance: '100', balance_available: '100', balance_locked: '0' },
        ],
      });
    }
    if (url.pathname === '/rest/v3/accounts/btc/transactions') {
      assert.equal(url.searchParams.get('page_size'), '100');
      return jsonBody({
        data: [
          {
            uuid: 'tx1',
            amount: '0.5',
            balance: '2',
            created_at: '2026-12-15T10:00:00.000Z',
            currency_symbol: 'btc',
            fee: '0.0001',
            reason_type: 'DEPOSITING',
          },
          {
            uuid: 'tx2',
            amount: '0.1',
            balance: '1.9',
            created_at: '2026-12-15T09:00:00.000Z',
            currency_symbol: 'btc',
            fee: '0.0002',
            reason_type: 'WITHDRAWAL',
          },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'foxbit-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '2');
  assert.equal(btc?.buyingPower, '1.5');
  const transactions = await connector.getTransactions(context, 'foxbit-main');
  assert.equal(transactions.length, 2);
  const deposit = transactions.find((tx) => tx.type === 'deposit');
  const withdrawal = transactions.find((tx) => tx.type === 'withdrawal');
  assert.equal(deposit?.amount, '0.5');
  assert.equal(withdrawal?.amount, '-0.1');
  assert.equal(withdrawal?.fee, '0.0002');
});

test('INDODAX signs the query string and reads balances, deposits and withdrawals', async () => {
  const connector = new IndodaxConnector();
  const credentials: Credentials = { apiKey: 'id-key', apiSecret: 'id-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-APIKEY'], 'id-key');
    const queryString = url.search.slice(1);
    assert.equal(request.headers?.Sign, createHmac('sha256', 'id-secret').update(queryString).digest('hex'));
    assert.equal(url.searchParams.get('timestamp'), TS);
    if (url.pathname === '/api/v2/account') {
      return jsonBody({
        canTrade: false,
        balances: [
          { asset: 'btc', free: '1', locked: '0.2' },
          { asset: 'idr', free: '1000', locked: '0' },
        ],
      });
    }
    if (url.pathname === '/api/v2/capital/deposit/hisrec') {
      return jsonBody([
        { id: 'd1', amount: '0.5', coin: 'BTC', network: 'BTC', depositStatus: 'success', insertTime: '2026-12-15 10:00:00' },
      ]);
    }
    if (url.pathname === '/api/v2/capital/withdraw/history') {
      return jsonBody([
        {
          id: 'w1',
          amount: '0.1',
          transactionFee: '0.0001',
          coin: 'BTC',
          network: 'BTC',
          withdrawStatus: 'success',
          applyTime: '2026-12-15 09:00:00',
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'indodax-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '1.2');
  assert.equal(btc?.buyingPower, '1');
  const transactions = await connector.getTransactions(context, 'indodax-main');
  assert.equal(transactions.length, 2);
  const deposit = transactions.find((tx) => tx.type === 'deposit');
  const withdrawal = transactions.find((tx) => tx.type === 'withdrawal');
  assert.equal(deposit?.amount, '0.5');
  assert.equal(withdrawal?.amount, '-0.1');
  assert.equal(withdrawal?.fee, '0.0001');
});
