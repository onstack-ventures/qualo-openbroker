import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AriesConnector } from '../src/connectors/aries/index.js';
import { PayseraConnector } from '../src/connectors/paysera/index.js';
import type { Credentials } from '../src/core/types.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const USER = 'user-1';

test('ARIES and PAYSERA metadata are read-only with icons and docs', () => {
  const aries = new AriesConnector();
  assert.equal(aries.metadata.id, 'ARIES');
  assert.deepEqual(aries.metadata.capabilities, { read: true, write: false });
  assert.equal(aries.metadata.version, '1.0.0');
  assert.equal(aries.metadata.icon, 'assets/icons/ARIES.svg');
  assert.ok(aries.metadata.documentationUrl?.includes('aries.com'));

  const paysera = new PayseraConnector();
  assert.equal(paysera.metadata.id, 'PAYSERA');
  assert.deepEqual(paysera.metadata.capabilities, { read: true, write: false });
  assert.equal(paysera.metadata.version, '1.0.0');
  assert.equal(paysera.metadata.authType, 'credentials');
  assert.equal(paysera.metadata.icon, 'assets/icons/PAYSERA.svg');
  assert.ok(paysera.metadata.documentationUrl?.includes('developers.paysera.com'));
});

test('ARIES exchanges client credentials and reads accounts, balance, positions and order history', async () => {
  const connector = new AriesConnector();
  const credentials: Credentials = { clientId: 'ARI-PERSONAL-TK.test', clientSecret: 'aries-secret' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.aries.com');
    if (url.pathname === '/v1/oauth2/token') {
      assert.equal(request.method, 'POST');
      assert.deepEqual(request.body, {
        grant_type: 'client_credentials',
        client_id: 'ARI-PERSONAL-TK.test',
        client_secret: 'aries-secret',
      });
      return jsonBody({
        access_token: 'aries-access-token',
        token_type: 'Bearer',
        expires_in: 900,
        refresh_token: '',
        scope: 'account:information position:information order:information',
      });
    }
    assert.equal(request.headers?.Authorization, 'Bearer aries-access-token');
    if (url.pathname === '/v2/users/me/accounts') {
      return jsonBody({
        accounts: [
          {
            trading_account_id: '3AF05000',
            broker_account_id: '3AF05000',
            status: 'OPEN',
            is_sim: false,
            account_type: 'INDIVIDUAL',
            account_class: 'MARGIN',
          },
          {
            trading_account_id: 'SIM123',
            broker_account_id: '',
            status: 'OPEN',
            is_sim: true,
            account_type: '',
            account_class: '',
          },
          { trading_account_id: '', broker_account_id: '', status: 'NEW', is_sim: false, account_type: '', account_class: '' },
        ],
      });
    }
    if (url.pathname === '/v2/accounts/3AF05000/balance') {
      // Margin shape: cashBalance omitted, intradayMarginBalance present.
      return jsonBody({
        accountId: '3AF05000',
        balance: '248874.14377781',
        netBuyingPower: '125000.5',
        stockBuyingPower: '125000.5',
        costOfPositions: '180000',
        unrealizedPl: '836.64377781',
        settledFunds: '100000',
        unsettledFunds: '5000',
        amountAvailableToWithdraw: '100000',
        intradayMarginBalance: '7000',
      });
    }
    if (url.pathname === '/v1/accounts/3AF05000/positions') {
      return jsonBody({
        positions: [
          {
            accountId: '3AF05000',
            symbol: 'AAPL',
            securityType: 'EQUITY',
            quantity: '100',
            averagePrice: '170.25',
            price: '175.40',
            unrealizedPl: '515.00',
            marketValue: '17540.00',
            costBasis: '17025.00',
            createdAt: '2026-01-10T16:00:00Z',
          },
          {
            accountId: '3AF05000',
            symbol: 'AAPL261218C00200000',
            securityType: 'OPTION',
            quantity: '-2',
            averagePrice: '3.50',
            price: '2.00',
            unrealizedPl: '300',
            marketValue: '-400',
            costBasis: '-700',
          },
          { accountId: '3AF05000', symbol: 'MSFT', securityType: 'EQUITY', quantity: '0' },
        ],
      });
    }
    if (url.pathname === '/v2/accounts/3AF05000/orders/history') {
      assert.ok(url.searchParams.get('from'));
      assert.equal(url.searchParams.get('order_by'), 'desc');
      if (url.searchParams.get('cursor') === '0') {
        return jsonBody({
          orders: [
            {
              clOrdId: 'cl-1',
              ordId: 'ord-1',
              accountId: '3AF05000',
              symbol: 'MSFT',
              side: 'SELL',
              type: 'LIMIT',
              qty: '10',
              price: '410.00',
              ordStatus: 'FILLED',
              cumQty: '10',
              leavesQty: '0',
              avgPrice: '410.25',
              currency: 'USD',
              securityType: 'EQUITY',
              category: 'EQUITY',
              legs: [],
              createdAt: '2026-12-10T15:00:00Z',
              updatedAt: '2026-12-10T15:00:12Z',
            },
            {
              clOrdId: 'cl-2',
              ordId: 'ord-2',
              accountId: '3AF05000',
              symbol: 'NVDA',
              side: 'BUY',
              type: 'LIMIT',
              qty: '5',
              price: '100',
              ordStatus: 'CANCELED',
              cumQty: '0',
              leavesQty: '5',
              avgPrice: '0',
              currency: 'USD',
              securityType: 'EQUITY',
              legs: [],
              createdAt: '2026-12-09T15:00:00Z',
              updatedAt: '2026-12-09T16:00:00Z',
            },
          ],
          nextCursor: 42,
        });
      }
      assert.equal(url.searchParams.get('cursor'), '42');
      return jsonBody({
        orders: [
          {
            clOrdId: 'cl-3',
            ordId: 'ord-3',
            accountId: '3AF05000',
            symbol: 'AAPL261218C00200000',
            side: 'BUY',
            type: 'LIMIT',
            qty: '2',
            price: '3.50',
            ordStatus: 'PARTIALLY_FILLED',
            cumQty: '1',
            leavesQty: '1',
            avgPrice: '3.50',
            currency: 'USD',
            securityType: 'OPTION',
            category: 'SINGLE_LEG',
            legs: [],
            createdAt: '2026-12-08T15:00:00Z',
            updatedAt: '2026-12-08T15:01:00Z',
          },
        ],
        nextCursor: 0,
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
  if (connected.status === 'connected') {
    assert.equal(connected.accountCount, 2);
    // Only the long-lived client credentials are stored, never the access token.
    assert.deepEqual(connected.credentials, credentials);
  }

  const accounts = await connector.listAccounts(context);
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0]?.id, '3AF05000');
  assert.equal(accounts[0]?.type, 'margin');
  assert.equal(accounts[0]?.status, 'active');
  assert.equal(accounts[0]?.isDemo, false);
  assert.equal(accounts[1]?.isDemo, true);

  const balances = await connector.getBalances(context, '3AF05000');
  assert.equal(balances[0]?.currency, 'USD');
  assert.equal(balances[0]?.cash, '105000');
  assert.equal(balances[0]?.buyingPower, '125000.5');
  assert.equal(balances[0]?.marketValue, '180836.64377781');
  assert.equal(balances[0]?.totalValue, '248874.14377781');
  assert.ok(balances[0]?.fieldNotes?.cash?.includes('settledFunds'));

  const positions = await connector.getPositions(context, '3AF05000');
  assert.equal(positions.length, 2);
  assert.equal(positions[0]?.symbol, 'AAPL');
  assert.equal(positions[0]?.assetClass, 'equity');
  assert.equal(positions[0]?.quantity, '100');
  assert.equal(positions[0]?.side, 'long');
  assert.equal(positions[0]?.costBasis, '17025');
  assert.equal(positions[1]?.assetClass, 'option');
  assert.equal(positions[1]?.quantity, '2');
  assert.equal(positions[1]?.side, 'short');

  const transactions = await connector.getTransactions(context, '3AF05000', { limit: 10 });
  // The unfilled canceled order is not a transaction; both history pages are read.
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0]?.id, 'aries-cl-1');
  assert.equal(transactions[0]?.type, 'sell');
  assert.equal(transactions[0]?.status, 'settled');
  assert.equal(transactions[0]?.quantity, '10');
  assert.equal(transactions[0]?.price, '410.25');
  assert.equal(transactions[0]?.amount, '4102.5');
  assert.equal(transactions[1]?.type, 'buy');
  assert.equal(transactions[1]?.status, 'pending');
  assert.equal(transactions[1]?.amount, null);
  assert.ok(transactions[1]?.fieldNotes?.amount?.includes('options'));
});

