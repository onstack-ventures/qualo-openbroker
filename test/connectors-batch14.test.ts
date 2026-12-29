import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  AbcexConnector,
  AzbitConnector,
  BequantConnector,
  BexcConnector,
  FameexConnector,
  GiottusConnector,
  ParadexConnector,
  Pi42Connector,
  createDefaultRegistry,
} from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const TS = '1797336000000';
const BATCH_IDS = ['GIOTTUS', 'AZBIT', 'BEQUANT', 'PI42', 'FAMEEX', 'ABCEX', 'PARADEX', 'BEXC'];

test('batch 14 connectors are registered read-only', () => {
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

test('GIOTTUS signs sorted query strings and reads balances and trades', async () => {
  const connector = new GiottusConnector();
  const credentials: Credentials = { apiKey: 'gt-key', apiSecret: 'gt-secret', symbol: 'BTC/INR' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['X-GIOTTUS-APIKEY'], 'gt-key');
    const signature = url.searchParams.get('signature') ?? '';
    const canonical = Array.from(url.searchParams.entries())
      .filter(([key]) => key !== 'signature')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join('&');
    assert.equal(signature, createHmac('sha256', 'gt-secret').update(canonical).digest('hex'));
    assert.equal(url.searchParams.get('timestamp'), TS);
    if (url.pathname === '/api/v1/wallet') {
      return jsonBody([
        { asset: 'btc', free: '0.5', locked: '0.25' },
        { asset: 'INR', free: '1000', locked: '0' },
      ]);
    }
    if (url.pathname === '/api/v1/spot/trades') {
      assert.equal(url.searchParams.get('symbol'), 'BTC/INR');
      return jsonBody([
        {
          id: 1,
          orderId: 10,
          price: '5000000',
          qty: '0.1',
          quoteQty: '500000',
          commission: '5',
          commissionAsset: 'INR',
          time: Number(TS),
          isBuyer: true,
          symbol: 'BTC/INR',
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  const connected = await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  assert.equal(connected.status, 'connected');
  const balances = await connector.getBalances(context, 'giottus-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '0.75');
  assert.equal(btc?.buyingPower, '0.5');
  const transactions = await connector.getTransactions(context, 'giottus-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '-500000');
  assert.equal(transactions[0]?.fee, '5');
});

test('AZBIT signs public key, URL and timestamp and reads balances and deals', async () => {
  const connector = new AzbitConnector();
  const credentials: Credentials = { apiKey: 'az-key', apiSecret: 'az-secret' };
  const http = new MockHttpClient((request, url) => {
    const timestamp = String(request.headers?.['API-Timestamp']);
    assert.equal(timestamp, TS);
    assert.equal(request.headers?.['API-PublicKey'], 'az-key');
    const expected = createHmac('sha256', 'az-secret').update(`az-key${request.url}${timestamp}`).digest('hex');
    assert.equal(request.headers?.['API-Signature'], expected);
    if (url.pathname === '/api/wallets/balances') {
      return jsonBody({
        balances: [{ currencyCode: 'BTC', amount: '1.5' }],
        balancesBlockedInOrder: [{ currencyCode: 'BTC', amount: '0.5' }],
      });
    }
    if (url.pathname === '/api/user/deals') {
      assert.equal(url.searchParams.get('pageNumber'), '1');
      return jsonBody([
        {
          id: 'd1',
          dealDateUtc: '2026-12-15T10:00:00.000Z',
          currencyPairCode: 'BTC_USDT',
          volume: '0.25',
          price: '40000',
          isBuy: true,
          isUserBuyer: false,
          commissionAmount: '0.01',
          commissionCurrencyCode: 'USDT',
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  const balances = await connector.getBalances(context, 'azbit-main');
  assert.equal(balances.length, 1);
  assert.equal(balances[0]?.cash, '2');
  assert.equal(balances[0]?.buyingPower, '1.5');
  const transactions = await connector.getTransactions(context, 'azbit-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'sell');
  assert.equal(transactions[0]?.amount, '10000');
  assert.equal(transactions[0]?.fee, '0.01');
});

test('BEQUANT uses Basic auth and merges spot, wallet and futures balances', async () => {
  const connector = new BequantConnector();
  const credentials: Credentials = { apiKey: 'bq-key', apiSecret: 'bq-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, `Basic ${Buffer.from('bq-key:bq-secret').toString('base64')}`);
    if (url.pathname === '/api/3/spot/balance') {
      return jsonBody([{ currency: 'BTC', available: '1', reserved: '0.2', reserved_margin: '0.1' }]);
    }
    if (url.pathname === '/api/3/wallet/balance') {
      return jsonBody([{ currency: 'BTC', available: '0.5', reserved: '0' }]);
    }
    if (url.pathname === '/api/3/futures/balance') {
      return jsonBody([{ currency: 'USDT', available: '100', reserved: '0' }]);
    }
    if (url.pathname === '/api/3/wallet/transactions') {
      return jsonBody([
        {
          id: 1,
          created_at: '2026-12-15T09:00:00.000Z',
          status: 'SUCCESS',
          type: 'WITHDRAW',
          subtype: 'BLOCKCHAIN',
          native: { currency: 'BTC', amount: '0.1', fee: '0.0001' },
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  const balances = await connector.getBalances(context, 'bequant-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  const usdt = balances.find((balance) => balance.currency === 'USDT');
  assert.equal(btc?.cash, '1.8');
  assert.equal(btc?.buyingPower, '1.5');
  assert.equal(usdt?.cash, '100');
  const transactions = await connector.getTransactions(context, 'bequant-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'withdrawal');
  assert.equal(transactions[0]?.amount, '-0.1');
  assert.equal(transactions[0]?.fee, '0.0001');
});

test('PI42 signs the query string and reads wallet, positions and trades', async () => {
  const connector = new Pi42Connector();
  const credentials: Credentials = { apiKey: 'pi-key', apiSecret: 'pi-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['api-key'], 'pi-key');
    const signed = `${url.pathname}${url.search}`.slice(url.pathname.length + 1);
    assert.equal(request.headers?.signature, createHmac('sha256', 'pi-secret').update(signed).digest('hex'));
    assert.equal(url.searchParams.get('timestamp'), TS);
    if (url.pathname === '/v1/wallet/futures-wallet/details') {
      return jsonBody({ inrBalance: '1000', walletBalance: '800', withdrawableBalance: '700', marginAsset: 'INR' });
    }
    if (url.pathname === '/v1/wallet/funding-wallet/details') {
      return jsonBody({ inrBalance: '200', walletBalance: '200', withdrawableBalance: '200', marginAsset: 'INR' });
    }
    if (url.pathname === '/v1/positions/OPEN') {
      return jsonBody([
        {
          id: 'p1',
          contractPair: 'BTCINR',
          positionType: 'LONG',
          entryPrice: '5000000',
          quantity: '0.01',
          positionSize: '50000',
          quoteAsset: 'INR',
          marginAsset: 'INR',
        },
      ]);
    }
    if (url.pathname === '/v1/user-data/trade-history') {
      return jsonBody([
        {
          id: 't1',
          time: '2026-12-15T10:00:00.000Z',
          symbol: 'BTCINR',
          side: 'SELL',
          price: '5100000',
          quantity: '0.01',
          fee: '5',
          quoteAsset: 'INR',
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  const balances = await connector.getBalances(context, 'pi42-main');
  assert.equal(balances.length, 1);
  assert.equal(balances[0]?.currency, 'INR');
  assert.equal(balances[0]?.cash, '1000');
  assert.equal(balances[0]?.buyingPower, '900');
  const positions = await connector.getPositions(context, 'pi42-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.side, 'long');
  assert.equal(positions[0]?.quantity, '0.01');
  assert.equal(positions[0]?.costBasis, '50000');
  const transactions = await connector.getTransactions(context, 'pi42-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'sell');
  assert.equal(transactions[0]?.amount, '51000');
});

test('FAMEEX signs timestamp, method, path and query and reads balances and trades', async () => {
  const connector = new FameexConnector();
  const credentials: Credentials = { apiKey: 'fm-key', apiSecret: 'fm-secret', symbol: 'BTCUSDT' };
  const http = new MockHttpClient((request, url) => {
    const timestamp = String(request.headers?.['X-CH-TS']);
    assert.equal(timestamp, TS);
    assert.equal(request.headers?.['X-CH-APIKEY'], 'fm-key');
    const requestPath = `${url.pathname}${url.search}`;
    const expected = createHmac('sha256', 'fm-secret').update(`${timestamp}GET${requestPath}`).digest('hex');
    assert.equal(request.headers?.['X-CH-SIGN'], expected);
    if (url.pathname === '/sapi/v1/account/balance') {
      return jsonBody({
        balances: [
          { asset: 'BTC', free: '0.4', locked: '0.1' },
          { asset: 'USDT', free: '100', locked: '0' },
        ],
      });
    }
    if (url.pathname === '/sapi/v1/myTrades') {
      assert.equal(url.searchParams.get('symbol'), 'btcusdt');
      return jsonBody([
        {
          id: 9,
          symbol: 'BTCUSDT',
          price: '40000',
          qty: '0.1',
          quoteQty: '4000',
          commission: '0.004',
          commissionAsset: 'USDT',
          time: Number(TS),
          isBuyer: false,
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  const balances = await connector.getBalances(context, 'fameex-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  assert.equal(btc?.cash, '0.5');
  assert.equal(btc?.buyingPower, '0.4');
  const transactions = await connector.getTransactions(context, 'fameex-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'sell');
  assert.equal(transactions[0]?.amount, '4000');
  assert.equal(transactions[0]?.fee, '0.004');
});

test('ABCEX signs timestamp, method and path and reads balances and transactions', async () => {
  const connector = new AbcexConnector();
  const credentials: Credentials = { apiKey: 'ab-key', apiSecret: 'ab-secret' };
  const http = new MockHttpClient((request, url) => {
    const timestamp = String(request.headers?.['X-API-Timestamp']);
    assert.equal(timestamp, TS);
    assert.equal(request.headers?.['X-API-Key'], 'ab-key');
    const message = `${timestamp}\nGET\n${url.pathname}${url.search}\n`;
    assert.equal(request.headers?.['X-API-Signature'], createHmac('sha256', 'ab-secret').update(message).digest('hex'));
    if (url.pathname === '/api/v1/accounting/client/report-account/accounts/overview') {
      return jsonBody({
        accounts: {
          funding: [
            { currencyId: 'BTC', serviceBalance: '1', heldBalance: '0' },
            { currencyId: 'USDT', serviceBalance: '100', heldBalance: '50' },
          ],
          p2p: [{ currencyId: 'USDT', serviceBalance: '25', heldBalance: '0' }],
        },
      });
    }
    if (url.pathname === '/api/v1/wallet/transactions/list/my') {
      return jsonBody({
        data: [
          {
            id: 'tx1',
            currencyId: 'USDT',
            amount: 500,
            direction: 'in',
            createdAt: '2026-12-15T08:00:00.000Z',
            status: 'completed',
            method: 'crypto',
          },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  const balances = await connector.getBalances(context, 'abcex-main');
  const usdt = balances.find((balance) => balance.currency === 'USDT');
  assert.equal(usdt?.cash, '175');
  assert.equal(usdt?.buyingPower, '125');
  const transactions = await connector.getTransactions(context, 'abcex-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'deposit');
  assert.equal(transactions[0]?.amount, '500');
});

test('PARADEX uses a Bearer read-only token and reads balances, positions and fills', async () => {
  const connector = new ParadexConnector();
  const credentials: Credentials = { token: 'pd-token' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, 'Bearer pd-token');
    if (url.pathname === '/v1/balance') {
      return jsonBody({ results: [{ token: 'USDC', size: '1000', cost: '1000' }] });
    }
    if (url.pathname === '/v1/positions') {
      return jsonBody({
        results: [
          {
            id: 'pos1',
            market: 'BTC-USD-PERP',
            side: 'LONG',
            size: '0.1',
            status: 'OPEN',
            average_entry_price: '40000',
            cost_usd: '4000',
            unrealized_pnl: '50',
          },
        ],
      });
    }
    if (url.pathname === '/v1/fills') {
      return jsonBody({
        results: [
          {
            id: 'f1',
            market: 'ETH-USD-PERP',
            side: 'BUY',
            price: '2000',
            size: '0.5',
            fee: '0.5',
            fee_currency: 'USDC',
            created_at: Number(TS),
          },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  const balances = await connector.getBalances(context, 'paradex-main');
  assert.equal(balances[0]?.currency, 'USDC');
  assert.equal(balances[0]?.cash, '1000');
  const positions = await connector.getPositions(context, 'paradex-main');
  assert.equal(positions.length, 1);
  assert.equal(positions[0]?.currency, 'USD');
  assert.equal(positions[0]?.quantity, '0.1');
  assert.equal(positions[0]?.costBasis, '4000');
  assert.equal(positions[0]?.unrealizedPnl, '50');
  const transactions = await connector.getTransactions(context, 'paradex-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '-1000');
  assert.equal(transactions[0]?.fee, '0.5');
});

test('BEXC signs timestamp, method and path and reads balances and order history', async () => {
  const connector = new BexcConnector();
  const credentials: Credentials = { apiKey: 'bx-key', apiSecret: 'bx-secret' };
  const http = new MockHttpClient((request, url) => {
    const timestamp = String(request.headers?.['X-BEXC-TIMESTAMP']);
    assert.equal(timestamp, TS);
    assert.equal(request.headers?.['X-BEXC-API-KEY'], 'bx-key');
    const expected = createHmac('sha256', 'bx-secret').update(`${timestamp}GET${url.pathname}${url.search}`).digest('hex');
    assert.equal(request.headers?.['X-BEXC-SIGNATURE'], expected);
    if (url.pathname === '/api/v1/wallet/balances') {
      return jsonBody({
        balances: [
          { currency: 'USDT', available: '100', locked: '20' },
          { currency: 'BTC', available: '0.1', locked: '0' },
        ],
      });
    }
    if (url.pathname === '/api/v1/order/history') {
      return jsonBody({
        orders: [
          {
            order_id: 'o1',
            symbol: 'BTC_USDT',
            side: 'buy',
            price: '40000',
            executed_quantity: '0.1',
            fee: '0.04',
            fee_currency: 'USDT',
            status: 'FILLED',
            created_at: Number(TS),
          },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: 'user-1' };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: 'user-1' });
  const balances = await connector.getBalances(context, 'bexc-main');
  const usdt = balances.find((balance) => balance.currency === 'USDT');
  assert.equal(usdt?.cash, '120');
  assert.equal(usdt?.buyingPower, '100');
  const transactions = await connector.getTransactions(context, 'bexc-main');
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.amount, '-4000');
  assert.equal(transactions[0]?.fee, '0.04');
});
