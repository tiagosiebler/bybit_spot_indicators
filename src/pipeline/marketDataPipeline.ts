import type { WSKlineEventV5 } from 'bybit-api';

import type { NormalizedCandle } from '../domain/candle.js';
import { BybitKlineWebSocket } from '../exchange/bybit/klineWebSocket.js';
import { normalizeWsKline, type BybitMarketScope } from '../exchange/bybit/normalizers.js';
import { BybitRestBackfiller } from '../exchange/bybit/restBackfiller.js';
import { PaperExecutionAdapter } from '../execution/paperExecution.js';
import type { Logger } from '../logger.js';
import type { CandlePersistence } from '../persistence/candlePersistence.js';
import { PublicOnlyRiskGate } from '../risk/riskGate.js';
import type { CandleWritableStore } from '../store/candleStore.js';
import { CandleCloseStrategy } from '../strategy/candleCloseStrategy.js';

interface PipelineReadiness {
  socketOpen: boolean;
  subscriptionRequestSent: boolean;
  subscriptionAcknowledged: boolean;
  backfillCompleted: boolean;
  bufferedReplayCompleted: boolean;
  liveProcessingEnabled: boolean;
}

export class MarketDataPipeline {
  private readonly readiness: PipelineReadiness = {
    socketOpen: false,
    subscriptionRequestSent: false,
    subscriptionAcknowledged: false,
    backfillCompleted: false,
    bufferedReplayCompleted: false,
    liveProcessingEnabled: false,
  };

  private readonly pendingLiveEvents: WSKlineEventV5[] = [];
  private readonly pendingWorkflowCandles: NormalizedCandle[] = [];
  private readonly strategy: CandleCloseStrategy;
  private readonly riskGate = new PublicOnlyRiskGate();
  private readonly paperExecution: PaperExecutionAdapter;
  private staleTimer: NodeJS.Timeout | undefined;
  private resyncInFlight: Promise<void> | null = null;

  constructor(
    private readonly scope: BybitMarketScope,
    private readonly backfiller: BybitRestBackfiller,
    private readonly websocket: BybitKlineWebSocket,
    private readonly store: CandleWritableStore,
    private readonly persistence: CandlePersistence,
    private readonly logger: Logger,
    private readonly options: { backfillLimit: number; staleStreamMs: number },
  ) {
    this.strategy = new CandleCloseStrategy(store, logger);
    this.paperExecution = new PaperExecutionAdapter(logger);
  }

  async start(): Promise<void> {
    this.websocket.attachHandlers({
      onOpen: (wsKey) => this.onOpen(wsKey),
      onKline: (event) => this.onLiveKline(event),
      onReconnect: (wsKey) => this.onReconnect(wsKey),
      onReconnected: (wsKey) => void this.onReconnected(wsKey),
      onException: (error) => this.onException(error),
    });

    this.readiness.subscriptionRequestSent = true;
    await this.websocket.connectAndSubscribe();
    this.readiness.subscriptionAcknowledged = true;

    await this.runAuthoritativeBackfill('startup');
    await this.replayBufferedEvents('startup');
    this.enableLiveProcessing('startup');
    this.startStaleStreamMonitor();
  }

  async shutdown(): Promise<void> {
    if (this.staleTimer) {
      clearInterval(this.staleTimer);
      this.staleTimer = undefined;
    }
    this.websocket.close();
    await this.persistence.close();
    this.logger.info('Market-data pipeline shutdown complete');
  }

  private onOpen(wsKey: string): void {
    this.readiness.socketOpen = true;
    this.logger.info('Transport-open readiness gate satisfied', { wsKey });
  }

  private onLiveKline(event: WSKlineEventV5): void {
    if (!this.readiness.liveProcessingEnabled) {
      this.pendingLiveEvents.push(event);
      this.logger.debug('Buffered WebSocket kline event before live enablement', {
        bufferedEvents: this.pendingLiveEvents.length,
        readiness: this.readiness,
      });
      return;
    }

    void this.applyWebSocketEvent(event, 'live');
  }

  private onReconnect(wsKey: string): void {
    this.logger.warn('Pausing candle-close workflows during WebSocket reconnect', {
      wsKey,
    });
    this.readiness.socketOpen = false;
    this.readiness.subscriptionAcknowledged = false;
    this.readiness.backfillCompleted = false;
    this.readiness.bufferedReplayCompleted = false;
    this.readiness.liveProcessingEnabled = false;
  }

