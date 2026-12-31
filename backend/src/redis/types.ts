import type { RedisOptions } from 'ioredis';
import type { DependencyHealth } from '../types/health.js';

export type RedisRole = 'queue' | 'security';

export type RedisConnectionStatus =
  'wait' | 'reconnecting' | 'connecting' | 'connect' | 'ready' | 'close' | 'end';

export interface RedisClientLike {
  readonly status: RedisConnectionStatus | string;
  connect(): Promise<void>;
  ping(): Promise<string>;
  quit(): Promise<string>;
  disconnect(reconnect?: boolean): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
}

export type RedisClientFactory = (url: string, options: RedisOptions) => RedisClientLike;

export interface ManagedRedisClient {
  readonly role: RedisRole;
  readonly client: RedisClientLike;
  readonly options: RedisOptions;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getHealth(): Promise<DependencyHealth>;
}

export interface RedisHealthReport {
  security: DependencyHealth;
  queue: DependencyHealth;
}

export interface RedisManager {
  readonly queueClient: ManagedRedisClient;
  readonly securityClient: ManagedRedisClient;
  connectAll(): Promise<void>;
  disconnectAll(): Promise<void>;
  getHealth(): Promise<RedisHealthReport>;
}

export function createExponentialJitterRetryStrategy(
  baseDelayMs = 200,
  maxDelayMs = 5000,
): (times: number) => number {
  return (times: number): number => {
    const attempt = Math.max(1, times);
    const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.min(attempt - 1, 10));
    const jitterFactor = 0.75 + Math.random() * 0.5;
    return Math.min(maxDelayMs, Math.max(50, Math.round(exponential * jitterFactor)));
  };
}
