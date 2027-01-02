import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { BinanceThConnector } from '../src/connectors/binanceth/index.js';
import { BybitTrConnector } from '../src/connectors/bybittr/index.js';
import { KuCoinTrConnector } from '../src/connectors/kucointr/index.js';
import { OkxTrConnector } from '../src/connectors/okxtr/index.js';
import type { Connector, Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const USER = 'user-1';
const TS = 1797336000000;

test('batch 23 regional connectors expose read-only metadata', () => {
  const cases: Array<[Connector, string, string]> = [
    [new BinanceThConnector(), 'BINANCE_TH', 'assets/icons/BINANCE_TH.svg'],
    [new OkxTrConnector(), 'OKX_TR', 'assets/icons/OKX_TR.svg'],
    [new KuCoinTrConnector(), 'KUCOIN_TR', 'assets/icons/KUCOIN_TR.svg'],
    [new BybitTrConnector(), 'BYBIT_TR', 'assets/icons/BYBIT_TR.svg'],
  ];
  for (const [connector, id, icon] of cases) {
    assert.equal(connector.metadata.id, id);
    assert.equal(connector.metadata.version, '1.0.0');
    assert.equal(connector.metadata.authType, 'credentials');
    assert.deepEqual(connector.metadata.capabilities, { read: true, write: false });
    assert.equal(connector.metadata.icon, icon);
    assert.ok(connector.metadata.documentationUrl?.startsWith('https://'));
  }
});

test('batch 23 regional connectors reject missing credentials and oauth', async () => {
  const http = new MockHttpClient(() => jsonBody({}, 500));
  for (const connector of [new BinanceThConnector(), new OkxTrConnector(), new KuCoinTrConnector(), new BybitTrConnector()]) {
    await assert.rejects(
      connector.connect({ auth: { type: 'credentials', credentials: { apiKey: 'only-key' } }, http, clock, userId: USER }),
      /require/,
    );
    await assert.rejects(
      connector.connect({
        auth: { type: 'oauth', stage: 'begin' },
        http,
        clock,
        userId: USER,
      }),
      /uses/,
    );
  }
  assert.equal(http.requests.length, 0);
});

test('batch 23 regional connectors surface 401 without leaking the secret', async () => {
  const cases: Array<[Connector, Credentials, string]> = [
    [new BinanceThConnector(), { apiKey: 'bth-key', apiSecret: 'bth-secret-value' }, 'bth-secret-value'],
    [
      new OkxTrConnector(),
      { apiKey: 'oktr-key', apiSecret: 'oktr-secret-value', passphrase: 'oktr-pass-value' },
      'oktr-secret-value',
    ],
    [
      new KuCoinTrConnector(),
      { apiKey: 'kctr-key', apiSecret: 'kctr-secret-value', passphrase: 'kctr-pass-value' },
      'kctr-secret-value',
    ],
    [new BybitTrConnector(), { apiKey: 'bbtr-key', apiSecret: 'bbtr-secret-value' }, 'bbtr-secret-value'],
  ];
  for (const [connector, credentials, secret] of cases) {
    const http = new MockHttpClient(() => jsonBody({ message: `bad credentials ${secret}` }, 401));
    await assert.rejects(
      connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER }),
      (error: unknown) => {
        const text = JSON.stringify(error, Object.getOwnPropertyNames(error as object));
        assert.ok(!text.includes(secret), 'secret must not appear in the error');
        assert.match((error as Error).message, /rejected the credentials/);
        return true;
      },
    );
  }
});

