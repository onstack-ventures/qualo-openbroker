import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify as cryptoVerify } from 'node:crypto';
import { test } from 'node:test';
import { ExtendedConnector } from '../src/connectors/extended/index.js';
import { LighterConnector } from '../src/connectors/lighter/index.js';
import { NovigConnector } from '../src/connectors/novig/index.js';
import type { Credentials } from '../src/core/types.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const USER = 'user-1';

test('batch 23 perp/prediction connectors are read-only with icons and docs', () => {
  for (const connector of [new ExtendedConnector(), new LighterConnector(), new NovigConnector()]) {
    assert.deepEqual(connector.metadata.capabilities, { read: true, write: false });
    assert.equal(connector.metadata.version, '1.0.0');
    assert.ok(connector.metadata.documentationUrl);
    assert.equal(connector.metadata.icon, `assets/icons/${connector.metadata.id}.svg`);
  }
});

test('EXTENDED uses X-Api-Key only and reads balance, positions and history', async () => {
  const connector = new ExtendedConnector();
  const credentials: Credentials = { apiKey: 'ext-key' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.starknet.extended.exchange');
    assert.equal(request.headers?.['X-Api-Key'], 'ext-key');
    assert.ok(request.headers?.['User-Agent']);
    if (url.pathname === '/api/v1/user/positions') {
      return jsonBody({
        status: 'OK',
        data: [
          {
            id: 7,
            accountId: 1,
            market: 'BTC-USD',
            status: 'OPENED',
            side: 'SHORT',
            size: '0.1',
            value: '4000',
            openPrice: '41000',
            markPrice: '40000',
            unrealisedPnl: '100',
            updatedAt: 1797336000000,
          },
        ],
      });
    }
    if (url.pathname === '/api/v1/user/balance') {
      return jsonBody({
        status: 'OK',
        data: {
          collateralName: 'USDC',
          balance: '13500',
          equity: '13600',
          availableForTrade: '1200',
          unrealisedPnl: '100',
          updatedTime: 1797336000000,
        },
      });
    }
    if (url.pathname === '/api/v1/user/trades') {
      return jsonBody({
        status: 'OK',
        data: [
          {
            id: 11,
            market: 'BTC-USD',
            side: 'SELL',
            price: '40000',
            qty: '0.1',
            value: '4000',
            fee: '1',
            tradeType: 'TRADE',
            createdTime: 1797336000000,
          },
        ],
      });
    }
    if (url.pathname === '/api/v1/user/assetOperations') {
      return jsonBody({
        status: 'OK',
        data: [
          { id: 'op1', type: 'DEPOSIT', status: 'COMPLETED', amount: '500', fee: '0', asset: 1, time: 1797249600000 },
          { id: 'op2', type: 'WITHDRAWAL', status: 'COMPLETED', amount: '-200', fee: '0.1', asset: 1, time: 1797163200000 },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'extended-main');
  assert.equal(balances[0]?.currency, 'USDC');
  assert.equal(balances[0]?.cash, '13500');
  assert.equal(balances[0]?.buyingPower, '1200');
  assert.equal(balances[0]?.marketValue, '100');
  assert.equal(balances[0]?.totalValue, '13600');
  const positions = await connector.getPositions(context, 'extended-main');
  assert.equal(positions[0]?.side, 'short');
  assert.equal(positions[0]?.quantity, '0.1');
  assert.equal(positions[0]?.price, '40000');
  assert.equal(positions[0]?.averagePrice, '41000');
  assert.equal(positions[0]?.costBasis, '4100');
  assert.equal(positions[0]?.unrealizedPnl, '100');
  const transactions = await connector.getTransactions(context, 'extended-main', { limit: 10 });
  assert.equal(transactions.length, 3);
  assert.equal(transactions.find((tx) => tx.type === 'sell')?.amount, '4000');
  assert.equal(transactions.find((tx) => tx.type === 'deposit')?.amount, '500');
  assert.equal(transactions.find((tx) => tx.type === 'withdrawal')?.amount, '-200');
});

test('EXTENDED treats a 404 balance as zero and refuses Stark keys and redacts 401s', async () => {
  const connector = new ExtendedConnector();
  const zeroHttp = new MockHttpClient((_request, url) => {
    if (url.pathname === '/api/v1/user/balance') return jsonBody({ status: 'ERROR' }, 404);
    return jsonBody({ status: 'OK', data: [] });
  });
  const balances = await connector.getBalances(
    { http: zeroHttp, credentials: { apiKey: 'ext-key' }, clock, userId: USER },
    'extended-main',
  );
  assert.equal(balances[0]?.cash, '0');
  assert.match(balances[0]?.fieldNotes?.cash ?? '', /404/);

  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { apiKey: 'ext-key', starkPrivateKey: 'secret' } },
      http: zeroHttp,
      clock,
      userId: USER,
    }),
    /do not supply a Stark private key/,
  );

  const unauthorized = new MockHttpClient(() => jsonBody({ message: 'bad key ext-secret-key' }, 401));
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { apiKey: 'ext-secret-key' } },
      http: unauthorized,
      clock,
      userId: USER,
    }),
    (error: unknown) => {
      assert.ok(!JSON.stringify(error).includes('ext-secret-key'));
      assert.ok(!(error as Error).message.includes('ext-secret-key'));
      return true;
    },
  );
});

