import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  BingxConnector,
  BitoasisConnector,
  BittradeConnector,
  CoinsphConnector,
  CoinwConnector,
  createDefaultRegistry,
  HotcoinConnector,
} from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const TS = '1797336000000';
const BATCH_IDS = ['BITTRADE', 'COINSPH', 'BITOASIS', 'HOTCOIN', 'COINW', 'BINGX'];

function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

test('batch 12 connectors are registered read-only', () => {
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

test('BitTrade connector signs Huobi-style queries and reads accounts, balances and trades', async () => {
  const credentials: Credentials = { apiKey: 'bt-key', apiSecret: 'bt-secret', symbol: 'BTCJPY' };
  const http = new MockHttpClient((_request, url) => {
    const signature = url.searchParams.get('Signature');
    assert.ok(signature);
    const params = new URLSearchParams(url.search);
    params.delete('Signature');
    const sorted = [...params.keys()].sort().map((key) => `${rfc3986(key)}=${rfc3986(params.get(key) ?? '')}`).join('&');
    const expected = createHmac('sha256', 'bt-secret')
      .update(`GET\napi-cloud.bittrade.co.jp\n${url.pathname}\n${sorted}`)
      .digest('base64');
    assert.equal(signature, expected);
    assert.equal(url.searchParams.get('AccessKeyId'), 'bt-key');
    assert.equal(url.searchParams.get('Timestamp'), '2026-12-15T12:00:00');
    if (url.pathname === '/v1/account/accounts') {
      return jsonBody({ status: 'ok', data: [{ id: 100009, type: 'spot', state: 'working', 'user-id': 1000 }] });
    }
    if (url.pathname === '/v1/account/accounts/100009/balance') {
      return jsonBody({
        status: 'ok',
        data: {
          id: 100009,
          type: 'spot',
          list: [
            { currency: 'jpy', type: 'trade', balance: '500000' },
            { currency: 'jpy', type: 'frozen', balance: '1000' },
            { currency: 'btc', type: 'trade', balance: '0.5' },
            { currency: 'btc', type: 'frozen', balance: '0.1' },
            { currency: 'doge', type: 'trade', balance: '0' },
          ],
        },
      });
    }
    if (url.pathname === '/v1/order/matchresults') {
      assert.equal(url.searchParams.get('symbol'), 'btcjpy');
      return jsonBody({
        status: 'ok',
        data: [
          {
            id: 1,
            symbol: 'btcjpy',
            type: 'buy-limit',
            price: '10000000',
            'filled-amount': '0.01',
            'filled-fees': '0.00001',
            'fee-currency': 'btc',
            'created-at': 1796119200000,
          },
        ],
      });
    }
    throw new Error(`Unexpected BitTrade URL: ${url.toString()}`);
  });
  const connector = new BittradeConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'bittrade-spot');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'JPY');
  assert.equal(balances[0]?.cash, '501000');
  assert.equal(balances[0]?.buyingPower, '500000');
  assert.equal(balances[1]?.currency, 'BTC');
  assert.equal(balances[1]?.cash, '0.6');
  const positions = await connector.getPositions(context, 'bittrade-spot');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  assert.equal(positions[0]?.quantity, '0.6');
  const transactions = await connector.getTransactions(context, 'bittrade-spot', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.symbol, 'BTCJPY');
  assert.equal(transactions[0]?.quantity, '0.01');
  assert.equal(transactions[0]?.amount, '-100000');
  assert.equal(transactions[0]?.fee, '0.00001');
  assert.equal(transactions[0]?.currency, 'BTC');
  assert.equal(transactions[0]?.tradeDate, '2026-12-01T10:00:00.000Z');
  const noSymbol = await connector.getTransactions({ userId: 'u', credentials: { apiKey: 'bt-key', apiSecret: 'bt-secret' }, http, clock }, 'bittrade-spot');
  assert.deepEqual(noSymbol, []);
});