test('BINANCE_TH signs query strings and reads balances, trades and capital history', async () => {
  const connector = new BinanceThConnector();
  const credentials: Credentials = { apiKey: 'bth-key', apiSecret: 'bth-secret', symbol: 'BTCTHB' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.binance.th');
    assert.equal(request.headers?.['X-MBX-APIKEY'], 'bth-key');
    const query = url.search.slice(1);
    const index = query.lastIndexOf('&signature=');
    assert.ok(index > 0);
    assert.equal(
      query.slice(index + '&signature='.length),
      createHmac('sha256', 'bth-secret').update(query.slice(0, index)).digest('hex'),
    );
    if (url.pathname === '/api/v1/accountV2') {
      return jsonBody({
        canTrade: true,
        balances: [
          { asset: 'THB', free: '1000', locked: '100' },
          { asset: 'BTC', free: '0.5', locked: '0' },
          { asset: 'ETH', free: '0', locked: '0' },
        ],
      });
    }
    if (url.pathname === '/api/v1/userTrades') {
      assert.equal(url.searchParams.get('symbol'), 'BTCTHB');
      return jsonBody([
        {
          symbol: 'BTCTHB',
          id: 28457,
          orderId: 100234,
          price: '2000000',
          qty: '0.1',
          quoteQty: '200000',
          commission: '0.0001',
          commissionAsset: 'BTC',
          time: TS,
          isBuyer: true,
        },
      ]);
    }
    if (url.pathname === '/api/v1/capital/deposit/history') {
      return jsonBody([{ id: '1', amount: '0.25', coin: 'BTC', network: 'BTC', status: 1, insertTime: TS }]);
    }
    if (url.pathname === '/api/v1/capital/withdraw/history') {
      return jsonBody([
        {
          id: '2',
          amount: '500',
          coin: 'THB',
          network: 'FIAT',
          status: 6,
          applyTime: '2026-12-14 10:00:00',
          transactionFee: '15',
        },
      ]);
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  const connected = await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal(connected.status, 'connected');
  assert.deepEqual(await connector.listAccounts(context), [
    {
      id: 'binanceth-main',
      brokerId: 'BINANCE_TH',
      name: 'Binance TH account',
      type: 'crypto',
      currency: 'THB',
      isDemo: false,
      status: 'active',
    },
  ]);
  const balances = await connector.getBalances(context, 'binanceth-main');
  assert.equal(balances.length, 2);
  assert.equal(balances.find((balance) => balance.currency === 'THB')?.cash, '1100');
  assert.equal(balances.find((balance) => balance.currency === 'THB')?.buyingPower, '1000');
  const positions = await connector.getPositions(context, 'binanceth-main');
  assert.equal(positions.find((position) => position.symbol === 'BTC')?.quantity, '0.5');
  const transactions = await connector.getTransactions(context, 'binanceth-main', { limit: 10 });
  assert.equal(transactions.length, 3);
  const buy = transactions.find((tx) => tx.type === 'buy');
  assert.equal(buy?.amount, '-200000');
  assert.equal(buy?.currency, 'THB');
  assert.equal(buy?.fee, '0.0001');
  assert.equal(transactions.find((tx) => tx.type === 'deposit')?.amount, '0.25');
  const withdrawal = transactions.find((tx) => tx.type === 'withdrawal');
  assert.equal(withdrawal?.amount, '-500');
  assert.equal(withdrawal?.fee, '15');
  assert.equal(withdrawal?.status, 'settled');
});

test('BINANCE_TH without a symbol skips symbol-scoped trades but keeps capital history', async () => {
  const connector = new BinanceThConnector();
  const credentials: Credentials = { apiKey: 'bth-key', apiSecret: 'bth-secret' };
  const paths: string[] = [];
  const http = new MockHttpClient((_request, url) => {
    paths.push(url.pathname);
    if (url.pathname === '/api/v1/capital/deposit/history') return jsonBody([]);
    if (url.pathname === '/api/v1/capital/withdraw/history') return jsonBody([]);
    return jsonBody({}, 404);
  });
  const transactions = await connector.getTransactions({ http, credentials, clock, userId: USER }, 'binanceth-main');
  assert.deepEqual(transactions, []);
  assert.ok(!paths.includes('/api/v1/userTrades'));
});

test('OKX_TR signs OK-ACCESS headers against tr.okx.com and reads balance and spot fills', async () => {
  const connector = new OkxTrConnector();
  const credentials: Credentials = { apiKey: 'oktr-key', apiSecret: 'oktr-secret', passphrase: 'oktr-pass' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'tr.okx.com');
    assert.equal(request.headers?.['OK-ACCESS-KEY'], 'oktr-key');
    assert.equal(request.headers?.['OK-ACCESS-PASSPHRASE'], 'oktr-pass');
    const timestamp = request.headers?.['OK-ACCESS-TIMESTAMP'];
    assert.equal(timestamp, '2026-12-15T12:00:00.000Z');
    const expected = createHmac('sha256', 'oktr-secret')
      .update(`${timestamp}GET${url.pathname}${url.search}`)
      .digest('base64');
    assert.equal(request.headers?.['OK-ACCESS-SIGN'], expected);
    if (url.pathname === '/api/v5/account/balance') {
      return jsonBody({
        code: '0',
        msg: '',
        data: [
          {
            totalEq: '6000',
            details: [
              { ccy: 'TRY', eq: '5000', cashBal: '4900', availBal: '4500', frozenBal: '500', eqUsd: '150' },
              { ccy: 'BTC', eq: '0.1', cashBal: '0.1', availBal: '0.1', frozenBal: '0', eqUsd: '5850' },
            ],
          },
        ],
      });
    }
    if (url.pathname === '/api/v5/trade/fills-history') {
      assert.equal(url.searchParams.get('instType'), 'SPOT');
      return jsonBody({
        code: '0',
        msg: '',
        data: [
          {
            side: 'buy',
            fillSz: '0.01',
            fillPx: '2000000',
            fee: '-0.00001',
            feeCcy: 'BTC',
            instType: 'SPOT',
            instId: 'BTC-TRY',
            billId: '680800019754098688',
            fillTime: String(TS),
            tradeId: '744876980',
            ts: String(TS),
          },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal((await connector.listAccounts(context))[0]?.id, 'okxtr-main');
  const balances = await connector.getBalances(context, 'okxtr-main');
  assert.equal(balances.find((balance) => balance.currency === 'TRY')?.cash, '5000');
  assert.equal(balances.find((balance) => balance.currency === 'TRY')?.buyingPower, '4500');
  const positions = await connector.getPositions(context, 'okxtr-main');
  assert.equal(positions.find((position) => position.symbol === 'BTC')?.quantity, '0.1');
  const transactions = await connector.getTransactions(context, 'okxtr-main', { limit: 10 });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0]?.type, 'buy');
  assert.equal(transactions[0]?.currency, 'TRY');
  assert.equal(transactions[0]?.amount, '-20000');
  assert.equal(transactions[0]?.fee, '-0.00001');
});

test('KUCOIN_TR signs KC-API headers against api.kucoin.tr and reads accounts, ledgers and withdrawals', async () => {
  const connector = new KuCoinTrConnector();
  const credentials: Credentials = { apiKey: 'kctr-key', apiSecret: 'kctr-secret', passphrase: 'kctr-pass' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.kucoin.tr');
    assert.equal(request.headers?.['KC-API-KEY'], 'kctr-key');
    assert.equal(request.headers?.['KC-API-KEY-VERSION'], '2');
    const timestamp = request.headers?.['KC-API-TIMESTAMP'];
    assert.ok(timestamp);
    const expected = createHmac('sha256', 'kctr-secret')
      .update(`${timestamp}GET${url.pathname}${url.search}`)
      .digest('base64');
    assert.equal(request.headers?.['KC-API-SIGN'], expected);
    assert.equal(
      request.headers?.['KC-API-PASSPHRASE'],
      createHmac('sha256', 'kctr-secret').update('kctr-pass').digest('base64'),
    );
    if (url.pathname === '/api/v1/accounts') {
      return jsonBody({
        code: '200000',
        data: [
          { id: 'a1', currency: 'TRY', type: 'main', balance: '1000', available: '900', holds: '100' },
          { id: 'a2', currency: 'TRY', type: 'trade', balance: '500', available: '500', holds: '0' },
          { id: 'a3', currency: 'BTC', type: 'trade_hf', balance: '0.2', available: '0.2', holds: '0' },
        ],
      });
    }
    if (url.pathname === '/api/v1/hf/accounts/ledgers') {
      return jsonBody({
        code: '200000',
        data: [
          {
            id: 101,
            currency: 'BTC',
            amount: '0.01',
            fee: '0',
            balance: '0.2',
            accountType: 'TRADE_HF',
            bizType: 'TRADE_EXCHANGE',
            direction: 'in',
            createdAt: TS,
          },
          {
            id: 102,
            currency: 'TRY',
            amount: '20000',
            fee: '20',
            balance: '1500',
            accountType: 'TRADE_HF',
            bizType: 'TRADE_EXCHANGE',
            direction: 'out',
            createdAt: TS,
          },
        ],
      });
    }
    if (url.pathname === '/api/v1/withdrawals') {
      return jsonBody({
        code: '200000',
        data: {
          currentPage: 1,
          pageSize: 100,
          totalNum: 1,
          totalPage: 1,
          items: [
            {
              id: 'w1',
              currency: 'BTC',
              chain: 'BTC',
              amount: '0.05',
              fee: '0.0002',
              status: 'SUCCESS',
              createdAt: TS,
            },
          ],
        },
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal((await connector.listAccounts(context))[0]?.id, 'kucointr-main');
  const balances = await connector.getBalances(context, 'kucointr-main');
  assert.equal(balances.find((balance) => balance.currency === 'TRY')?.cash, '1500');
  assert.equal(balances.find((balance) => balance.currency === 'TRY')?.buyingPower, '1400');
  const positions = await connector.getPositions(context, 'kucointr-main');
  assert.equal(positions.find((position) => position.symbol === 'BTC')?.quantity, '0.2');
  const transactions = await connector.getTransactions(context, 'kucointr-main', { limit: 10 });
  assert.equal(transactions.length, 3);
  assert.equal(transactions.find((tx) => tx.id === 'kucointr-ledger-101')?.amount, '0.01');
  assert.equal(transactions.find((tx) => tx.id === 'kucointr-ledger-102')?.amount, '-20000');
  const withdrawal = transactions.find((tx) => tx.type === 'withdrawal');
  assert.equal(withdrawal?.amount, '-0.05');
  assert.equal(withdrawal?.status, 'settled');
});

test('KUCOIN_TR supports keyVersion 3 header', async () => {
  const connector = new KuCoinTrConnector();
  const credentials: Credentials = {
    apiKey: 'kctr-key',
    apiSecret: 'kctr-secret',
    passphrase: 'kctr-pass',
    keyVersion: '3',
  };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.['KC-API-KEY-VERSION'], '3');
    if (url.pathname === '/api/v1/accounts') return jsonBody({ code: '200000', data: [] });
    return jsonBody({}, 404);
  });
  const connected = await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal(connected.status, 'connected');
  if (connected.status === 'connected') assert.equal(connected.credentials.keyVersion, '3');
});

test('BYBIT_TR signs X-BAPI headers against api.bybit.tr and merges Unified and Funding balances', async () => {
  const connector = new BybitTrConnector();
  const credentials: Credentials = { apiKey: 'bbtr-key', apiSecret: 'bbtr-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.bybit.tr');
    assert.equal(request.headers?.['X-BAPI-API-KEY'], 'bbtr-key');
    assert.equal(request.headers?.['X-BAPI-RECV-WINDOW'], '5000');
    const timestamp = request.headers?.['X-BAPI-TIMESTAMP'];
    assert.ok(timestamp);
    const expected = createHmac('sha256', 'bbtr-secret')
      .update(`${timestamp}bbtr-key5000${url.search.slice(1)}`)
      .digest('hex');
    assert.equal(request.headers?.['X-BAPI-SIGN'], expected);
    if (url.pathname === '/v5/account/wallet-balance') {
      assert.equal(url.searchParams.get('accountType'), 'UNIFIED');
      return jsonBody({
        retCode: 0,
        retMsg: 'OK',
        result: {
          list: [
            {
              totalEquity: '6000',
              coin: [
                { coin: 'TRY', walletBalance: '1000', availableToWithdraw: '800', locked: '200', usdValue: '30' },
                { coin: 'BTC', walletBalance: '0.1', availableToWithdraw: '0.1', locked: '0', usdValue: '5850' },
              ],
            },
          ],
        },
      });
    }
    if (url.pathname === '/v5/asset/transfer/query-account-coins-balance') {
      assert.equal(url.searchParams.get('accountType'), 'FUND');
      return jsonBody({
        retCode: 0,
        retMsg: 'OK',
        result: {
          accountType: 'FUND',
          balance: [
            { coin: 'TRY', walletBalance: '500', transferBalance: '500' },
            { coin: 'USDT', walletBalance: '25', transferBalance: '25' },
          ],
        },
      });
    }
    if (url.pathname === '/v5/account/transaction-log') {
      assert.equal(url.searchParams.get('accountType'), 'UNIFIED');
      assert.equal(url.searchParams.get('limit'), '50');
      return jsonBody({
        retCode: 0,
        retMsg: 'OK',
        result: {
          nextPageCursor: '',
          list: [
            {
              id: 'log-1',
              symbol: 'BTCTRY',
              category: 'spot',
              side: 'Buy',
              transactionTime: String(TS),
              type: 'TRADE',
              qty: '0.01',
              currency: 'TRY',
              tradePrice: '2000000',
              fee: '20',
              cashFlow: '-20000',
              change: '-20020',
            },
            {
              id: 'log-2',
              symbol: '',
              category: 'spot',
              side: 'None',
              transactionTime: String(TS),
              type: 'TRANSFER_IN',
              qty: '500',
              currency: 'TRY',
              tradePrice: '',
              fee: '0',
              cashFlow: '500',
              change: '500',
            },
          ],
        },
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal((await connector.listAccounts(context))[0]?.id, 'bybittr-main');
  const balances = await connector.getBalances(context, 'bybittr-main');
  assert.equal(balances.find((balance) => balance.currency === 'TRY')?.cash, '1500');
  assert.equal(balances.find((balance) => balance.currency === 'TRY')?.buyingPower, '1300');
  assert.equal(balances.find((balance) => balance.currency === 'USDT')?.cash, '25');
  const positions = await connector.getPositions(context, 'bybittr-main');
  assert.equal(positions.find((position) => position.symbol === 'BTC')?.quantity, '0.1');
  const transactions = await connector.getTransactions(context, 'bybittr-main', { limit: 10 });
  assert.equal(transactions.length, 2);
  const buy = transactions.find((tx) => tx.type === 'buy');
  assert.equal(buy?.amount, '-20020');
  assert.equal(buy?.price, '2000000');
  assert.equal(buy?.quantity, '0.01');
  assert.equal(transactions.find((tx) => tx.type === 'transfer')?.amount, '500');
});
