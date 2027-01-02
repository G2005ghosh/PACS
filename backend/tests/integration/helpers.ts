import { promises as dnsPromises } from 'node:dns';
import net from 'node:net';
import pino from 'pino';
import { parseMongoTarget } from '../../src/config/env.js';
import type { AppLogger } from '../../src/config/logger.js';
import { redactUri } from '../../src/utils/redact.js';

export type IntegrationTarget = 'local' | 'staging';
export const PROTECTED_DEV_DATABASE_NAME = 'bfms_pacs_dev';

export interface IntegrationEnvConfig {
  target: IntegrationTarget;
  mongoUri: string;
  mongoDatabaseName?: string | undefined;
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

  const explicitIntegrationMongoUri = process.env['INTEGRATION_MONGODB_URI']?.trim();
  const mongoUri =
    explicitIntegrationMongoUri ||
    process.env['MONGODB_URI']?.trim() ||
    'mongodb://127.0.0.1:27017/bfms_pacs_integration?replicaSet=rs0';

  const mongoDatabaseName =
    process.env['INTEGRATION_MONGODB_DATABASE_NAME']?.trim() ||
    (!explicitIntegrationMongoUri ? process.env['MONGODB_DATABASE_NAME']?.trim() : undefined) ||
    undefined;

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
    mongoDatabaseName,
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

export function assertSafeIntegrationMongoTarget(
  mongoUri: string,
  configuredDbName?: string,
): void {
  const normalizedConfigured = configuredDbName?.trim().toLowerCase();
  if (normalizedConfigured === PROTECTED_DEV_DATABASE_NAME) {
    throw new Error(
      `Refusing to run destructive integration tests against protected database "${PROTECTED_DEV_DATABASE_NAME}" (${redactUri(mongoUri)})`,
    );
  }

  let uriDbName: string | undefined;
  try {
    uriDbName = parseMongoTarget(mongoUri).databaseName;
  } catch {
    // Let canonical validation / connection manager handle malformed URIs;
    // still check raw path conservatively, including trailing slashes before ?/#/$
    const trimmedUri = mongoUri.trim();
    const afterAuthority = /^[a-zA-Z0-9+.-]+:\/\//.test(trimmedUri)
      ? trimmedUri.replace(/^[a-zA-Z0-9+.-]+:\/\/[^/?#]*/, '')
      : trimmedUri.slice(Math.max(0, trimmedUri.indexOf('/')));
    const pathOnly = afterAuthority.split(/[?#]/, 1)[0] ?? '';
    const firstSegment = pathOnly.replace(/^\/+|\/+$/g, '').split('/')[0];
    uriDbName = firstSegment && firstSegment.length > 0 ? firstSegment : undefined;
  }

  if (uriDbName?.trim().toLowerCase() === PROTECTED_DEV_DATABASE_NAME) {
    throw new Error(
      `Refusing to run destructive integration tests against protected database "${PROTECTED_DEV_DATABASE_NAME}" (${redactUri(mongoUri)})`,
    );
  }
}

export interface SrvRecordLike {
  name: string;
  port: number;
  priority: number;
  weight: number;
}

export interface TcpReachableDeps {
  resolveSrv?: (hostname: string) => Promise<SrvRecordLike[]>;
  checkTcp?: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
  maxSrvAttempts?: number;
  retryDelayMs?: number;
}

function checkDirectTcp(host: string, port: number, timeoutMs: number): Promise<boolean> {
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

function isTransientDnsError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return (
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'ETIMEOUT' ||
    code === 'ESERVFAIL' ||
    code === 'ECONNREFUSED' ||
    code === 'EREFUSED'
  );
}

async function resolveSrvWithRetry(
  srvRecordName: string,
  resolveSrv: (hostname: string) => Promise<SrvRecordLike[]>,
  maxAttempts: number,
  retryDelayMs: number,
): Promise<SrvRecordLike[] | null> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const records = await resolveSrv(srvRecordName);
      return records;
    } catch (err) {
      if (attempt >= maxAttempts || !isTransientDnsError(err)) {
        return null;
      }
      if (retryDelayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }
  return null;
}

function parseMongoHostPortSegment(segment: string): { host: string; port: number } | null {
  const trimmed = segment.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx <= 1) {
      return null;
    }
    const ipv6Host = trimmed.slice(1, closeIdx);
    const remainder = trimmed.slice(closeIdx + 1);
    if (remainder.length === 0) {
      return { host: ipv6Host, port: 27017 };
    }
    const portMatch = /^:(\d+)$/.exec(remainder);
    if (!portMatch) {
      return null;
    }
    const port = Number.parseInt(portMatch[1] ?? '0', 10);
    return port >= 1 && port <= 65535 ? { host: ipv6Host, port } : null;
  }

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx < 0) {
    return { host: trimmed, port: 27017 };
  }
  if (colonIdx !== trimmed.lastIndexOf(':')) {
    return null;
  }

  const host = trimmed.slice(0, colonIdx).trim();
  const portRaw = trimmed.slice(colonIdx + 1).trim();
  if (host.length === 0 || !/^\d+$/.test(portRaw)) {
    return null;
  }
  const port = Number.parseInt(portRaw, 10);
  return port >= 1 && port <= 65535 ? { host, port } : null;
}

function parseMongoSeedlistTargets(uri: string): Array<{ host: string; port: number }> | null {
  if (!/^mongodb:\/\//i.test(uri)) {
    return null;
  }
  const withoutScheme = uri.slice('mongodb://'.length);
  const authorityEnd = withoutScheme.search(/[/?#]/);
  const rawAuthority = authorityEnd >= 0 ? withoutScheme.slice(0, authorityEnd) : withoutScheme;
  const atIdx = rawAuthority.lastIndexOf('@');
  const hostListRaw = atIdx >= 0 ? rawAuthority.slice(atIdx + 1) : rawAuthority;
  if (hostListRaw.trim().length === 0) {
    return null;
  }

  const targets: Array<{ host: string; port: number }> = [];
  for (const segment of hostListRaw.split(',')) {
    const parsed = parseMongoHostPortSegment(segment);
    if (!parsed) {
      return null;
    }
    targets.push(parsed);
  }
  return targets.length > 0 ? targets : null;
}

export async function isTcpReachable(
  uri: string,
  timeoutMs = 1500,
  deps: TcpReachableDeps = {},
): Promise<boolean> {
  const resolveSrv = deps.resolveSrv ?? ((hostname) => dnsPromises.resolveSrv(hostname));
  const checkTcp = deps.checkTcp ?? checkDirectTcp;
  const maxSrvAttempts = deps.maxSrvAttempts ?? 3;
  const retryDelayMs = deps.retryDelayMs ?? 100;

  const trimmed = uri.trim();
  const isSrv = /^mongodb\+srv:\/\//i.test(trimmed);

  if (isSrv) {
    let parsedSrv: URL;
    try {
      parsedSrv = new URL(trimmed.replace(/^mongodb\+srv:\/\//i, 'https://'));
    } catch {
      return false;
    }

    const host = parsedSrv.hostname;
    if (!host) {
      return false;
    }

    const records = await resolveSrvWithRetry(
      `_mongodb._tcp.${host}`,
      resolveSrv,
      maxSrvAttempts,
      retryDelayMs,
    );
    if (!records || records.length === 0) {
      return false;
    }

    const sorted = [...records].sort((a, b) => a.priority - b.priority);
    for (const record of sorted) {
      const targetHost = record.name?.trim();
      const targetPort = record.port > 0 ? record.port : 27017;
      if (!targetHost) {
        continue;
      }
      if (await checkTcp(targetHost, targetPort, timeoutMs)) {
        return true;
      }
    }
    return false;
  }

  const seedlistTargets = parseMongoSeedlistTargets(trimmed);
  if (seedlistTargets !== null) {
    for (const target of seedlistTargets) {
      if (await checkTcp(target.host, target.port, timeoutMs)) {
        return true;
      }
    }
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const host = parsed.hostname;
  if (!host) {
    return false;
  }

  let port = 27017;
  if (parsed.port) {
    port = Number.parseInt(parsed.port, 10);
  } else if (/^rediss?:\/\//i.test(trimmed)) {
    port = 6379;
  }

  return checkTcp(host, port, timeoutMs);
}
