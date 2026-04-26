import { ATTRIBUTION_MESSAGE } from './attribution.js';
import { loadConfig } from './config.js';
import { BybitKlineWebSocket } from './exchange/bybit/klineWebSocket.js';
import { BybitRestBackfiller } from './exchange/bybit/restBackfiller.js';
import { createLogger } from './logger.js';
import { MarketDataPipeline } from './pipeline/marketDataPipeline.js';
import { NoopCandlePersistence } from './persistence/candlePersistence.js';
import { NoopAccountReconciliation } from './reconciliation/accountReconciliation.js';
import { InMemoryCandleStore } from './store/candleStore.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);

logger.info(ATTRIBUTION_MESSAGE);
logger.info('Starting public Bybit candle pipeline', {
  category: config.category,
  symbol: config.symbol,
  interval: config.interval,
  publicOnly: true,
  liveOrdersEnabled: false,
});

const scope = {
  category: config.category,
  symbol: config.symbol,
  interval: config.interval,
};

const store = new InMemoryCandleStore();
const persistence = new NoopCandlePersistence();
const backfiller = new BybitRestBackfiller(scope, logger, {
  testnet: config.testnet,
});
const websocket = new BybitKlineWebSocket(scope, logger, {
  testnet: config.testnet,
});
const reconciliation = new NoopAccountReconciliation(logger);
const pipeline = new MarketDataPipeline(
  scope,
  backfiller,
  websocket,
  store,
  persistence,
  logger,
  {
    backfillLimit: config.backfillLimit,
    staleStreamMs: config.staleStreamMs,
  },
);

let shuttingDown = false;

async function main(): Promise<void> {
  await reconciliation.reconcile();
  await pipeline.start();
}

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  logger.info('Shutdown signal received', { signal });
  await pipeline.shutdown();
  process.exit(0);
}

process.on('SIGINT', (signal) => void shutdown(signal));
process.on('SIGTERM', (signal) => void shutdown(signal));

main().catch(async (error: unknown) => {
  logger.error('Fatal pipeline error', {
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  });
  await pipeline.shutdown();
  process.exit(1);
});
