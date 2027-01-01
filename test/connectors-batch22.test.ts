import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  Bit2MeConnector,
  BrasilBitcoinConnector,
  CoinJarConnector,
  DigitalSurgeConnector,
  GateTrConnector,
  GrvtConnector,
  LongbridgeConnector,
  OurbitConnector,
  WallbitConnector,
  createDefaultRegistry,
} from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const USER = 'user-1';
const BATCH_IDS = ['BIT2ME', 'COINJAR', 'LONGBRIDGE', 'DIGITALSURGE', 'WALLBIT', 'GRVT', 'OURBIT', 'GATETR', 'BRASILBITCOIN'];

test('batch 22 connectors are registered read-only', () => {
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

test('BIT2ME signs with SHA256 then HMAC-SHA512 and reads pockets and transactions', async () => {
  const connector = new Bit2MeConnector();
  const credentials: Credentials = { apiKey: 'b2m-key', apiSecret: 'b2m-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['x-api-key'], 'b2m-key');
    const nonce = request.headers?.['x-nonce'];
    assert.ok(nonce);
    const pathWithQuery = `${url.pathname}${url.search}`;
    const digest = createHash('sha256').update(`${nonce}:${pathWithQuery}`).digest();
    const expected = createHmac('sha512', 'b2m-secret').update(digest).digest('base64');
    assert.equal(request.headers?.['api-signature'], expected);
    if (url.pathname === '/v1/wallet/pocket') {
      return jsonBody([
        { id: 'p1', currency: 'EUR', balance: '100', blockedBalance: '5', blockedOutputBalance: '0' },
        { id: 'p2', currency: 'BTC', balance: '0.5', blockedBalance: '0', blockedOutputBalance: '0' },
      ]);
    }
    if (url.pathname === '/v3/wallet/transaction') {
      return jsonBody({
        data: [
          {
            id: 'tx1',
            date: '2026-12-14T10:00:00.000Z',
            type: 'transfer',
            subtype: 'purchase',
            status: 'completed',
            concept: 'Buy BTC',
            origin: { amount: '100', currency: 'EUR' },
            destination: { amount: '0.002', currency: 'BTC', rate: { value: '50000' } },
            fee: { flip: { amount: '1' } },
          },
        ],
        pageInfo: { endCursor: null, hasNextPage: false },
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'bit2me-main');
  assert.equal(balances.find((balance) => balance.currency === 'EUR')?.cash, '105');
  assert.equal(balances.find((balance) => balance.currency === 'EUR')?.buyingPower, '100');
  const transactions = await connector.getTransactions(context, 'bit2me-main', { limit: 10 });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.quantity, '0.002');
  assert.equal(transactions[0]?.amount, '-100');
  assert.equal(transactions[0]?.fee, '1');
});

test('COINJAR uses Bearer auth and reads accounts, fills and transfers', async () => {
  const connector = new CoinJarConnector();
  const credentials: Credentials = { accessToken: 'cj-token' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, 'Bearer cj-token');
    if (url.pathname === '/accounts') {
      return jsonBody([
        { number: 'A1', type: 'cash', asset_code: 'AUD', balance: '100', settled_balance: '100', hold: '0', available: '90' },
        { number: 'B1', type: 'cash', asset_code: 'BTC', balance: '1.095', settled_balance: '1.095', hold: '0', available: '1.095' },
      ]);
    }
    if (url.pathname === '/fills') {
      return jsonBody([
        { tid: 1, oid: 2, product_id: 'BTCAUD', price: '29250', size: '0.005', value: '146.25', side: 'sell', liquidity: 'taker', estimated_fee: '0', timestamp: '2026-12-14T10:00:00.000Z' },
      ]);
    }
    if (url.pathname === '/transfers') {
      return jsonBody([
        { uuid: 't1', type: 'deposit', amount: '0.5', processed_at: '2026-12-13T10:00:00.000Z', counterparty_type: 'coinjar', counterparty_id: null, created_at: '2026-12-13T09:00:00.000Z', asset_code: 'BTC', account_number: 'B1' },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'coinjar-main');
  assert.equal(balances.find((balance) => balance.currency === 'BTC')?.cash, '1.095');
  const transactions = await connector.getTransactions(context, 'coinjar-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  const fill = transactions.find((tx) => tx.type === 'sell');
  assert.equal(fill?.symbol, 'BTC/AUD');
  assert.equal(fill?.amount, '146.25');
  const deposit = transactions.find((tx) => tx.type === 'deposit');
  assert.equal(deposit?.amount, '0.5');
});

test('LONGBRIDGE uses a Bearer OAuth token and reads assets, positions and cash flow', async () => {
  const connector = new LongbridgeConnector();
  const credentials: Credentials = { accessToken: 'lb-token' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, 'Bearer lb-token');
    if (url.pathname === '/v1/asset/account') {
      return jsonBody({ code: 0, data: { list: [{ currency: 'HKD', total_cash: '1000', net_assets: '1500', cash_infos: [{ currency: 'HKD', available_cash: '800', withdraw_cash: '700' }] }] } });
    }
    if (url.pathname === '/v1/asset/stock') {
      return jsonBody({ code: 0, data: { list: [{ stock_info: [{ symbol: '700.HK', symbol_name: 'TENCENT', currency: 'HKD', quantity: '100', cost_price: '400' }] }] } });
    }
    if (url.pathname === '/v1/asset/cashflow') {
      return jsonBody({ code: 0, data: { list: [{ transaction_flow_name: 'BuyContract-Stocks', direction: 1, balance: '-400', currency: 'HKD', business_time: '1797336000', symbol: '700.HK', description: '700' }] } });
    }
    if (url.pathname === '/v1/trade/execution/history') {
      return jsonBody({ code: 0, data: { trades: [{ trade_id: 'T1', symbol: '700.HK', price: '400', quantity: '100', side: 'Buy', trade_done_at: '1797336000' }] } });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'longbridge-main');
  assert.equal(balances[0]?.cash, '1000');
  assert.equal(balances[0]?.buyingPower, '800');
  const positions = await connector.getPositions(context, 'longbridge-main');
  assert.equal(positions[0]?.symbol, '700.HK');
  assert.equal(positions[0]?.quantity, '100');
  const transactions = await connector.getTransactions(context, 'longbridge-main', { limit: 10 });
  assert.ok(transactions.some((tx) => tx.type === 'buy'));
  assert.ok(transactions.some((tx) => tx.amount === '-400'));
});

test('DIGITALSURGE uses a read-only Bearer key and reads balances and transactions', async () => {
  const connector = new DigitalSurgeConnector();
  const credentials: Credentials = { apiKey: 'ds-key' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, 'Bearer ds-key');
    if (url.pathname === '/api/private/balances/') {
      return jsonBody({ count: 1, results: [{ total: { AUD: '50', BTC: '0.1' }, available: { AUD: '40', BTC: '0.1' }, withdrawable: { AUD: '40', BTC: '0.1' } }] });
    }
    if (url.pathname === '/api/private/wallet/all-transactions/') {
      return jsonBody({
        count: 2,
        results: [
          { summary_id: 1, id: 1, object_id: 1, created: '2026-12-14T10:00:00.000Z', src_asset: 'AUD', dst_asset: 'BTC', src_amount: '100', dst_amount: '0.002', quote_cost: '100', exchange_rate: '50000', fee: '1', fee_currency: 'AUD', status: 'completed', transaction_type: 'buy', transaction_subtype: 'instant' },
          { summary_id: 2, id: 2, object_id: 2, created: '2026-12-13T10:00:00.000Z', src_asset: null, dst_asset: 'BTC', dst_amount: '0.005', status: 'completed', transaction_type: 'deposit', transaction_subtype: 'crypto' },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'digitalsurge-main');
  assert.equal(balances.find((balance) => balance.currency === 'BTC')?.cash, '0.1');
  assert.equal(balances.find((balance) => balance.currency === 'AUD')?.buyingPower, '40');
  const transactions = await connector.getTransactions(context, 'digitalsurge-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  const buy = transactions.find((tx) => tx.type === 'buy');
  assert.equal(buy?.quantity, '0.002');
  assert.equal(buy?.amount, '-100');
});

test('WALLBIT uses X-API-Key and reads checking balance and transactions', async () => {
  const connector = new WallbitConnector();
  const credentials: Credentials = { apiKey: 'wb-key' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-API-Key'], 'wb-key');
    if (url.pathname === '/api/public/v1/balance/checking') {
      return jsonBody({ data: [{ currency: 'USD', balance: 1000.5 }] });
    }
    if (url.pathname === '/api/public/v1/transactions') {
      return jsonBody({ data: { data: [{ uuid: 'u1', type: 'WITHDRAWAL_LOCAL', source_currency: { code: 'USD', alias: 'USD' }, dest_currency: { code: 'USD', alias: 'USD' }, source_amount: 100, dest_amount: 100, status: 'COMPLETED', created_at: '2026-12-14T10:00:00.000Z', comment: null }], pages: 1, current_page: 1, count: 1 } });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'wallbit-main');
  assert.equal(balances[0]?.cash, '1000.5');
  const transactions = await connector.getTransactions(context, 'wallbit-main', { limit: 10 });
  assert.equal(transactions[0]?.type, 'withdrawal');
  assert.equal(transactions[0]?.amount, '-100');
});

test('GRVT logs in with an API key and reads account, positions and fills', async () => {
  const connector = new GrvtConnector();
  const credentials: Credentials = { apiKey: 'grvt-key' };
  const http = new MockHttpClient((request, url) => {
    if (url.pathname === '/auth/api_key/login') {
      assert.deepEqual(request.body, { api_key: 'grvt-key' });
      return jsonBody({ status: 'success', sub_account_id: 'sub1' }, 200, { 'set-cookie': 'gravity=session-1; Path=/', 'x-grvt-account-id': 'sub1' });
    }
    assert.equal(request.headers?.Cookie, 'gravity=session-1');
    assert.equal(request.headers?.['X-Grvt-Account-Id'], 'sub1');
    if (url.pathname === '/full/v1/account_summary') {
      return jsonBody({ result: { settle_currency: 'USD', total_equity: '5000' } });
    }
    if (url.pathname === '/full/v1/positions') {
      return jsonBody({ result: [{ instrument: 'BTC_USDT_Perp', size: '0.1', notional: '6000', entry_price: '55000', mark_price: '60000', unrealized_pnl: '500', event_time: '1797336000000000000' }] });
    }
    if (url.pathname === '/full/v1/fill_history') {
      return jsonBody({ result: [{ fill_id: 'f1', instrument: 'BTC_USDT_Perp', is_buyer: true, size: '0.1', price: '60000', fee: '1', fee_currency: 'USDT', event_time: '1797336000000000000' }] });
    }
    if (url.pathname === '/full/v1/deposit_history' || url.pathname === '/full/v1/withdrawal_history') {
      return jsonBody({ result: [] });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'sub1');
  assert.equal(balances[0]?.cash, '5000');
  const positions = await connector.getPositions(context, 'sub1');
  assert.equal(positions[0]?.symbol, 'BTC_USDT_Perp');
  assert.equal(positions[0]?.quantity, '0.1');
  const transactions = await connector.getTransactions(context, 'sub1', { limit: 10 });
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '-6000');
});

test('OURBIT signs GET queries with HMAC-SHA256 and reads balances and wallet history', async () => {
  const connector = new OurbitConnector();
  const credentials: Credentials = { apiKey: 'ob-key', apiSecret: 'ob-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-OURBIT-APIKEY'], 'ob-key');
    const query = url.search.slice(1);
    const index = query.lastIndexOf('&signature=');
    const signed = query.slice(0, index);
    const signature = query.slice(index + '&signature='.length);
    assert.equal(signature, createHmac('sha256', 'ob-secret').update(signed).digest('hex'));
    if (url.pathname === '/api/v3/account') {
      return jsonBody({ balances: [{ asset: 'USDT', free: '100', locked: '5' }, { asset: 'BTC', free: '0.5', locked: '0' }] });
    }
    if (url.pathname === '/api/v3/capital/deposit/hisrec') {
      return jsonBody([{ id: 'd1', coin: 'BTC', amount: '0.1', network: 'BTC', status: 1, insertTime: 1797336000000 }]);
    }
    if (url.pathname === '/api/v3/capital/withdraw/history') {
      return jsonBody([{ id: 'w1', coin: 'USDT', amount: '25', fee: '1', address: 'addr', status: 'completed', applyTime: 1797336000000 }]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'ourbit-main');
  assert.equal(balances.find((balance) => balance.currency === 'USDT')?.cash, '105');
  const transactions = await connector.getTransactions(context, 'ourbit-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  assert.equal(transactions.find((tx) => tx.type === 'withdrawal')?.amount, '-25');
  assert.equal(transactions.find((tx) => tx.type === 'deposit')?.amount, '0.1');
});

test('GATETR signs Gate v4 requests against api.gate.tr and reads balances and trades', async () => {
  const connector = new GateTrConnector();
  const credentials: Credentials = { apiKey: 'gt-key', apiSecret: 'gt-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.gate.tr');
    const timestamp = request.headers?.Timestamp;
    assert.ok(timestamp);
    assert.equal(request.headers?.KEY, 'gt-key');
    const bodyHash = createHash('sha512').update('').digest('hex');
    const expected = createHmac('sha512', 'gt-secret').update(`${timestamp}\nGET\n${url.pathname}\n${url.searchParams.toString()}\n${bodyHash}`).digest('hex');
    assert.equal(request.headers?.SIGN, expected);
    if (url.pathname === '/api/v4/spot/accounts') {
      return jsonBody([{ currency: 'USDT', available: '100', locked: '5' }]);
    }
    if (url.pathname === '/api/v4/spot/my_trades') {
      return jsonBody([{ id: 1, currency_pair: 'BTC_USDT', side: 'buy', amount: '0.1', price: '60000', fee: '0.0001', fee_currency: 'BTC', create_time_ms: 1797336000000 }]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'gatetr-main');
  assert.equal(balances[0]?.cash, '105');
  const transactions = await connector.getTransactions(context, 'gatetr-main', { limit: 10 });
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '-6000');
});

test('BRASILBITCOIN signs GET queries with HMAC-SHA256 and reads balances and wallet history', async () => {
  const connector = new BrasilBitcoinConnector();
  const credentials: Credentials = { apiKey: 'bb-key', apiSecret: 'bb-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-API-KEY'], 'bb-key');
    const query = url.search.slice(1);
    assert.equal(request.headers?.SIGNATURE, createHmac('sha256', 'bb-secret').update(query).digest('hex'));
    if (url.pathname === '/api/v2/getUserBalances') {
      return jsonBody({ success: true, data: [{ coin: 'BRL', balance: '1000', available: '900' }, { coin: 'BTC', balance: '0.5', available: '0.5' }] });
    }
    if (url.pathname === '/api/v2/getUserCryptoDeposits') {
      return jsonBody({ success: true, data: [{ id: 1, amount: '0.1', coin: 'BTC', network: 'bitcoin', networkName: 'Bitcoin', fee: '0.0001', status: 'credited', timestamp: 1797336000 }] });
    }
    if (url.pathname === '/api/v2/getUserCryptoWithdraws') {
      return jsonBody({ success: true, data: [{ id: 2, amount: '0.2', coin: 'BTC', network: 'bitcoin', networkName: 'Bitcoin', fee: '0.0001', status: 'sent', timestamp: 1797336000 }] });
    }
    if (url.pathname === '/api/v2/getUserFiatDeposits' || url.pathname === '/api/v2/getUserFiatWithdraws' || url.pathname === '/api/v2/getUserTrades') {
      return jsonBody({ success: true, data: [] });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'brasilbitcoin-main');
  assert.equal(balances.find((balance) => balance.currency === 'BRL')?.buyingPower, '900');
  const transactions = await connector.getTransactions(context, 'brasilbitcoin-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  assert.equal(transactions.find((tx) => tx.type === 'withdrawal')?.amount, '-0.2');
  assert.equal(transactions.find((tx) => tx.type === 'deposit')?.amount, '0.1');
});
