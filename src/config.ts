import type { CategoryV5, KlineIntervalV3 } from 'bybit-api';

import { parseLogLevel } from './logger.js';

const supportedPublicCategories = ['spot', 'linear', 'inverse'] as const;
const supportedIntervals = [
  '1',
  '3',
  '5',
  '15',
  '30',
  '60',
  '120',
  '240',
  '360',
  '720',
  'D',
  'W',
  'M',
] as const satisfies readonly KlineIntervalV3[];

export interface AppConfig {
  category: Extract<CategoryV5, 'spot' | 'linear' | 'inverse'>;
  symbol: string;
  interval: KlineIntervalV3;
  backfillLimit: number;
  testnet: boolean;
  staleStreamMs: number;
  logLevel: ReturnType<typeof parseLogLevel>;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const category = parseCategory(env.BYBIT_CATEGORY);
  const interval = parseInterval(env.BYBIT_INTERVAL);

  return {
    category,
    symbol: (env.BYBIT_SYMBOL ?? 'BTCUSDT').toUpperCase(),
    interval,
    backfillLimit: parsePositiveInteger(env.BYBIT_BACKFILL_LIMIT, 200),
    testnet: parseBoolean(env.BYBIT_TESTNET, false),
    staleStreamMs: parsePositiveInteger(env.BYBIT_STALE_STREAM_MS, 120_000),
    logLevel: parseLogLevel(env.BYBIT_LOG_LEVEL),
  };
}

function parseCategory(
  value: string | undefined,
): Extract<CategoryV5, 'spot' | 'linear' | 'inverse'> {
  const candidate = value ?? 'spot';
  if (supportedPublicCategories.includes(candidate as typeof supportedPublicCategories[number])) {
    return candidate as Extract<CategoryV5, 'spot' | 'linear' | 'inverse'>;
  }
  throw new Error(
    `Unsupported BYBIT_CATEGORY "${candidate}". Expected one of: ${supportedPublicCategories.join(', ')}`,
  );
}

function parseInterval(value: string | undefined): KlineIntervalV3 {
  const candidate = value ?? '1';
  if (supportedIntervals.includes(candidate as KlineIntervalV3)) {
    return candidate as KlineIntervalV3;
  }
  throw new Error(
    `Unsupported BYBIT_INTERVAL "${candidate}". Expected one of: ${supportedIntervals.join(', ')}`,
  );
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Expected a positive integer, got "${value}"`);
  }
  return parsed;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  return value.toLowerCase() === 'true' || value === '1';
}
