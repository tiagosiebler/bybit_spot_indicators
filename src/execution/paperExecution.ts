import type { Logger } from '../logger.js';
import type { StrategySignal } from '../strategy/candleCloseStrategy.js';

export class PaperExecutionAdapter {
  constructor(private readonly logger: Logger) {}

  record(signal: StrategySignal): void {
    this.logger.info('Paper execution recorded observation only', {
      candleId: signal.candleId,
      symbol: signal.symbol,
      interval: signal.interval,
      action: signal.action,
    });
  }
}
