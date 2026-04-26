import {
  DefaultLogger,
  WebsocketClient,
  WS_KEY_MAP,
  type WSKlineEventV5,
  type WebsocketTopicSubscriptionConfirmationEvent,
} from 'bybit-api';

import type { Logger } from '../../logger.js';
import {
  bybitKlineTopic,
  isBybitKlineEvent,
  sortWsKlineEvents,
  type BybitMarketScope,
} from './normalizers.js';

interface SubscriptionWaiter {
  resolve(): void;
  reject(reason: Error): void;
  timeout: NodeJS.Timeout;
}

export interface BybitKlineWebSocketHandlers {
  onOpen(wsKey: string): void;
  onKline(event: WSKlineEventV5): void;
  onReconnect(wsKey: string): void;
  onReconnected(wsKey: string): void;
  onException(error: unknown): void;
}

export class BybitKlineWebSocket {
  private readonly client: WebsocketClient;
  private readonly topic: string;
  private readonly ackWaiters = new Set<SubscriptionWaiter>();
  private subscriptionAcknowledged = false;
  private lastMessageReceivedAt = 0;

  constructor(
    private readonly scope: BybitMarketScope,
    private readonly logger: Logger,
    options: { testnet: boolean },
  ) {
    this.topic = bybitKlineTopic(scope);
    this.client = new WebsocketClient(
      {
        testnet: options.testnet,
        market: 'v5',
        promiseSubscribeRequests: true,
      },
      {
        ...DefaultLogger,
        trace: (...params: unknown[]) =>
          this.logger.debug('bybit-api websocket trace', { params }),
        info: (...params: unknown[]) =>
          this.logger.debug('bybit-api websocket info', { params }),
        error: (...params: unknown[]) =>
          this.logger.error('bybit-api websocket error', { params }),
      },
    );
  }

  attachHandlers(handlers: BybitKlineWebSocketHandlers): void {
    this.client.on('update', (event) => {
      this.lastMessageReceivedAt = Date.now();
      if (isBybitKlineEvent(event, this.topic)) {
        handlers.onKline(event);
        return;
      }

      this.logger.debug('Ignoring non-kline websocket update', {
        topic: event.topic,
        wsKey: event.wsKey,
      });
    });

    this.client.on('open', ({ wsKey }) => {
      this.logger.info('WebSocket transport opened', { wsKey });
      handlers.onOpen(wsKey);
    });

    this.client.on('response', (response) => {
      this.logger.info('WebSocket response received', {
        op: response.op,
        success: response.success,
        req_id: response.req_id,
        ret_msg: response.ret_msg,
        wsKey: response.wsKey,
      });

      if (isSubscriptionAckForTopic(response, this.topic)) {
        this.subscriptionAcknowledged = true;
        this.resolveAckWaiters();
      }
    });

    this.client.on('reconnect', ({ wsKey }) => {
      this.subscriptionAcknowledged = false;
      this.logger.warn('WebSocket reconnect requested by SDK', { wsKey });
      handlers.onReconnect(wsKey);
    });

    this.client.on('reconnected', ({ wsKey }) => {
      this.logger.warn('WebSocket transport reconnected', { wsKey });
      handlers.onReconnected(wsKey);
    });

    this.client.on('close', ({ wsKey }) => {
      this.logger.warn('WebSocket connection closed', { wsKey });
    });

    this.client.on('exception', (error) => {
      this.logger.error('WebSocket exception', {
        error: serializeUnknown(error),
      });
      handlers.onException(error);
      this.rejectAckWaiters(new Error('WebSocket exception before subscription acknowledgement'));
    });
  }

  async connectAndSubscribe(): Promise<void> {
    this.logger.info('Connecting public Bybit V5 spot WebSocket', {
      wsKey: WS_KEY_MAP.v5SpotPublic,
      topic: this.topic,
    });

    await this.client.connect(WS_KEY_MAP.v5SpotPublic);

    const ack = this.waitForSubscriptionAck();
    const subscribePromises = this.client.subscribeV5(this.topic, this.scope.category);
    await Promise.allSettled(subscribePromises);
    await ack;

    this.logger.info('WebSocket subscription acknowledged by exchange', {
      topic: this.topic,
      category: this.scope.category,
    });
  }

  waitForSubscriptionAck(timeoutMs = 30_000): Promise<void> {
    if (this.subscriptionAcknowledged) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const waiter: SubscriptionWaiter = {
        resolve: () => {
          clearTimeout(waiter.timeout);
          this.ackWaiters.delete(waiter);
          resolve();
        },
        reject: (reason) => {
          clearTimeout(waiter.timeout);
          this.ackWaiters.delete(waiter);
          reject(reason);
        },
        timeout: setTimeout(() => {
          this.ackWaiters.delete(waiter);
          reject(new Error(`Timed out waiting for Bybit subscription acknowledgement: ${this.topic}`));
        }, timeoutMs),
      };

      this.ackWaiters.add(waiter);
    });
  }

  sortBufferedEvents(events: WSKlineEventV5[]): WSKlineEventV5[] {
    return sortWsKlineEvents(events);
  }

  getLastMessageReceivedAt(): number {
    return this.lastMessageReceivedAt;
  }

  close(): void {
    this.logger.info('Closing WebSocket connections with closeAll()', {
      method: 'WebsocketClient.closeAll(true)',
    });
    this.client.closeAll(true);
  }

  private resolveAckWaiters(): void {
    for (const waiter of this.ackWaiters) {
      waiter.resolve();
    }
  }

  private rejectAckWaiters(reason: Error): void {
    for (const waiter of this.ackWaiters) {
      waiter.reject(reason);
    }
  }
}

function isSubscriptionAckForTopic(
  response: unknown,
  topic: string,
): response is WebsocketTopicSubscriptionConfirmationEvent {
  if (typeof response !== 'object' || !response) {
    return false;
  }

  const candidate = response as Partial<WebsocketTopicSubscriptionConfirmationEvent>;
  if (candidate.op !== 'subscribe' || candidate.success !== true) {
    return false;
  }

  return typeof candidate.req_id === 'string'
    ? candidate.req_id.split(',').includes(topic)
    : true;
}

function serializeUnknown(value: unknown): Record<string, unknown> {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  if (typeof value === 'object' && value) {
    return value as Record<string, unknown>;
  }
  return { value };
}
