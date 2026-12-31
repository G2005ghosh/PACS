export type DependencyStatus = 'up' | 'down';

export interface DependencyHealth {
  status: DependencyStatus;
  latencyMs?: number;
  message?: string;
}

export interface HealthDependencies {
  database: DependencyHealth;
  redisSecurity: DependencyHealth;
  redisQueue: DependencyHealth;
}

export interface LiveHealthData {
  status: 'live';
  application: 'up';
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadyHealthData {
  status: 'ready' | 'not_ready';
  application: 'up';
  dependencies: HealthDependencies;
  timestamp: string;
}

export interface CombinedHealthData {
  status: 'healthy' | 'degraded';
  application: 'up';
  dependencies: HealthDependencies;
  timestamp: string;
}
