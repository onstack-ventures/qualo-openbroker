import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StrikeConnector, createDefaultRegistry } from '../src/index.js';
import type { Credentials } from '../src/index.js';
import { MockHttpClient, jsonBody } from './helpers.js';

const clock = (): Date => new Date('2026-12-15T12:00:00.000Z');
const USER = 'user-1';

test('batch 16 connectors are registered read-only', () => {
  const registry = createDefaultRegistry();
  const connector = registry.get('STRIKE');
  assert.ok(connector, 'STRIKE is registered');
  assert.equal(connector.metadata.id, 'STRIKE');
  assert.deepEqual(connector.metadata.capabilities, { read: true, write: false });
  assert.ok(connector.metadata.documentationUrl);
  assert.ok(connector.metadata.icon);
});

test('STRIKE uses a bearer key and reads balances, payouts and paid invoices', async () => {
  const connector = new StrikeConnector();
  const credentials: Credentials = { apiKey: 'st-key' };
  const http = new MockHttpClient((request, url) => {
    assert.equal(request.headers?.Authorization, 'Bearer st-key');
    if (url.pathname === '/v1/balances') {
      return jsonBody([
        {
          currency: 'BTC',
          current: '0.8',
          pending: '0',
          outgoing: '0.1',
          reserved: '0',
          available: '0.8',
          total: '0.9',
          stacks: [{ name: 'Stack', amount: '0.2' }],
        },
        {
          currency: 'USD',
          current: '100.5',
          pending: '0',
          outgoing: '0',
          reserved: '0',
          available: '100.5',
          total: '100.5',
        },
      ]);
    }
    if (url.pathname === '/v1/payouts') {
      assert.equal(url.searchParams.get('$top'), '100');
      return jsonBody({
        items: [
          {
            id: 'p1',
            state: 'COMPLETED',
            created: '2026-12-15T10:00:00.000000Z',
            amount: { amount: '50.00', currency: 'USD' },
            fee: { amount: '1.00', currency: 'USD' },
            reference: 'Rent',
            completed: '2026-12-15T10:05:00.000Z',
          },
        ],
        count: 1,
        isCountUnknown: false,
      });
    }
    if (url.pathname === '/v1/invoices') {
      assert.equal(url.searchParams.get('$top'), '100');
      assert.equal(url.searchParams.get('$orderby'), 'created desc');
      assert.equal(url.searchParams.get('includeTransactions'), 'true');
      return jsonBody({
        items: [
          {
            invoiceId: 'i1',
            amount: { amount: '0.01', currency: 'BTC' },
            state: 'PAID',
            created: '2026-12-15T09:00:00.000000Z',
            description: 'Consulting',
            transactions: [
              {
                transactionId: 't1',
                state: 'COMPLETED',
                amountReceived: { amount: '0.01', currency: 'BTC' },
                created: '2026-12-15T09:05:00.000000Z',
                completed: '2026-12-15T09:06:00.000Z',
              },
            ],
          },
          {
            invoiceId: 'i2',
            amount: { amount: '5.00', currency: 'USD' },
            state: 'UNPAID',
            created: '2026-12-15T08:00:00.000Z',
          },
        ],
        count: 2,
        isCountUnknown: false,
      });
    }
    return jsonBody({}, 404);
  });
  const context = { http, credentials, clock, userId: USER };
  const connected = await connector.connect({ auth: { type: 'credentials', credentials }, http, clock, userId: USER });
  assert.equal(connected.status, 'connected');
  const balances = await connector.getBalances(context, 'strike-main');
  const btc = balances.find((balance) => balance.currency === 'BTC');
  const usd = balances.find((balance) => balance.currency === 'USD');
  assert.equal(btc?.cash, '1.1');
  assert.equal(btc?.buyingPower, '0.8');
  assert.equal(usd?.cash, '100.5');
  const transactions = await connector.getTransactions(context, 'strike-main');
  assert.equal(transactions.length, 2);
  const payout = transactions.find((tx) => tx.type === 'withdrawal');
  const invoice = transactions.find((tx) => tx.type === 'deposit');
  assert.equal(payout?.amount, '-50');
  assert.equal(payout?.fee, '1');
  assert.equal(payout?.status, 'settled');
  assert.equal(payout?.settlementDate, '2026-12-15T10:05:00.000Z');
  assert.equal(invoice?.amount, '0.01');
  assert.equal(invoice?.currency, 'BTC');
  assert.equal(invoice?.status, 'settled');
  assert.equal(invoice?.settlementDate, '2026-12-15T09:06:00.000Z');
});
