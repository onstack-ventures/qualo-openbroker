import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDefaultRegistry } from '../src/index.js';

const BATCH_IDS = [
  'ARIES',
  'PAYSERA',
  'BINANCE_TH',
  'OKX_TR',
  'KUCOIN_TR',
  'BYBIT_TR',
  'COINCATCH',
  'FMFW',
  'YOBIT',
  'EXTENDED',
  'LIGHTER',
  'NOVIG',
];

test('batch 23 connectors are registered read-only', () => {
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
