import mongoose, { type ConnectOptions } from 'mongoose';
import { assertCanonicalMongoConfig } from '../config/env.js';
import type { AppLogger } from '../config/logger.js';
import type { EnvConfig } from '../types/env.js';
import type { DependencyHealth } from '../types/health.js';
import { redactSecretsInText, redactUri, sanitizeErrorForLog } from '../utils/redact.js';

const DEFAULT_HEALTH_PING_TIMEOUT_MS = 1500;

export interface DatabaseAdminLike {
  ping(): Promise<unknown>;
}

export interface DatabaseHandleLike {
  readonly databaseName?: string | undefined;
  admin(): DatabaseAdminLike;
}

export interface DatabaseConnectionLike {
  readonly readyState: number;
  readonly db?: DatabaseHandleLike | undefined;
  openUri(uri: string, options?: ConnectOptions): Promise<unknown>;
  close(force?: boolean): Promise<void>;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  removeAllListeners?(event?: string): unknown;
}

export type DatabaseConnectionFactory = () => DatabaseConnectionLike;

export interface DatabaseManagerOptions {
  env: Pick<EnvConfig, 'MONGODB_URI' | 'NODE_ENV'> &
    Partial<
      Pick<EnvConfig, 'MONGODB_DATABASE_NAME' | 'MONGODB_EXPECTED_HOST' | 'MONGODB_AUTO_INDEX'>
    >;
  logger: AppLogger;
  createConnection?: DatabaseConnectionFactory;
  healthPingTimeoutMs?: number;
}

export interface DatabaseManager {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getHealth(): Promise<DependencyHealth>;
  getConnection(): DatabaseConnectionLike | null;
  getConnectOptions(): ConnectOptions;
}

export function buildMongooseConnectOptions(
  env: Pick<EnvConfig, 'NODE_ENV'> &
    Partial<Pick<EnvConfig, 'MONGODB_DATABASE_NAME' | 'MONGODB_AUTO_INDEX'>>,
): ConnectOptions {
  const options: ConnectOptions = {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    socketTimeoutMS: 45000,
    maxPoolSize: 10,
    minPoolSize: 0,
    autoIndex: env.MONGODB_AUTO_INDEX ?? env.NODE_ENV !== 'production',
  };

  if (env.MONGODB_DATABASE_NAME !== undefined) {
    options.dbName = env.MONGODB_DATABASE_NAME;
  }

  return options;
}

