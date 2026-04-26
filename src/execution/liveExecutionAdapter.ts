import type { StrategySignal } from '../strategy/candleCloseStrategy.js';

export class DisabledLiveExecutionAdapter {
  submit(_signal: StrategySignal): never {
    throw new Error('Live execution is not implemented or enabled in this public-only project.');
  }
}
