import type { StrategySignal } from '../strategy/candleCloseStrategy.js';

export interface RiskDecision {
  accepted: boolean;
  reason: string;
}

export class PublicOnlyRiskGate {
  evaluate(_signal: StrategySignal): RiskDecision {
    return {
      accepted: false,
      reason: 'public-only pipeline: live order intents are disabled',
    };
  }
}