const LIGHTER_TOKEN = 'ro:123:single:1893456000:abcdef0123';

function lighterAccount(): Record<string, unknown> {
  return {
    code: 200,
    total: 1,
    accounts: [
      {
        account_index: 123,
        index: 123,
        l1_address: '0xabc',
        collateral: '5000',
        available_balance: '4000',
        total_asset_value: '5100',
        positions: [
          {
            market_id: 1,
            symbol: 'BTC',
            sign: -1,
            position: '-0.5',
            avg_entry_price: '62000',
            position_value: '-30000',
            unrealized_pnl: '1000',
          },
        ],
        assets: [{ symbol: 'ETH', asset_id: 1, balance: '2', locked_balance: '0.5' }],
      },
    ],
  };
}

test('LIGHTER accepts only ro: tokens and reads account, positions and history', async () => {
  const connector = new LighterConnector();
  const credentials: Credentials = { accessToken: LIGHTER_TOKEN };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'mainnet.zklighter.elliot.ai');
    assert.equal(request.headers?.Authorization, LIGHTER_TOKEN);
    if (url.pathname === '/api/v1/account') {
      assert.equal(url.searchParams.get('by'), 'index');
      assert.equal(url.searchParams.get('value'), '123');
      return jsonBody(lighterAccount());
    }
    if (url.pathname === '/api/v1/trades') {
      assert.equal(url.searchParams.get('account_index'), '123');
      assert.equal(url.searchParams.get('sort_by'), 'timestamp');
      return jsonBody({
        code: 200,
        trades: [
          {
            trade_id: 9,
            trade_id_str: '9',
            market_symbol: 'BTC',
            size: '0.5',
            price: '62000',
            usd_amount: '31000',
            ask_account_id: 123,
            bid_account_id: 999,
            timestamp: 1797336000000,
          },
        ],
      });
    }
    if (url.pathname === '/api/v1/deposit/history') {
      assert.equal(url.searchParams.get('l1_address'), '0xabc');
      return jsonBody({
        code: 200,
        deposits: [{ id: 'd1', amount: '1000', timestamp: 1797249600000, status: 'completed', asset_id: 3 }],
        cursor: '',
      });
    }
    if (url.pathname === '/api/v1/withdraw/history') {
      return jsonBody({
        code: 200,
        withdraws: [{ id: 'w1', amount: '250', timestamp: 1797163200000, status: 'completed', asset_id: 3 }],
        cursor: '',
      });
    }
    if (url.pathname === '/api/v1/transfer/history') {
      return jsonBody({
        code: 200,
        transfers: [
          { id: 't1', amount: '100', timestamp: 1797076800000, type: 'L2TransferOutflow', asset_id: 3, fee: '0' },
        ],
        cursor: '',
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  const balances = await connector.getBalances(context, 'lighter-main');
  assert.equal(balances.find((b) => b.currency === 'USDC')?.cash, '5000');
  assert.equal(balances.find((b) => b.currency === 'USDC')?.buyingPower, '4000');
  assert.equal(balances.find((b) => b.currency === 'USDC')?.totalValue, '5100');
  assert.equal(balances.find((b) => b.currency === 'ETH')?.buyingPower, '1.5');
  const positions = await connector.getPositions(context, 'lighter-main');
  assert.equal(positions[0]?.side, 'short');
  assert.equal(positions[0]?.quantity, '0.5');
  assert.equal(positions[0]?.averagePrice, '62000');
  assert.equal(positions[0]?.costBasis, '31000');
  assert.equal(positions[0]?.marketValue, '30000');
  assert.equal(positions[0]?.unrealizedPnl, '1000');
  assert.equal(positions[0]?.price, null);
  const transactions = await connector.getTransactions(context, 'lighter-main', { limit: 10 });
  assert.equal(transactions.length, 4);
  assert.equal(transactions.find((tx) => tx.type === 'sell')?.amount, '31000');
  assert.equal(transactions.find((tx) => tx.type === 'deposit')?.amount, '1000');
  assert.equal(transactions.find((tx) => tx.type === 'withdrawal')?.amount, '-250');
  assert.equal(transactions.find((tx) => tx.type === 'transfer')?.amount, '-100');
});

test('LIGHTER rejects API-key auth tokens, expired ro: tokens and redacts 401s', async () => {
  const connector = new LighterConnector();
  const http = new MockHttpClient(() => jsonBody({ message: `bad ${LIGHTER_TOKEN}` }, 401));
  for (const accessToken of ['1893456000:123:4:abcdef', 'ro:123:single:1000000000:abcdef', 'api-private-key']) {
    await assert.rejects(
      connector.connect({
        auth: { type: 'credentials', credentials: { accessToken } },
        http,
        clock,
        userId: USER,
      }),
      /read-only|expired/,
    );
  }
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { accessToken: LIGHTER_TOKEN } },
      http,
      clock,
      userId: USER,
    }),
    (error: unknown) => !JSON.stringify(error).includes(LIGHTER_TOKEN),
  );
});

