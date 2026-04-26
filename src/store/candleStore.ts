import { candleId, candleSort, type NormalizedCandle } from '../domain/candle.js';

export interface CandleUpsertResult {
  candle: NormalizedCandle;
  isNew: boolean;
  changed: boolean;
  becameClosed: boolean;
  stale: boolean;
}

export interface CandleReadableStore {
  latest(symbol: string, interval: string, limit?: number): NormalizedCandle[];
  closed(symbol: string, interval: string, limit?: number): NormalizedCandle[];
  snapshot(): NormalizedCandle[];
}

export interface CandleWritableStore extends CandleReadableStore {
  upsert(candle: NormalizedCandle): CandleUpsertResult;
  upsertMany(candles: NormalizedCandle[]): CandleUpsertResult[];
  hasProcessedClose(candle: NormalizedCandle): boolean;
  markCloseProcessed(candle: NormalizedCandle): void;
}

export class InMemoryCandleStore implements CandleWritableStore {
  private readonly candles = new Map<string, NormalizedCandle>();
  private readonly processedClosedCandles = new Set<string>();

  upsert(candle: NormalizedCandle): CandleUpsertResult {
    const id = candleId(candle);
    const existing = this.candles.get(id);

    const isAuthoritativeRestSync = candle.source === 'rest';
    if (
      existing &&
      !isAuthoritativeRestSync &&
      candle.exchangeTimestamp < existing.exchangeTimestamp
    ) {
      return {
        candle: existing,
        isNew: false,
        changed: false,
        becameClosed: false,
        stale: true,
      };
    }

    const next = { ...candle, id };
    const changed = !existing || !candlesEqual(existing, next);
    const becameClosed = Boolean(next.closed && (!existing || !existing.closed));

    if (changed) {
      this.candles.set(id, next);
    }

    return {
      candle: next,
      isNew: !existing,
      changed,
      becameClosed,
      stale: false,
    };
  }

  upsertMany(candles: NormalizedCandle[]): CandleUpsertResult[] {
    return candles.map((candle) => this.upsert(candle));
  }

  latest(symbol: string, interval: string, limit = 100): NormalizedCandle[] {
    return this.filtered(symbol, interval).slice(-limit);
  }

  closed(symbol: string, interval: string, limit = 100): NormalizedCandle[] {
    return this.filtered(symbol, interval)
      .filter((candle) => candle.closed)
      .slice(-limit);
  }

  snapshot(): NormalizedCandle[] {
    return [...this.candles.values()].sort(candleSort);
  }

  hasProcessedClose(candle: NormalizedCandle): boolean {
    return this.processedClosedCandles.has(candle.id);
  }

  markCloseProcessed(candle: NormalizedCandle): void {
    this.processedClosedCandles.add(candle.id);
  }

  private filtered(symbol: string, interval: string): NormalizedCandle[] {
    const normalizedSymbol = symbol.toUpperCase();
    return [...this.candles.values()]
      .filter(
        (candle) =>
          candle.symbol === normalizedSymbol && candle.interval === interval,
      )
      .sort(candleSort);
  }
}

function candlesEqual(a: NormalizedCandle, b: NormalizedCandle): boolean {
  return (
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    a.volume === b.volume &&
    a.turnover === b.turnover &&
    a.closed === b.closed &&
    a.exchangeTimestamp === b.exchangeTimestamp
  );
}