test('ARIES rejects missing credentials and interactive OAuth, and redacts secrets on 401', async () => {
  const connector = new AriesConnector();
  const http = new MockHttpClient(() => jsonBody({}, 404));
  await assert.rejects(
    connector.connect({ auth: { type: 'credentials', credentials: { clientId: 'x' } }, http, clock, userId: USER }),
    /clientId and clientSecret/,
  );
  await assert.rejects(
    connector.connect({ auth: { type: 'oauth', stage: 'begin' }, http, clock, userId: USER }),
    /personal-token client/,
  );

  const secret = 'aries-super-secret-value';
  const failing = new MockHttpClient(() =>
    jsonBody({ error: 'invalid_client', message: `bad secret ${secret}` }, 401),
  );
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { clientId: 'ARI-PERSONAL-TK.test', clientSecret: secret } },
      http: failing,
      clock,
      userId: USER,
    }),
    (error: unknown) => {
      const text = JSON.stringify(error) + String((error as Error).message);
      assert.ok(!text.includes(secret), 'secret must not leak in the error');
      assert.equal((error as { code?: string }).code, 'AUTH_FAILED');
      return true;
    },
  );
});

test('PAYSERA uses Bearer PAT and reads full balance and statements', async () => {
  const connector = new PayseraConnector();
  const credentials: Credentials = { accessToken: 'paysera-pat-token', accountNumber: 'EVP1234567890' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(url.hostname, 'api.paysera.com');
    assert.equal(request.headers?.Authorization, 'Bearer paysera-pat-token');
    assert.equal(request.method ?? 'GET', 'GET');
    if (url.pathname === '/public/account/rest/v1/accounts/EVP1234567890/full-balance') {
      return jsonBody({
        account_number: 'EVP1234567890',
        balance: [
          {
            currency: 'EUR',
            at_disposal: { amount: '1250.00', currency: 'EUR' },
            reserved: { amount: '40.00', currency: 'EUR' },
          },
          {
            currency: 'USD',
            at_disposal: { amount: '10.50', currency: 'USD' },
            reserved: { amount: '0.00', currency: 'USD' },
          },
        ],
      });
    }
    if (url.pathname === '/public/account/rest/v1/accounts/EVP1234567890/statements') {
      assert.ok(url.searchParams.get('from'), 'from is required by Paysera');
      assert.ok(url.searchParams.get('to'));
      return jsonBody({
        statements: [
          {
            id: 123456789,
            type: 'transfer',
            direction: 'out',
            amount: '-2.59',
            currency: 'EUR',
            amount_money: { amount: '-2.59', currency: 'EUR' },
            details: 'Invoice 2026-118',
            account_number: 'EVP1234567890',
            date: 1797242400,
            other_party: { account_number: 'LT123456789012345678', name: 'Example Supplier' },
            transfer_id: 12345678,
            transfer_type: 'out',
          },
          {
            id: 123456790,
            type: 'transfer',
            direction: 'in',
            amount: '500.00',
            currency: 'EUR',
            amount_money: { amount: '500.00', currency: 'EUR' },
            details: 'Salary',
            account_number: 'EVP1234567890',
            date: 1797156000,
            other_party: { name: 'Example Employer' },
            transfer_type: 'in',
          },
        ],
        _metadata: { total: 2, limit: 100, has_next: false, has_previous: false, cursors: { after: 'x' } },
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
  if (connected.status === 'connected') {
    assert.equal(connected.accountCount, 1);
    assert.deepEqual(connected.credentials, credentials);
  }

  const accounts = await connector.listAccounts(context);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0]?.id, 'EVP1234567890');
  assert.equal(accounts[0]?.type, 'cash');
  assert.equal(accounts[0]?.currency, 'EUR');

  const balances = await connector.getBalances(context, 'EVP1234567890');
  assert.equal(balances.length, 2);
  assert.equal(balances[0]?.currency, 'EUR');
  assert.equal(balances[0]?.cash, '1290');
  assert.equal(balances[0]?.buyingPower, '1250');
  assert.equal(balances[0]?.totalValue, '1290');
  assert.equal(balances[0]?.marketValue, null);
  assert.equal(balances[1]?.cash, '10.5');

  assert.deepEqual(await connector.getPositions(context, 'EVP1234567890'), []);

  const transactions = await connector.getTransactions(context, 'EVP1234567890', { limit: 10 });
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0]?.id, 'paysera-123456789');
  assert.equal(transactions[0]?.type, 'withdrawal');
  assert.equal(transactions[0]?.amount, '-2.59');
  assert.equal(transactions[0]?.name, 'Example Supplier');
  assert.equal(transactions[0]?.description, 'Invoice 2026-118');
  assert.equal(transactions[0]?.status, 'settled');
  assert.equal(transactions[1]?.type, 'deposit');
  assert.equal(transactions[1]?.amount, '500');
});

