import type { NormalizedCandle } from '../domain/candle.js';

export interface CandlePersistence {
  persistCandles(candles: NormalizedCandle[]): Promise<void>;
  close(): Promise<void>;
}

export class NoopCandlePersistence implements CandlePersistence {
  async persistCandles(_candles: NormalizedCandle[]): Promise<void> {
    return;
  }

  async close(): Promise<void> {
    return;
  }
}
