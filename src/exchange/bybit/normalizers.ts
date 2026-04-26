import type {
  CategoryV5,
  KlineIntervalV3,
  OHLCVKlineV5,
  WSKlineEventV5,
  WSKlineV5,
} from 'bybit-api';
import { isWsEventV5 } from 'bybit-api';

import { candleId, type NormalizedCandle } from '../../domain/candle.js';

export interface BybitMarketScope {
  category: Extract<CategoryV5, 'spot' | 'linear' | 'inverse'>;
  symbol: string;
  interval: KlineIntervalV3;
}

export function bybitKlineTopic(scope: BybitMarketScope): string {
  return `kline.${scope.interval}.${scope.symbol.toUpperCase()}`;
}

export function normalizeRestKline(
  raw: OHLCVKlineV5,
  scope: BybitMarketScope,
  receivedAt = Date.now(),
): NormalizedCandle {
  const startTime = parseNumber(raw[0], 'REST kline startTime');
  const candle: NormalizedCandle = {
    category: scope.category,
    symbol: scope.symbol.toUpperCase(),
    interval: scope.interval,
    startTime,
    endTime: inferEndTime(startTime, scope.interval),
    open: parseNumber(raw[1], 'REST kline open'),
    high: parseNumber(raw[2], 'REST kline high'),
    low: parseNumber(raw[3], 'REST kline low'),
    close: parseNumber(raw[4], 'REST kline close'),
    volume: parseNumber(raw[5], 'REST kline volume'),
    turnover: parseNumber(raw[6], 'REST kline turnover'),
    closed: startTime + intervalMs(scope.interval) <= receivedAt,
    source: 'rest',
    exchangeTimestamp: startTime,
    receivedAt,
    id: '',
  };

  return { ...candle, id: candleId(candle) };
}

export function normalizeWsKline(
  raw: WSKlineV5,
  scope: BybitMarketScope,
  receivedAt = Date.now(),
): NormalizedCandle {
  const candle: NormalizedCandle = {
    category: scope.category,
    symbol: scope.symbol.toUpperCase(),
    interval: scope.interval,
    startTime: raw.start,
    endTime: raw.end,
    open: parseNumber(raw.open, 'WS kline open'),
    high: parseNumber(raw.high, 'WS kline high'),
    low: parseNumber(raw.low, 'WS kline low'),
    close: parseNumber(raw.close, 'WS kline close'),
    volume: parseNumber(raw.volume, 'WS kline volume'),
    turnover: parseNumber(raw.turnover, 'WS kline turnover'),
    closed: raw.confirm,
    source: 'websocket',
    exchangeTimestamp: raw.timestamp,
    receivedAt,
    id: '',
  };

  return { ...candle, id: candleId(candle) };
}

export function isBybitKlineEvent(
  event: unknown,
  topic: string,
): event is WSKlineEventV5 {
  if (!isWsEventV5<WSKlineV5[]>(event)) {
    return false;
  }
  return (
    event.topic === topic &&
    event.type === 'snapshot' &&
    Array.isArray(event.data) &&
    event.data.every(isBybitKline)
  );
}

export function sortWsKlineEvents(events: WSKlineEventV5[]): WSKlineEventV5[] {
  return [...events].sort((a, b) => a.ts - b.ts);
}

export function intervalMs(interval: KlineIntervalV3): number {
  if (interval === 'D') {
    return 24 * 60 * 60 * 1000;
  }
  if (interval === 'W') {
    return 7 * 24 * 60 * 60 * 1000;
  }
  if (interval === 'M') {
    return 31 * 24 * 60 * 60 * 1000;
  }

  return Number(interval) * 60 * 1000;
}

function inferEndTime(startTime: number, interval: KlineIntervalV3): number {
  return startTime + intervalMs(interval) - 1;
}

function parseNumber(value: string | number, label: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${label} is not numeric: ${value}`);
  }
  return parsed;
}

function isBybitKline(value: unknown): value is WSKlineV5 {
  if (typeof value !== 'object' || !value) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.start === 'number' &&
    typeof candidate.end === 'number' &&
    typeof candidate.interval === 'string' &&
    typeof candidate.open === 'string' &&
    typeof candidate.close === 'string' &&
    typeof candidate.high === 'string' &&
    typeof candidate.low === 'string' &&
    typeof candidate.volume === 'string' &&
    typeof candidate.turnover === 'string' &&
    typeof candidate.confirm === 'boolean' &&
    typeof candidate.timestamp === 'number'
  );
}
