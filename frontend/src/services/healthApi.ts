import { getApiBaseUrl } from './apiClient.ts';
import type { BackendConnectionState } from '../types/index.ts';

interface ReadyDependency {
  status: 'up' | 'down';
  latencyMs?: number;
  message?: string;
}

interface ReadyHealthData {
  status: 'ready' | 'not_ready';
  application: 'up';
  dependencies: {
    database: ReadyDependency;
    redisSecurity: ReadyDependency;
    redisQueue: ReadyDependency;
  };
  timestamp: string;
}

interface ReadyEnvelope {
  success: boolean;
  data?: ReadyHealthData;
  error?: {
    code?: string;
    message?: string;
  };
}

export async function fetchReadiness(signal?: AbortSignal): Promise<BackendConnectionState> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await globalThis.fetch(`${getApiBaseUrl()}/health/ready`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });

    let envelope: ReadyEnvelope | null = null;
    try {
      envelope = (await res.json()) as ReadyEnvelope;
    } catch {
      envelope = null;
    }

    const deps = envelope?.data?.dependencies;
    if (res.ok && envelope?.success && envelope.data?.status === 'ready') {
      return {
        status: 'ready',
        database: deps?.database?.status ?? 'up',
        redisSecurity: deps?.redisSecurity?.status ?? 'up',
        redisQueue: deps?.redisQueue?.status ?? 'up',
        checkedAt: envelope.data.timestamp ?? checkedAt,
      };
    }

    return {
      status: 'degraded',
      database: deps?.database?.status,
      redisSecurity: deps?.redisSecurity?.status,
      redisQueue: deps?.redisQueue?.status,
      checkedAt: envelope?.data?.timestamp ?? checkedAt,
      message: envelope?.error?.message ?? `Backend returned HTTP ${res.status}`,
    };
  } catch {
    return {
      status: 'offline',
      checkedAt,
      message: 'Backend endpoint unreachable',
    };
  }
}
