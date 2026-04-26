import { RestClientV5 } from 'bybit-api';

import type { NormalizedCandle } from '../../domain/candle.js';
import type { Logger } from '../../logger.js';
import { normalizeRestKline, type BybitMarketScope } from './normalizers.js';

export class BybitRestBackfiller {
  private readonly client: RestClientV5;

  constructor(
    private readonly scope: BybitMarketScope,
    private readonly logger: Logger,
    options: { testnet: boolean },
  ) {
    this.client = new RestClientV5({
      testnet: options.testnet,
    });
  }

  async backfillRecent(limit: number): Promise<NormalizedCandle[]> {
    this.logger.info('Starting REST kline backfill', {
      category: this.scope.category,
      symbol: this.scope.symbol,
      interval: this.scope.interval,
      limit,
    });

    const response = await this.client.getKline({
      category: this.scope.category,
      symbol: this.scope.symbol,
      interval: this.scope.interval,
      limit,
    });

    if (response.retCode !== 0) {
      this.logger.error('Bybit REST backfill failed', {
        retCode: response.retCode,
        retMsg: response.retMsg,
      });
      throw new Error(`Bybit getKline failed: ${response.retCode} ${response.retMsg}`);
    }

    if (response.rateLimitApi) {
      this.logger.info('Bybit REST rate-limit headers', {
        remainingRequests: response.rateLimitApi.remainingRequests,
        maxRequests: response.rateLimitApi.maxRequests,
        resetAtTimestamp: response.rateLimitApi.resetAtTimestamp,
      });
    }

    const receivedAt = Date.now();
    const candles = response.result.list
      .map((item) => normalizeRestKline(item, this.scope, receivedAt))
      .sort((a, b) => a.startTime - b.startTime);

    this.logger.info('REST kline backfill completed', {
      candles: candles.length,
      firstStartTime: candles[0]?.startTime,
      lastStartTime: candles.at(-1)?.startTime,
    });

    return candles;
  }
}