test('Coins.ph connector signs query strings and reads balances and transaction history', async () => {
  const credentials: Credentials = { apiKey: 'cp-key', apiSecret: 'cp-secret', token: 'BTC' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-COINS-APIKEY'], 'cp-key');
    const signature = url.searchParams.get('signature');
    assert.ok(signature);
    const signedPart = url.search
      .slice(1)
      .split('&')
      .filter((part) => !part.startsWith('signature='))
      .join('&');
    const expected = createHmac('sha256', 'cp-secret').update(signedPart).digest('hex');
    assert.equal(signature, expected);
    assert.equal(url.searchParams.get('timestamp'), TS);
    if (url.pathname === '/openapi/v1/account') {
      return jsonBody({
        accountType: 'SPOT',
        token: 'PHP',
        balances: [
          { asset: 'BTC', free: '0.5', locked: '0.1' },
          { asset: 'PHP', free: '10000', locked: '0' },
          { asset: 'DOGE', free: '0', locked: '0' },
        ],
      });
    }
    if (url.pathname === '/openapi/v1/asset/transaction/history') {
      assert.equal(url.searchParams.get('tokenId'), 'BTC');
      return jsonBody({
        transfers: [
          { txId: 'tx-1', bizSubject: 'CHAIN_DEPOSIT', tokenId: 'BTC', status: 'success', changed: '0.05', time: '1796119200000' },
          { txId: 'tx-2', bizSubject: 'CHAIN_WITHDRAWAL', tokenId: 'BTC', status: 'pending', changed: '-0.01', time: '1796205600000' },
        ],
      });
    }
    throw new Error(`Unexpected Coins.ph URL: ${url.toString()}`);
  });
  const connector = new CoinsphConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'coinsph-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.6');
  assert.equal(balances[0]?.buyingPower, '0.5');
  const positions = await connector.getPositions(context, 'coinsph-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  assert.equal(positions[0]?.quantity, '0.6');
  const transactions = await connector.getTransactions(context, 'coinsph-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions.length, 2);
  const deposit = transactions.find((tx) => tx.id === 'coinsph-tx-1');
  assert.equal(deposit?.type, 'deposit');
  assert.equal(deposit?.status, 'settled');
  assert.equal(deposit?.amount, '0.05');
  assert.equal(deposit?.quantity, '0.05');
  const withdrawal = transactions.find((tx) => tx.id === 'coinsph-tx-2');
  assert.equal(withdrawal?.type, 'withdrawal');
  assert.equal(withdrawal?.status, 'pending');
  assert.equal(withdrawal?.amount, '-0.01');
  const noToken = await connector.getTransactions({ userId: 'u', credentials: { apiKey: 'cp-key', apiSecret: 'cp-secret' }, http, clock }, 'coinsph-main');
  assert.deepEqual(noToken, []);
});

test('BitOasis connector uses a bearer token and reads balances and fiat and coin history', async () => {
  const credentials: Credentials = { token: 'bo-token', currency: 'BTC' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, 'Bearer bo-token');
    if (url.pathname === '/v1/exchange/balances') {
      return jsonBody({ balances: { AED: '15.5', BTC: '0.2756' } });
    }
    if (url.pathname === '/v1/exchange/fiat-deposits') {
      return jsonBody({
        deposits: [
          { id: 1, code: 'AF6YPM', date_created: '2026-12-01T10:00:00+00:00', status: 'DONE', amount: { value: '100.0', currency: 'AED' }, fee: { value: '1.0', currency: 'AED' }, type: 'DEPOSIT_BY_WIRE' },
        ],
      });
    }
    if (url.pathname === '/v1/exchange/fiat-withdrawals') {
      return jsonBody({
        withdrawals: [
          { id: 2, date_created: '2026-12-02T10:00:00+00:00', status: 'PENDING', amount: { value: '50.0', currency: 'AED' }, fee: { value: '0.5', currency: 'AED' }, type: 'WITHDRAWAL_BY_WIRE' },
        ],
      });
    }
    if (url.pathname === '/v1/exchange/coin-deposits/BTC') {
      return jsonBody({
        deposits: [
          { id: 3, date_created: '2026-12-03T10:00:00+00:00', status: 'DONE', amount: { value: '0.05', currency: 'BTC' }, tx_hash: 'abc' },
        ],
      });
    }
    if (url.pathname === '/v1/exchange/coin-withdrawals/BTC') {
      return jsonBody({
        withdrawals: [
          { id: 4, date_created: '2026-12-04T10:00:00+00:00', status: 'PROCESSING', amount: { value: '0.01', currency: 'BTC' }, amount_fee: { value: '0.0001', currency: 'BTC' } },
        ],
      });
    }
    throw new Error(`Unexpected BitOasis URL: ${url.toString()}`);
  });
  const connector = new BitoasisConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'bitoasis-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'AED');
  assert.equal(balances[0]?.cash, '15.5');
  const positions = await connector.getPositions(context, 'bitoasis-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  assert.equal(positions[0]?.quantity, '0.2756');
  const transactions = await connector.getTransactions(context, 'bitoasis-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions.length, 4);
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-deposit-fiat-1')?.type, 'deposit');
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-deposit-fiat-1')?.status, 'settled');
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-deposit-fiat-1')?.amount, '100');
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-withdrawal-fiat-2')?.amount, '-50');
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-withdrawal-fiat-2')?.status, 'pending');
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-deposit-coin-3')?.currency, 'BTC');
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-deposit-coin-3')?.amount, '0.05');
  assert.equal(transactions.find((tx) => tx.id === 'bitoasis-withdrawal-coin-4')?.fee, '0.0001');
  const fiatOnly = await connector.getTransactions({ userId: 'u', credentials: { token: 'bo-token' }, http, clock }, 'bitoasis-main');
  assert.equal(fiatOnly.length, 2);
});

