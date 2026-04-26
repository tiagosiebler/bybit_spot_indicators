import assert from 'node:assert/strict';
import test from 'node:test';

import type { NormalizedCandle } from '../src/domain/candle.js';
import { InMemoryCandleStore } from '../src/store/candleStore.js';

test('upsert deduplicates candles and detects first close', () => {
  const store = new InMemoryCandleStore();
  const open = candle({ closed: false, exchangeTimestamp: 1000 });
  const closed = candle({ closed: true, exchangeTimestamp: 2000 });

  const first = store.upsert(open);
  assert.equal(first.isNew, true);
  assert.equal(first.becameClosed, false);

  const second = store.upsert(open);
  assert.equal(second.isNew, false);
  assert.equal(second.changed, false);

  const third = store.upsert(closed);
  assert.equal(third.isNew, false);
  assert.equal(third.changed, true);
  assert.equal(third.becameClosed, true);
});

test('upsert skips stale websocket records', () => {
  const store = new InMemoryCandleStore();
  store.upsert(candle({ close: 11, exchangeTimestamp: 2000 }));

  const stale = store.upsert(candle({ close: 9, exchangeTimestamp: 1000 }));

  assert.equal(stale.stale, true);
  assert.equal(store.latest('BTCUSDT', '1', 1)[0]?.close, 11);
});

test('REST resync can overwrite an existing websocket record', () => {
  const store = new InMemoryCandleStore();
  store.upsert(candle({ close: 11, exchangeTimestamp: 2000 }));

  const resync = store.upsert(
    candle({ close: 10.5, exchangeTimestamp: 1000, source: 'rest' }),
  );

  assert.equal(resync.stale, false);
  assert.equal(resync.changed, true);
  assert.equal(store.latest('BTCUSDT', '1', 1)[0]?.close, 10.5);
});

function candle(overrides: Partial<NormalizedCandle> = {}): NormalizedCandle {
  return {
    category: 'spot',
    symbol: 'BTCUSDT',
    interval: '1',
    startTime: 1_700_000_000_000,
    endTime: 1_700_000_059_999,
    open: 10,
    high: 12,
    low: 9,
    close: 10,
    volume: 1,
    turnover: 10,
    closed: false,
    source: 'websocket',
    exchangeTimestamp: 1_700_000_030_000,
    receivedAt: 1_700_000_030_001,
    id: 'spot:BTCUSDT:1:1700000000000',
    ...overrides,
  };
}