async function runWithTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(timeoutMessage));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function createDatabaseManager(options: DatabaseManagerOptions): DatabaseManager {
  const {
    env,
    logger,
    createConnection = () => mongoose.createConnection() as unknown as DatabaseConnectionLike,
    healthPingTimeoutMs = DEFAULT_HEALTH_PING_TIMEOUT_MS,
  } = options;

  const redactedTarget = redactUri(env.MONGODB_URI);
  const connectOptions = buildMongooseConnectOptions(env);

  let connection: DatabaseConnectionLike | null = null;
  let connectPromise: Promise<void> | null = null;
  let lastState: 'up' | 'down' = 'down';

  function attachListeners(conn: DatabaseConnectionLike): void {
    conn.on('connected', () => {
      lastState = 'up';
      logger.info({ target: redactedTarget }, 'MongoDB connected');
    });

    conn.on('disconnected', () => {
      lastState = 'down';
      logger.warn({ target: redactedTarget }, 'MongoDB disconnected');
    });

    conn.on('reconnected', () => {
      lastState = 'up';
      logger.info({ target: redactedTarget }, 'MongoDB reconnected');
    });

    conn.on('error', (err: unknown) => {
      lastState = 'down';
      logger.error(
        {
          err: sanitizeErrorForLog(err),
          target: redactedTarget,
        },
        'MongoDB connection error',
      );
    });
  }

  async function connect(): Promise<void> {
    if (connection !== null && connection.readyState === 1) {
      lastState = 'up';
      return;
    }

    if (connectPromise !== null) {
      return connectPromise;
    }

    connectPromise = (async () => {
      try {
        assertCanonicalMongoConfig({
          MONGODB_URI: env.MONGODB_URI,
          MONGODB_DATABASE_NAME: env.MONGODB_DATABASE_NAME,
          MONGODB_EXPECTED_HOST: env.MONGODB_EXPECTED_HOST,
        });
      } catch (err) {
        lastState = 'down';
        logger.error(
          {
            err: sanitizeErrorForLog(err),
            target: redactedTarget,
          },
          'Invalid MongoDB configuration',
        );
        const safeMessage =
          err instanceof Error ? redactSecretsInText(err.message) : 'Invalid MongoDB configuration';
        throw new Error(safeMessage || 'Invalid MongoDB configuration');
      }

      const conn = createConnection();
      attachListeners(conn);
      connection = conn;

      try {
        await conn.openUri(env.MONGODB_URI, connectOptions);
        if (env.MONGODB_DATABASE_NAME !== undefined) {
          const actualDatabaseName = conn.db?.databaseName;
          if (actualDatabaseName !== env.MONGODB_DATABASE_NAME) {
            throw new Error(
              `MongoDB connected to unexpected database "${actualDatabaseName ?? 'unknown'}" instead of "${env.MONGODB_DATABASE_NAME}"`,
            );
          }
        }
        lastState = conn.readyState === 1 ? 'up' : 'down';
      } catch (err) {
        lastState = 'down';
        const sanitized = sanitizeErrorForLog(err);
        logger.error(
          {
            err: sanitized,
            target: redactedTarget,
          },
          'Failed to connect to MongoDB',
        );

        try {
          await conn.close(true);
        } catch {
          // Ignore close errors after failed initial openUri
        }
        if (connection === conn) {
          connection = null;
        }

        const safeMessage =
          err instanceof Error ? redactSecretsInText(err.message) : 'MongoDB connection failed';
        throw new Error(safeMessage || 'MongoDB connection failed');
      }
    })();

    try {
      await connectPromise;
    } finally {
      connectPromise = null;
    }
  }

  async function disconnect(): Promise<void> {
    if (connectPromise !== null) {
      try {
        await connectPromise;
      } catch {
        // Connect failed; continue disconnecting safely
      }
    }

    const activeConnection = connection;
    connection = null;
    lastState = 'down';

    if (activeConnection === null) {
      return;
    }

    try {
      await activeConnection.close();
      logger.info({ target: redactedTarget }, 'MongoDB disconnected cleanly');
    } catch (err) {
      logger.error(
        {
          err: sanitizeErrorForLog(err),
          target: redactedTarget,
        },
        'Error while closing MongoDB connection',
      );
      throw err;
    }
  }

  async function getHealth(): Promise<DependencyHealth> {
    const startedAt = Date.now();
    const activeConnection = connection;

    if (
      activeConnection === null ||
      activeConnection.readyState !== 1 ||
      activeConnection.db === undefined
    ) {
      lastState = 'down';
      return {
        status: 'down',
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'Unavailable',
      };
    }

    const dbHandle = activeConnection.db;
    try {
      await runWithTimeout(
        () => dbHandle.admin().ping(),
        healthPingTimeoutMs,
        `MongoDB health ping timed out after ${healthPingTimeoutMs}ms`,
      );
      lastState = 'up';
      return {
        status: 'up',
        latencyMs: Math.max(0, Date.now() - startedAt),
      };
    } catch (err) {
      const previousState = lastState;
      lastState = 'down';
      logger.warn(
        {
          err: sanitizeErrorForLog(err),
          target: redactedTarget,
          previousState,
        },
        'MongoDB health check failed',
      );
      return {
        status: 'down',
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'Unavailable',
      };
    }
  }

  return {
    connect,
    disconnect,
    getHealth,
    getConnection: () => connection,
    getConnectOptions: () => ({ ...connectOptions }),
  };
}