test('Hotcoin connector signs queries and reads balances and match results', async () => {
  const credentials: Credentials = { apiKey: 'hc-key', apiSecret: 'hc-secret', symbol: 'BTC_USDT' };
  const http = new MockHttpClient((_request, url) => {
    const signature = url.searchParams.get('Signature');
    assert.ok(signature);
    const params = new URLSearchParams(url.search);
    params.delete('Signature');
    const sorted = [...params.keys()].sort().map((key) => `${rfc3986(key)}=${rfc3986(params.get(key) ?? '')}`).join('&');
    const expected = createHmac('sha256', 'hc-secret')
      .update(`GET\napi.hotcoinfin.com\n${url.pathname}\n${sorted}`)
      .digest('base64');
    assert.equal(signature, expected);
    assert.equal(url.searchParams.get('AccessKeyId'), 'hc-key');
    assert.equal(url.searchParams.get('Timestamp'), '2026-12-15T12:00:00.000Z');
    if (url.pathname === '/v1/balance') {
      return jsonBody({
        code: 200,
        msg: 'success',
        time: 1796119200000,
        data: {
          wallet: [
            { symbol: 'BTC', total: 0.5, frozen: 0.1 },
            { symbol: 'USDT', total: 1000, frozen: 5 },
            { symbol: 'DOGE', total: 0, frozen: 0 },
          ],
        },
      });
    }
    if (url.pathname === '/v1/order/matchresults') {
      assert.equal(url.searchParams.get('symbol'), 'btc_usdt');
      return jsonBody({
        code: 200,
        msg: 'success',
        data: {
          entrustdetail: [
            { id: 1, orderId: 10, matchId: 20, createdAt: 1796119200000, filledAmount: '0.01', filledFees: '0.00001', price: '60000', type: '0', role: 'taker' },
          ],
        },
      });
    }
    throw new Error(`Unexpected Hotcoin URL: ${url.toString()}`);
  });
  const connector = new HotcoinConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'hotcoin-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.6');
  assert.equal(balances[0]?.buyingPower, '0.5');
  const positions = await connector.getPositions(context, 'hotcoin-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  const transactions = await connector.getTransactions(context, 'hotcoin-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.symbol, 'BTC_USDT');
  assert.equal(transactions[0]?.quantity, '0.01');
  assert.equal(transactions[0]?.amount, '-600');
  assert.equal(transactions[0]?.fee, '0.00001');
  assert.equal(transactions[0]?.tradeDate, '2026-12-01T10:00:00.000Z');
  const noSymbol = await connector.getTransactions({ userId: 'u', credentials: { apiKey: 'hc-key', apiSecret: 'hc-secret' }, http, clock }, 'hotcoin-main');
  assert.deepEqual(noSymbol, []);
});

