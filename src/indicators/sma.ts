import type { NormalizedCandle } from '../domain/candle.js';

export interface IndicatorSnapshot {
  close: number;
  smaFast: number | null;
  smaSlow: number | null;
}

export class MovingAverageIndicator {
  constructor(
    private readonly fastWindow: number,
    private readonly slowWindow: number,
  ) {}

  calculate(candles: NormalizedCandle[]): IndicatorSnapshot {
    const closes = candles.map((candle) => candle.close);
    return {
      close: closes.at(-1) ?? Number.NaN,
      smaFast: sma(closes, this.fastWindow),
      smaSlow: sma(closes, this.slowWindow),
    };
  }
}

function sma(values: number[], window: number): number | null {
  if (values.length < window) {
    return null;
  }

  const sample = values.slice(-window);
  return sample.reduce((sum, value) => sum + value, 0) / window;
}
