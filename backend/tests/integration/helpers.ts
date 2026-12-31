import net from 'node:net';
import pino from 'pino';
import type { AppLogger } from '../../src/config/logger.js';

export type IntegrationTarget = 'local' | 'staging';

export interface IntegrationEnvConfig {
  target: IntegrationTarget;
  mongoUri: string;
  redisSecurityUrl: string;
  redisQueueUrl: string;
  redisTlsEnabled: boolean;
  keyPrefix: string;
  requireLiveMongo: boolean;
  requireLiveRedis: boolean;
}

export function getIntegrationEnv(): IntegrationEnvConfig {
  const rawTarget = process.env['INTEGRATION_TARGET']?.trim().toLowerCase();
  const target: IntegrationTarget = rawTarget === 'staging' ? 'staging' : 'local';

  const mongoUri =
    process.env['INTEGRATION_MONGODB_URI']?.trim() ||
    process.env['MONGODB_URI']?.trim() ||
    'mongodb://127.0.0.1:27017/bfms_pacs_integration?replicaSet=rs0';

  const redisSecurityUrl =
    process.env['INTEGRATION_REDIS_SECURITY_URL']?.trim() ||
    process.env['REDIS_SECURITY_URL']?.trim() ||
    'redis://127.0.0.1:6380';

  const redisQueueUrl =
    process.env['INTEGRATION_REDIS_QUEUE_URL']?.trim() ||
    process.env['REDIS_QUEUE_URL']?.trim() ||
    'redis://127.0.0.1:6379';

  const redisTlsEnabled =
    process.env['INTEGRATION_REDIS_TLS_ENABLED'] === 'true' ||
    process.env['REDIS_TLS_ENABLED'] === 'true';

  const keyPrefix = process.env['INTEGRATION_REDIS_KEY_PREFIX']?.trim() || 'bfms:int';

  return {
    target,
    mongoUri,
    redisSecurityUrl,
    redisQueueUrl,
    redisTlsEnabled,
    keyPrefix,
    requireLiveMongo: process.env['INTEGRATION_REQUIRE_MONGO'] === 'true',
    requireLiveRedis: process.env['INTEGRATION_REQUIRE_REDIS'] === 'true',
  };
}

export function createSilentLogger(): AppLogger {
  return pino({ level: 'silent' });
}

export async function isTcpReachable(uri: string, timeoutMs = 1500): Promise<boolean> {
  let host = '127.0.0.1';
  let port = 27017;

  try {
    const parsed = new URL(uri.replace(/^mongodb\+srv:\/\//, 'https://'));
    host = parsed.hostname || host;
    if (parsed.port) {
      port = Number.parseInt(parsed.port, 10);
    } else if (uri.startsWith('redis://') || uri.startsWith('rediss://')) {
      port = 6379;
    }
  } catch {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (reachable: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}