test('CoinW connector signs sorted command payloads and reads balances and trade history', async () => {
  const credentials: Credentials = { apiKey: 'cw-key', apiSecret: 'cw-secret', symbol: 'BTC_USDT' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.method, 'POST');
    const sign = url.searchParams.get('sign');
    assert.ok(sign);
    const command = url.searchParams.get('command');
    assert.ok(command);
    const params = new URLSearchParams(url.search);
    params.delete('sign');
    params.delete('command');
    const pairs: Array<[string, string]> = [...params.entries(), ['command', command]];
    pairs.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    const payload = pairs.map(([key, value]) => `${key}=${value}`).join('&');
    const expected = createHmac('sha256', 'cw-secret').update(payload).digest('hex').toUpperCase();
    assert.equal(sign, expected);
    assert.equal(url.searchParams.get('api_key'), 'cw-key');
    assert.equal(url.searchParams.get('timestamp'), TS);
    assert.ok(url.searchParams.get('nonce'));
    if (command === 'returnBalances') {
      return jsonBody({ code: '200', data: { BTC: '0.5', USDT: '1000', DOGE: '0' }, msg: 'SUCCESS', success: true });
    }
    if (command === 'returnUTradeHistory') {
      assert.equal(url.searchParams.get('currencyPair'), 'BTC_USDT');
      return jsonBody({
        code: '200',
        data: [
          { tradeID: '1', type: 'buy', date: 1796119200000, success_count: '0.01', prize: '60000', fee: '0.6', status: '3' },
          { tradeID: '2', type: 'sell', date: 1796205600000, success_count: '0.02', prize: '61000', fee: '0.61', status: '2' },
        ],
      });
    }
    throw new Error(`Unexpected CoinW URL: ${url.toString()}`);
  });
  const connector = new CoinwConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'coinw-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.5');
  const positions = await connector.getPositions(context, 'coinw-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  const transactions = await connector.getTransactions(context, 'coinw-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions[0]?.id, 'coinw-2');
  assert.equal(transactions[0]?.type, 'sell');
  assert.equal(transactions[0]?.status, 'pending');
  assert.equal(transactions[0]?.amount, '1220');
  const buy = transactions.find((tx) => tx.id === 'coinw-1');
  assert.equal(buy?.type, 'buy');
  assert.equal(buy?.status, 'settled');
  assert.equal(buy?.quantity, '0.01');
  assert.equal(buy?.amount, '-600');
  assert.equal(buy?.fee, '0.6');
  assert.equal(buy?.tradeDate, '2026-12-01T10:00:00.000Z');
  const noPair = await connector.getTransactions({ userId: 'u', credentials: { apiKey: 'cw-key', apiSecret: 'cw-secret' }, http, clock }, 'coinw-main');
  assert.deepEqual(noPair, []);
});

test('BingX connector signs sorted query strings and reads balances and fills', async () => {
  const credentials: Credentials = { apiKey: 'bx-key', apiSecret: 'bx-secret', symbol: 'BTC-USDT' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-BX-APIKEY'], 'bx-key');
    const signature = url.searchParams.get('signature');
    assert.ok(signature);
    const params = new URLSearchParams(url.search);
    params.delete('signature');
    const signed = [...params.keys()].sort().map((key) => `${key}=${params.get(key) ?? ''}`).join('&');
    const expected = createHmac('sha256', 'bx-secret').update(signed).digest('hex');
    assert.equal(signature, expected);
    assert.equal(url.searchParams.get('timestamp'), TS);
    if (url.pathname === '/openApi/spot/v1/account/balance') {
      return jsonBody({
        code: 0,
        msg: '',
        data: {
          balances: [
            { asset: 'BTC', free: '0.5', locked: '0.1' },
            { asset: 'USDT', free: '1000', locked: '0' },
            { asset: 'DOGE', free: '0', locked: '0' },
          ],
        },
      });
    }
    if (url.pathname === '/openApi/spot/v1/trade/myTrades') {
      assert.equal(url.searchParams.get('symbol'), 'BTC-USDT');
      return jsonBody({
        code: 0,
        msg: '',
        data: {
          fills: [
            {
              symbol: 'BTC-USDT',
              id: 36237072,
              orderId: 1674069326895775744,
              price: '60000',
              qty: '0.01',
              quoteQty: '600',
              commission: '-0.00001',
              commissionAsset: 'BTC',
              time: 1796119200000,
              isBuyer: true,
              isMaker: false,
            },
          ],
        },
      });
    }
    throw new Error(`Unexpected BingX URL: ${url.toString()}`);
  });
  const connector = new BingxConnector();
  await connector.connect({ userId: 'u', auth: { type: 'credentials', credentials }, http, clock });
  const context = { userId: 'u', credentials, http, clock };
  const balances = await connector.getBalances(context, 'bingx-main');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'BTC');
  assert.equal(balances[0]?.cash, '0.6');
  assert.equal(balances[0]?.buyingPower, '0.5');
  const positions = await connector.getPositions(context, 'bingx-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'BTC');
  const transactions = await connector.getTransactions(context, 'bingx-main', { from: '2026-01-01', limit: 10 });
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.symbol, 'BTC-USDT');
  assert.equal(transactions[0]?.quantity, '0.01');
  assert.equal(transactions[0]?.amount, '-600');
  assert.equal(transactions[0]?.fee, '0.00001');
  assert.equal(transactions[0]?.currency, 'BTC');
  assert.equal(transactions[0]?.tradeDate, '2026-12-01T10:00:00.000Z');
  const noSymbol = await connector.getTransactions({ userId: 'u', credentials: { apiKey: 'bx-key', apiSecret: 'bx-secret' }, http, clock }, 'bingx-main');
  assert.deepEqual(noSymbol, []);
});
