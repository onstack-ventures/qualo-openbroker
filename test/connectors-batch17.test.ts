import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, verify } from 'node:crypto';
import { test } from 'node:test';
import { BinanceUsConnector, KalshiConnector, XboConnector, createDefaultRegistry } from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const TS = '1797336000000';
const USER = 'user-1';
const BATCH_IDS = ['BINANCE_US', 'XBO', 'KALSHI'];

test('batch 17 connectors are registered read-only', () => {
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

test('BINANCE_US signs the query string and reads balances, deposits and withdrawals', async () => {
  const connector = new BinanceUsConnector();
  const credentials: Credentials = { apiKey: 'bus-key', apiSecret: 'bus-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-MBX-APIKEY'], 'bus-key');
    const canonical = Array.from(url.searchParams.entries())
      .filter(([key]) => key !== 'signature')
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join('&');
    assert.equal(url.searchParams.get('signature'), createHmac('sha256', 'bus-secret').update(canonical).digest('hex'));
    assert.equal(url.searchParams.get('timestamp'), TS);
    if (url.pathname === '/api/v3/account') {
      return jsonBody({
        accountType: 'SPOT',
        balances: [
          { asset: 'BTC', free: '1', locked: '0.5' },
          { asset: 'USD', free: '100', locked: '0' },
        ],
      });
    }
    if (url.pathname === '/sapi/v1/capital/deposit/hisrec') {
      return jsonBody([
        { id: 'd1', amount: '0.2', coin: 'BTC', network: 'BTC', status: 1, insertTime: Number(TS), txId: 'txd1' },
      ]);
    }
    if (url.pathname === '/sapi/v1/capital/withdraw/history') {
      return jsonBody([
        {
          id: 'w1',
          amount: '0.1',
          coin: 'BTC',
          network: 'BTC',
          status: 6,
          transactionFee: '0.0001',
          applyTime: '2026-12-15 10:00:00',
          txId: 'txw1',
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'binance-us-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '1.5');
  assert.equal(btc?.buyingPower, '1');
  const transactions = await connector.getTransactions(context, 'binance-us-main');
  assert.equal(transactions.length, 2);
  const deposit = transactions.find((tx) => tx.type === 'deposit');
  const withdrawal = transactions.find((tx) => tx.type === 'withdrawal');
  assert.equal(deposit?.amount, '0.2');
  assert.equal(deposit?.status, 'settled');
  assert.equal(withdrawal?.amount, '-0.1');
  assert.equal(withdrawal?.fee, '0.0001');
  assert.equal(withdrawal?.status, 'settled');
});

test('XBO signs with the base64 secret and reads wallet balances, crypto and fiat history', async () => {
  const connector = new XboConnector();
  const secretBytes = Buffer.from('xbo-secret');
  const credentials: Credentials = { apiKey: 'xbo-key', apiSecret: secretBytes.toString('base64') };
  const http = new MockHttpClient((request, url) => {
    const timestamp = String(request.headers?.['XBO-API-TIMESTAMP']);
    assert.equal(timestamp, TS);
    assert.equal(request.headers?.['XBO-API-KEY'], 'xbo-key');
    const contentHash = createHash('sha256').update('').digest('base64');
    const expected = createHmac('sha256', secretBytes)
      .update(`${timestamp}GET${url.pathname}${contentHash}`, 'utf8')
      .digest('base64');
    assert.equal(request.headers?.['XBO-API-SIGN'], expected);
    if (url.pathname === '/v1/wallet/accounts') {
      return jsonBody([
        { name: 'Main', type: 'spot', currency: 'BTC', totalBalance: '1.5', availableBalance: '1.2', totalBalanceUsd: '100000' },
        { name: 'Main', type: 'spot', currency: 'USD', totalBalance: '50', availableBalance: '50', totalBalanceUsd: '50' },
      ]);
    }
    if (url.pathname === '/v1/transactions') {
      assert.equal(url.searchParams.get('count'), '100');
      return jsonBody({
        total: 1,
        data: [
          {
            id: 'CTN1',
            currency: 'XRP',
            type: 'Receive',
            status: 'Completed',
            createdOn: '2026-12-15T10:00:00.000Z',
            totalAmount: 20,
            executedAmount: 20,
            fee: 0.1,
            networkName: 'XRP',
          },
        ],
      });
    }
    if (url.pathname === '/v1/fiat/transactions') {
      return jsonBody({
        total: 1,
        data: [
          {
            id: 'WDR1',
            status: 'Completed',
            type: 'Withdrawal',
            paymentMethod: 'WireTransfer',
            createdOn: '2026-12-15T09:00:00.000Z',
            totalAmount: 50,
            fee: 1,
            currency: 'USD',
          },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'xbo-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '1.5');
  assert.equal(btc?.buyingPower, '1.2');
  const transactions = await connector.getTransactions(context, 'xbo-main');
  assert.equal(transactions.length, 2);
  const crypto = transactions.find((tx) => tx.id === 'xbo-c-CTN1');
  const fiat = transactions.find((tx) => tx.id === 'xbo-f-WDR1');
  assert.equal(crypto?.type, 'deposit');
  assert.equal(crypto?.amount, '20');
  assert.equal(fiat?.type, 'withdrawal');
  assert.equal(fiat?.amount, '-50');
  assert.equal(fiat?.fee, '1');
});

test('KALSHI signs GET requests with Ed25519 and reads balance, positions, fills and credits', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const connector = new KalshiConnector();
  const credentials: Credentials = { apiKey: 'kalshi-key', privateKey: pem };
  const http = new MockHttpClient((request, url) => {
    const timestamp = String(request.headers?.['KALSHI-ACCESS-TIMESTAMP']);
    assert.equal(timestamp, TS);
    assert.equal(request.headers?.['KALSHI-ACCESS-KEY'], 'kalshi-key');
    const signature = Buffer.from(String(request.headers?.['KALSHI-ACCESS-SIGNATURE']), 'base64');
    const message = `${timestamp}GET${url.pathname}`;
    assert.equal(verify(null, Buffer.from(message), publicKey, signature), true);
    if (url.pathname === '/trade-api/v2/portfolio/balance') {
      return jsonBody({
        balance: 10000,
        balance_dollars: '100.00',
        portfolio_value: 12500,
        portfolio_value_dollars: '125.00',
        updated_ts: Number(TS),
      });
    }
    if (url.pathname === '/trade-api/v2/portfolio/positions') {
      return jsonBody({
        market_positions: [
          {
            ticker: 'KXBTC-25',
            position_fp: '-10',
            market_exposure_dollars: '4.50',
            last_updated_ts: '2026-12-15T10:00:00.000000Z',
          },
        ],
        event_positions: [],
      });
    }
    if (url.pathname === '/trade-api/v2/portfolio/fills') {
      return jsonBody({
        fills: [
          {
            fill_id: 'f1',
            ticker: 'KXBTC-25',
            outcome_side: 'yes',
            action: 'buy',
            count_fp: '10',
            yes_price_dollars: '0.56',
            no_price_dollars: '0.44',
            fee_cost: '0.07',
            created_time: '2026-12-15T10:00:00.000000Z',
          },
        ],
        cursor: '',
      });
    }
    if (url.pathname === '/trade-api/v2/portfolio/credit_history') {
      return jsonBody({
        credits: [
          {
            credit_id: 'c1',
            type: 'deposit',
            status: 'applied',
            amount_dollars: '50.00',
            reason: 'Deposit',
            created_time: '2026-12-15T09:00:00.000000Z',
          },
        ],
        cursor: '',
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'kalshi-main');
  assert.equal(balances[0]?.cash, '100');
  assert.equal(balances[0]?.totalValue, '125');
  assert.equal(balances[0]?.marketValue, '25');
  const positions = await connector.getPositions(context, 'kalshi-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.symbol, 'KXBTC-25');
  assert.equal(positions[0]?.side, 'short');
  assert.equal(positions[0]?.quantity, '10');
  assert.equal(positions[0]?.costBasis, '4.5');
  const transactions = await connector.getTransactions(context, 'kalshi-main');
  assert.equal(transactions.length, 2);
  const fill = transactions.find((tx) => tx.type === 'buy');
  const credit = transactions.find((tx) => tx.type === 'deposit');
  assert.equal(fill?.symbol, 'KXBTC-25');
  assert.equal(fill?.quantity, '10');
  assert.equal(fill?.price, '0.56');
  assert.equal(fill?.fee, '0.07');
  assert.equal(credit?.amount, '50');
  assert.equal(credit?.status, 'settled');
});
