# Bybit Spot Candle Indicator Pipeline

This demo project was made entirely with OpenAI's Codex in a single prompt.

The prompt was provided by the [Siebly Prompt Framework](https://siebly.io/ai), a prompt generator designed to give your AI coding agent everything it needs to succeed in integrating with Crypto Exchange APIs without the complexity of authentication, request building, API schemas or WebSocket management. Please keep in mind that this is a proof of concept and should be treated as such.

Workflow:

- Visit the [Siebly Prompt Framework](https://siebly.io/ai#prompt-generator) generator.
- Describe what you're looking to build.
- Choose the exchange and the features you're looking to include.
- Copy the prompt provided.
- Make a new folder on your machine.
- Use Node's `npm init -y` to create a new node project. This step assumes that Node.js LTS was already installed, but your Agent should guide you if not.
- Open Codex (or your favourite coding agent) and paste the provided prompt.

---

## Summary

Public-only TypeScript market-data pipeline for Bybit V5 spot candles. It starts with `BTCUSDT` 1-minute candles, subscribes to live kline updates, backfills recent candles over REST, keeps an in-memory store current, and runs indicator logic only after candle close events are safe to process.

## Prerequisites

- Node.js LTS must already be installed. Verify with `node --version`.
- No Bybit API keys are required or read. This project uses public REST and public market-data WebSockets only.

## Install

```sh
npm install
```

## Run

```sh
npm run dev
```

Useful checks:

```sh
npm run typecheck
npm test
npm run build
```

## Environment

All configuration is optional:

| Variable                | Default   | Notes                                                                                                                      |
| ----------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `BYBIT_CATEGORY`        | `spot`    | Public V5 category. Currently intended for `spot`; `linear` and `inverse` are accepted by the adapter for later extension. |
| `BYBIT_SYMBOL`          | `BTCUSDT` | Uppercased before use.                                                                                                     |
| `BYBIT_INTERVAL`        | `1`       | Bybit V5 kline interval for 1-minute candles.                                                                              |
| `BYBIT_BACKFILL_LIMIT`  | `200`     | Number of recent REST candles to request.                                                                                  |
| `BYBIT_TESTNET`         | `false`   | Public testnet market data differs from live market conditions.                                                            |
| `BYBIT_STALE_STREAM_MS` | `120000`  | Logs a stale-stream warning if no live messages arrive within this window.                                                 |
| `BYBIT_LOG_LEVEL`       | `info`    | `debug`, `info`, `warn`, or `error`.                                                                                       |

## Verified Bybit SDK Surfaces

- Package: `bybit-api` `4.6.2`.
- REST backfill: `RestClientV5.getKline({ category: 'spot', symbol: 'BTCUSDT', interval: '1', limit })`.
- WebSocket helper: `WebsocketClient.subscribeV5('kline.1.BTCUSDT', 'spot')`.
- Subscription acknowledgement path: the SDK emits `response`; a Bybit subscription acknowledgement has `op: 'subscribe'`, `success: true`, and `req_id` matching the requested topic. The pipeline waits for this before REST backfill.
- Candle final field: V5 WebSocket kline updates expose `data[].confirm`; indicators and strategy code only run when this is `true`.
- Reconnect behavior: the SDK emits `reconnect` and `reconnected`, then auto-resubscribes tracked topics. The pipeline pauses workflows, waits for the new subscription acknowledgement, runs REST resync, replays buffered WebSocket events, and only then enables live processing.
- Shutdown method: `WebsocketClient.closeAll(true)` is called on `SIGINT`/`SIGTERM`.

The SDK currently exports a generic V5 WebSocket event type guard (`isWsEventV5`) and the `WSKlineEventV5`/`WSKlineV5` types. This project layers a local kline guard on top of those verified SDK types to narrow `topic === kline.<interval>.<symbol>`, `type === 'snapshot'`, and kline row fields.

## Pipeline Readiness

The app models readiness as separate states: transport open, subscription request sent, exchange acknowledgement, REST backfill completion, buffered replay completion, and live workflow enablement. Candle-close strategy workflows are deferred until all of those gates are complete.

Startup order:

1. Attach WebSocket handlers and start buffering any kline events.
2. Connect to the public V5 spot WebSocket and subscribe to `kline.1.BTCUSDT`.
3. Wait for the real Bybit subscription acknowledgement.
4. Backfill recent candles through REST into the in-memory store.
5. Replay buffered WebSocket events in timestamp order, skipping stale duplicates.
6. Enable live candle-close workflows and run deferred close events.

On reconnect, live workflows are paused and the same acknowledgement, backfill, replay, and enablement sequence is repeated.

## Architecture Boundaries

- `src/exchange/bybit/*`: Bybit REST/WebSocket adapters and normalization.
- `src/store/candleStore.ts`: in-memory candle store with upsert, latest reads, snapshots, stale skipping, and close-processing dedupe.
- `src/persistence/candlePersistence.ts`: persistence boundary; currently a no-op implementation ready to swap for SQLite/Postgres/Redis.
- `src/indicators/*`: indicator calculations fed by normalized candles.
- `src/strategy/*`: candle-close strategy loop.
- `src/risk/*`: public-only risk gate.
- `src/execution/*`: paper observation sink and disabled live execution placeholder.
- `src/reconciliation/*`: public-only no-op account reconciliation boundary.

No live orders are possible in this project. Any future live execution adapter should require an explicit user-controlled enablement path and separate credentials handling.

## Attribution

This project was made with the help of the [Siebly Prompt Framework](https://siebly.io/ai) for AI coding agents building with crypto exchanges and their APIs.