test('LIGHTER all-scope tokens list sub-accounts', async () => {
  const connector = new LighterConnector();
  const credentials: Credentials = { accessToken: 'ro:123:all:1893456000:abcdef0123' };
  const http = new MockHttpClient((_request, url) => {
    if (url.pathname === '/api/v1/account') return jsonBody(lighterAccount());
    if (url.pathname === '/api/v1/accountsByL1Address') {
      assert.equal(url.searchParams.get('l1_address'), '0xabc');
      return jsonBody({ code: 200, sub_accounts: [{ index: 123 }, { index: 456, name: 'Desk' }] });
    }
    return jsonBody({}, 404);
  });
  const accounts = await connector.listAccounts({ http, credentials, clock, userId: USER });
  assert.deepEqual(
    accounts.map((account) => account.id),
    ['lighter-123', 'lighter-456'],
  );
});

function novigKeyPair(algorithm: 'ed25519' | 'ec'): { privateKey: string; publicKey: ReturnType<typeof generateKeyPairSync>['publicKey'] } {
  const pair =
    algorithm === 'ed25519'
      ? generateKeyPairSync('ed25519')
      : generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    privateKey: pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicKey: pair.publicKey,
  };
}

test('NOVIG signs NOVIG-V3 requests, verifies scope and reads subaccount data', async () => {
  const connector = new NovigConnector();
  const { privateKey, publicKey } = novigKeyPair('ed25519');
  const credentials: Credentials = { apiKeyId: 'mgmt-read-1', privateKey };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.novig.com');
    assert.equal(request.headers?.['Novig-Key-Id'], 'mgmt-read-1');
    const timestamp = request.headers?.['Novig-Timestamp'] ?? '';
    const signature = request.headers?.['Novig-Signature'] ?? '';
    const canonical = [
      'NOVIG-V3',
      timestamp,
      'GET',
      url.pathname,
      url.search.slice(1),
      createHash('sha256').update('').digest('hex'),
    ].join('\n');
    assert.ok(cryptoVerify(null, Buffer.from(canonical, 'utf8'), publicKey, Buffer.from(signature, 'base64')));
    if (url.pathname === '/v3/keys/mgmt-read-1') {
      return jsonBody({ keyId: 'mgmt-read-1', scope: 'management::read', algorithm: 'Ed25519' });
    }
    if (url.pathname === '/v3/account/subaccounts') {
      return jsonBody([{ keyId: 'sub-1', label: 'Desk 1', balance: '1234.50000' }]);
    }
    if (url.pathname === '/v3/account/subaccounts/sub-1/balance') {
      return jsonBody({ balance: '100.00000' });
    }
    if (url.pathname === '/v3/portfolio/positions') {
      return jsonBody({
        'sub-1': [{ cost: '6.665', marketId: 'm1', outcomeId: 'o1', qty: 1000, last: '0.7' }],
      });
    }
    if (url.pathname === '/v3/portfolio/fills') {
      return jsonBody({
        'sub-1': {
          items: [
            { cost: '6.665', fillId: 'f1', marketId: 'm1', orderId: 'ord1', outcomeId: 'o1', qty: 1000, taker: true, ts: 1797336000000, fee: '0.01' },
          ],
        },
      });
    }
    if (url.pathname === '/v3/account/subaccounts/sub-1/transactions') {
      return jsonBody({
        items: [
          { id: 'l1', kind: 'FILL', amount: '-6.665', ts: 1797336000000 },
          { id: 'l2', kind: 'TRANSFER_IN', amount: '50', ts: 1797249600000 },
          { id: 'l3', kind: 'SETTLEMENT', amount: '10', ts: 1797163200000, ref: 'o1' },
        ],
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  const connected = await connector.connect({
    auth: { type: 'credentials', credentials },
    http,
    clock,
    userId: USER,
  });
  assert.equal(connected.status, 'connected');
  const accounts = await connector.listAccounts(context);
  assert.deepEqual(accounts.map((account) => account.id), ['sub-1']);
  const balances = await connector.getBalances(context, 'sub-1');
  assert.equal(balances[0]?.cash, '100');
  // 1000 contracts × 0.7 × $0.01 = $7.
  assert.equal(balances[0]?.marketValue, '7');
  assert.equal(balances[0]?.totalValue, '107');
  const positions = await connector.getPositions(context, 'sub-1');
  assert.equal(positions[0]?.quantity, '1000');
  assert.equal(positions[0]?.price, '0.007');
  assert.equal(positions[0]?.averagePrice, '0.006665');
  assert.equal(positions[0]?.costBasis, '6.665');
  assert.equal(positions[0]?.marketValue, '7');
  assert.equal(positions[0]?.unrealizedPnl, '0.335');
  const transactions = await connector.getTransactions(context, 'sub-1', { limit: 10 });
  assert.equal(transactions.length, 3);
  const fill = transactions.find((tx) => tx.type === 'buy');
  assert.equal(fill?.amount, '-6.665');
  assert.equal(fill?.price, '0.006665');
  assert.equal(fill?.fee, '0.01');
  assert.equal(transactions.find((tx) => tx.type === 'transfer')?.amount, '50');
  assert.equal(transactions.find((tx) => tx.description?.includes('settlement'))?.amount, '10');
});

test('NOVIG rejects over-privileged scopes, supports P-256 and maps 451', async () => {
  const connector = new NovigConnector();
  const ed = novigKeyPair('ed25519');
  const managementHttp = new MockHttpClient((_request, url) => {
    if (url.pathname.startsWith('/v3/keys/')) return jsonBody({ scope: 'management', algorithm: 'Ed25519' });
    return jsonBody({}, 404);
  });
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { apiKeyId: 'mgmt-1', privateKey: ed.privateKey } },
      http: managementHttp,
      clock,
      userId: USER,
    }),
    /over-privileged/,
  );

  const p256 = novigKeyPair('ec');
  const p256Http = new MockHttpClient((request, url) => {
    const timestamp = request.headers?.['Novig-Timestamp'] ?? '';
    const signature = request.headers?.['Novig-Signature'] ?? '';
    const canonical = [
      'NOVIG-V3',
      timestamp,
      'GET',
      url.pathname,
      url.search.slice(1),
      createHash('sha256').update('').digest('hex'),
    ].join('\n');
    assert.ok(
      cryptoVerify('sha256', Buffer.from(canonical, 'utf8'), { key: p256.publicKey, dsaEncoding: 'der' }, Buffer.from(signature, 'base64')),
    );
    if (url.pathname.startsWith('/v3/keys/')) return jsonBody({ scope: 'management::read', algorithm: 'P-256' });
    if (url.pathname === '/v3/account/subaccounts') return jsonBody([]);
    return jsonBody({}, 404);
  });
  await connector.connect({
    auth: { type: 'credentials', credentials: { apiKeyId: 'mgmt-read-2', privateKey: p256.privateKey } },
    http: p256Http,
    clock,
    userId: USER,
  });

  const geoHttp = new MockHttpClient(() => jsonBody({ code: 'GEOLOCATION_BLOCKED_NETWORK' }, 451));
  await assert.rejects(
    connector.listAccounts({
      http: geoHttp,
      credentials: { apiKeyId: 'mgmt-read-1', privateKey: ed.privateKey },
      clock,
      userId: USER,
    }),
    /location checks \(HTTP 451\)/,
  );

  const unauthorized = new MockHttpClient(() => jsonBody({ message: 'bad signature' }, 401));
  await assert.rejects(
    connector.listAccounts({
      http: unauthorized,
      credentials: { apiKeyId: 'mgmt-read-1', privateKey: ed.privateKey },
      clock,
      userId: USER,
    }),
    (error: unknown) => !JSON.stringify(error).includes('PRIVATE KEY'),
  );
});