  private async onReconnected(wsKey: string): Promise<void> {
    if (this.resyncInFlight) {
      this.logger.warn('Reconnect resync already in progress', { wsKey });
      return this.resyncInFlight;
    }

    this.resyncInFlight = this.resyncAfterReconnect(wsKey).finally(() => {
      this.resyncInFlight = null;
    });

    return this.resyncInFlight;
  }

  private onException(error: unknown): void {
    this.logger.error('Pipeline observed WebSocket exception', {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  private async resyncAfterReconnect(wsKey: string): Promise<void> {
    this.readiness.socketOpen = true;
    this.logger.warn('Waiting for post-reconnect subscription acknowledgement', {
      wsKey,
    });
    await this.websocket.waitForSubscriptionAck();
    this.readiness.subscriptionAcknowledged = true;

    await this.runAuthoritativeBackfill('reconnect');
    await this.replayBufferedEvents('reconnect');
    this.enableLiveProcessing('reconnect');
  }

  private async runAuthoritativeBackfill(reason: 'startup' | 'reconnect'): Promise<void> {
    const candles = await this.backfiller.backfillRecent(this.options.backfillLimit);
    const results = this.store.upsertMany(candles);
    await this.persistence.persistCandles(results.map((result) => result.candle));

    this.readiness.backfillCompleted = true;
    this.logger.info('Authoritative REST backfill applied to store', {
      reason,
      upserts: results.length,
      newCandles: results.filter((result) => result.isNew).length,
      changedCandles: results.filter((result) => result.changed).length,
      staleSkipped: results.filter((result) => result.stale).length,
    });
  }

  private async replayBufferedEvents(reason: 'startup' | 'reconnect'): Promise<void> {
    const events = this.websocket.sortBufferedEvents(this.pendingLiveEvents.splice(0));
    this.logger.info('Replaying buffered WebSocket kline events', {
      reason,
      bufferedEvents: events.length,
    });

    for (const event of events) {
      await this.applyWebSocketEvent(event, 'buffered-replay');
    }

    this.readiness.bufferedReplayCompleted = true;
  }

  private enableLiveProcessing(reason: 'startup' | 'reconnect'): void {
    this.readiness.liveProcessingEnabled = true;
    this.logger.info('Live candle-close workflows enabled', {
      reason,
      readiness: this.readiness,
      pendingWorkflowCandles: this.pendingWorkflowCandles.length,
    });

    const deferred = this.pendingWorkflowCandles.splice(0);
    for (const candle of deferred) {
      this.runCandleCloseWorkflow(candle);
    }
  }

  private async applyWebSocketEvent(
    event: WSKlineEventV5,
    mode: 'buffered-replay' | 'live',
  ): Promise<void> {
    const candles = event.data.map((raw) =>
      normalizeWsKline(raw, this.scope, Date.now()),
    );
    const results = this.store.upsertMany(candles);
    await this.persistence.persistCandles(results.map((result) => result.candle));

    for (const result of results) {
      if (result.stale) {
        this.logger.debug('Skipped stale WebSocket candle update', {
          candleId: result.candle.id,
          mode,
        });
        continue;
      }

      if (result.becameClosed) {
        if (mode === 'buffered-replay' || !this.readiness.liveProcessingEnabled) {
          this.pendingWorkflowCandles.push(result.candle);
        } else {
          this.runCandleCloseWorkflow(result.candle);
        }
      }
    }
  }

  private runCandleCloseWorkflow(candle: NormalizedCandle): void {
    if (!this.readiness.liveProcessingEnabled) {
      this.pendingWorkflowCandles.push(candle);
      return;
    }

    const signal = this.strategy.onCandleClosed(candle);
    if (!signal) {
      return;
    }

    const decision = this.riskGate.evaluate(signal);
    this.logger.info('Risk gate evaluated signal', {
      candleId: signal.candleId,
      accepted: decision.accepted,
      reason: decision.reason,
    });
    this.paperExecution.record(signal);
  }

  private startStaleStreamMonitor(): void {
    this.staleTimer = setInterval(() => {
      const lastMessageReceivedAt = this.websocket.getLastMessageReceivedAt();
      if (!lastMessageReceivedAt || !this.readiness.liveProcessingEnabled) {
        return;
      }

      const staleForMs = Date.now() - lastMessageReceivedAt;
      if (staleForMs > this.options.staleStreamMs) {
        this.logger.warn('WebSocket stream appears stale', {
          symbol: this.scope.symbol,
          interval: this.scope.interval,
          staleForMs,
          thresholdMs: this.options.staleStreamMs,
        });
      }
    }, Math.max(5_000, Math.floor(this.options.staleStreamMs / 2)));
  }
}
