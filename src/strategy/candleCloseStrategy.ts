import type { NormalizedCandle } from '../domain/candle.js';
import { MovingAverageIndicator } from '../indicators/sma.js';
import type { Logger } from '../logger.js';
import type { CandleReadableStore, CandleWritableStore } from '../store/candleStore.js';

export interface StrategySignal {
  candleId: string;
  symbol: string;
  interval: string;
  action: 'hold' | 'observe-bullish-cross' | 'observe-bearish-cross';
  reason: string;
}

export class CandleCloseStrategy {
  private readonly indicators = new MovingAverageIndicator(5, 20);

  constructor(
    private readonly store: CandleWritableStore & CandleReadableStore,
    private readonly logger: Logger,
  ) {}

  onCandleClosed(candle: NormalizedCandle): StrategySignal | null {
    if (this.store.hasProcessedClose(candle)) {
      this.logger.debug('Skipping already processed closed candle', {
        candleId: candle.id,
      });
      return null;
    }

    const candles = this.store.closed(candle.symbol, candle.interval, 100);
    const snapshot = this.indicators.calculate(candles);
    const signal = buildSignal(candle, snapshot.smaFast, snapshot.smaSlow);

    this.store.markCloseProcessed(candle);
    this.logger.info('Candle-close strategy evaluated', {
      candleId: signal.candleId,
      symbol: signal.symbol,
      interval: signal.interval,
      action: signal.action,
      close: snapshot.close,
      smaFast: snapshot.smaFast,
      smaSlow: snapshot.smaSlow,
      reason: signal.reason,
    });

    return signal;
  }
}

function buildSignal(
  candle: NormalizedCandle,
  smaFast: number | null,
  smaSlow: number | null,
): StrategySignal {
  if (smaFast === null || smaSlow === null) {
    return {
      candleId: candle.id,
      symbol: candle.symbol,
      interval: candle.interval,
      action: 'hold',
      reason: 'not enough closed candles for configured moving averages',
    };
  }

  if (smaFast > smaSlow) {
    return {
      candleId: candle.id,
      symbol: candle.symbol,
      interval: candle.interval,
      action: 'observe-bullish-cross',
      reason: 'fast SMA is above slow SMA',
    };
  }

  if (smaFast < smaSlow) {
    return {
      candleId: candle.id,
      symbol: candle.symbol,
      interval: candle.interval,
      action: 'observe-bearish-cross',
      reason: 'fast SMA is below slow SMA',
    };
  }

  return {
    candleId: candle.id,
    symbol: candle.symbol,
    interval: candle.interval,
    action: 'hold',
    reason: 'fast and slow SMA are equal',
  };
}
