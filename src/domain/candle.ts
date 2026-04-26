import type { CategoryV5, KlineIntervalV3 } from 'bybit-api';

export interface CandleIdentity {
  category: Extract<CategoryV5, 'spot' | 'linear' | 'inverse'>;
  symbol: string;
  interval: KlineIntervalV3;
  startTime: number;
}

export interface NormalizedCandle extends CandleIdentity {
  id: string;
  endTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
  closed: boolean;
  source: 'rest' | 'websocket';
  exchangeTimestamp: number;
  receivedAt: number;
}

export function candleId(identity: CandleIdentity): string {
  return [
    identity.category,
    identity.symbol.toUpperCase(),
    identity.interval,
    identity.startTime,
  ].join(':');
}

export function candleSort(a: NormalizedCandle, b: NormalizedCandle): number {
  return a.startTime - b.startTime;
}