test('PAYSERA rejects missing or malformed credentials and OAuth, and redacts the token on 401', async () => {
  const connector = new PayseraConnector();
  const http = new MockHttpClient(() => jsonBody({}, 404));
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { accessToken: 'tok' } },
      http,
      clock,
      userId: USER,
    }),
    /accessToken.*accountNumber/,
  );
  await assert.rejects(
    connector.connect({
      auth: { type: 'credentials', credentials: { accessToken: 'tok', accountNumber: 'LT123' } },
      http,
      clock,
      userId: USER,
    }),
    /EVP followed by digits/,
  );
  await assert.rejects(
    connector.connect({ auth: { type: 'oauth', stage: 'begin' }, http, clock, userId: USER }),
    /personal access token/,
  );

  const token = 'paysera-super-secret-token';
  const failing = new MockHttpClient(() => jsonBody({ message: `invalid token ${token}` }, 401));
  await assert.rejects(
    connector.getBalances(
      { http: failing, credentials: { accessToken: token, accountNumber: 'EVP1234567890' }, clock, userId: USER },
      'EVP1234567890',
    ),
    (error: unknown) => {
      const text = JSON.stringify(error) + String((error as Error).message);
      assert.ok(!text.includes(token), 'token must not leak in the error');
      assert.equal((error as { code?: string }).code, 'AUTH_FAILED');
      return true;
    },
  );
});
