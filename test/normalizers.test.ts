import assert from 'node:assert/strict';
import test from 'node:test';

import { bybitKlineTopic, isBybitKlineEvent, normalizeWsKline } from '../src/exchange/bybit/normalizers.js';

test('builds Bybit V5 kline topic for one minute BTCUSDT spot', () => {
  assert.equal(
    bybitKlineTopic({ category: 'spot', symbol: 'BTCUSDT', interval: '1' }),
    'kline.1.BTCUSDT',
  );
});

test('narrows and normalizes closed Bybit websocket kline events', () => {
  const topic = 'kline.1.BTCUSDT';
  const event = {
    topic,
    type: 'snapshot',
    ts: 1_700_000_060_000,
    data: [
      {
        start: 1_700_000_000_000,
        end: 1_700_000_059_999,
        interval: '1',
        open: '10',
        close: '11',
        high: '12',
        low: '9',
        volume: '2',
        turnover: '21',
        confirm: true,
        timestamp: 1_700_000_060_000,
      },
    ],
    cts: 1_700_000_060_000,
    wsKey: 'v5SpotPublic',
  };

  assert.equal(isBybitKlineEvent(event, topic), true);
  if (!isBybitKlineEvent(event, topic)) {
    throw new Error('expected kline event');
  }

  const first = event.data[0];
  assert.ok(first);

  const candle = normalizeWsKline(first, {
    category: 'spot',
    symbol: 'BTCUSDT',
    interval: '1',
  });

  assert.equal(candle.closed, true);
  assert.equal(candle.close, 11);
  assert.equal(candle.id, 'spot:BTCUSDT:1:1700000000000');
});
