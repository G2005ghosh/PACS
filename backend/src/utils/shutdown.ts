import type { AppLogger } from '../config/logger.js';
import { sanitizeErrorForLog } from './redact.js';

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 30000;

export interface ShutdownServerLike {
  listening?: boolean;
  close(callback: (err?: Error) => void): unknown;
  closeIdleConnections?: () => void;
}

export interface ShutdownQueuesLike {
  closeAll(timeoutMs?: number): Promise<void>;
}

export interface ShutdownRedisLike {
  disconnectAll(): Promise<void>;
}

export interface ShutdownDatabaseLike {
  disconnect(): Promise<void>;
}

export interface SignalTargetLike {
  on(event: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
  off?(event: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
  removeListener?(event: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
}

export interface CreateShutdownHandlerOptions {
  server?: ShutdownServerLike | null;
  queues?: ShutdownQueuesLike | null;
  redis?: ShutdownRedisLike | null;
  database?: ShutdownDatabaseLike | null;
  logger: AppLogger;
  timeoutMs?: number;
  onExit?: (code: number) => void;
}

export interface ShutdownHandler {
  (signal?: string): Promise<void>;
  shutdown(signal?: string): Promise<void>;
  isShuttingDown(): boolean;
  registerSignals(target?: SignalTargetLike): () => void;
}

async function closeHttpServer(server: ShutdownServerLike): Promise<void> {
  if (server.listening === false) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    server.close((err?: Error) => {
      if (err !== undefined) {
        const errno = err as NodeJS.ErrnoException;
        if (errno.code === 'ERR_SERVER_NOT_RUNNING') {
          resolve();
          return;
        }
        reject(err);
        return;
      }
      resolve();
    });
    server.closeIdleConnections?.();
  });
}

export function createShutdownHandler(options: CreateShutdownHandlerOptions): ShutdownHandler {
  const {
    server,
    queues,
    redis,
    database,
    logger,
    timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
    onExit = (code: number) => {
      process.exit(code);
    },
  } = options;

  let inFlightShutdown: Promise<void> | null = null;
  let exited = false;

  function triggerExit(code: number): void {
    if (!exited) {
      exited = true;
      onExit(code);
    }
  }

  async function executeShutdown(signal: string): Promise<void> {
    let hadError = false;
    let timedOut = false;

    logger.info({ signal, timeoutMs }, 'Graceful shutdown initiated');

    const timer = setTimeout(() => {
      timedOut = true;
      logger.error({ signal, timeoutMs }, 'Graceful shutdown timed out; forcing exit');
      triggerExit(1);
    }, timeoutMs);
    timer.unref?.();

    try {
      if (server !== undefined && server !== null) {
        try {
          await closeHttpServer(server);
          logger.info({ signal }, 'HTTP server closed');
        } catch (err) {
          hadError = true;
          logger.error({ signal, err: sanitizeErrorForLog(err) }, 'Error closing HTTP server');
        }
      }

      if (queues !== undefined && queues !== null) {
        try {
          await queues.closeAll(timeoutMs);
          logger.info({ signal }, 'BullMQ queues drained and closed');
        } catch (err) {
          hadError = true;
          logger.error({ signal, err: sanitizeErrorForLog(err) }, 'Error closing BullMQ queues');
        }
      }

      if (redis !== undefined && redis !== null) {
        try {
          await redis.disconnectAll();
          logger.info({ signal }, 'Redis clients disconnected');
        } catch (err) {
          hadError = true;
          logger.error({ signal, err: sanitizeErrorForLog(err) }, 'Error disconnecting Redis');
        }
      }

      if (database !== undefined && database !== null) {
        try {
          await database.disconnect();
          logger.info({ signal }, 'MongoDB connection closed');
        } catch (err) {
          hadError = true;
          logger.error({ signal, err: sanitizeErrorForLog(err) }, 'Error closing MongoDB');
        }
      }
    } finally {
      clearTimeout(timer);
    }

    if (!timedOut) {
      logger.info({ signal, hadError }, 'Graceful shutdown complete');
      triggerExit(hadError ? 1 : 0);
    }
  }

  function shutdown(signal = 'SIGTERM'): Promise<void> {
    if (inFlightShutdown !== null) {
      logger.warn({ signal }, 'Duplicate shutdown signal ignored while shutdown is in progress');
      return inFlightShutdown;
    }

    inFlightShutdown = executeShutdown(signal);
    return inFlightShutdown;
  }

  function registerSignals(target: SignalTargetLike = process): () => void {
    const onSigTerm = (): void => {
      void shutdown('SIGTERM');
    };
    const onSigInt = (): void => {
      void shutdown('SIGINT');
    };

    target.on('SIGTERM', onSigTerm);
    target.on('SIGINT', onSigInt);

    return () => {
      if (typeof target.off === 'function') {
        target.off('SIGTERM', onSigTerm);
        target.off('SIGINT', onSigInt);
      } else if (typeof target.removeListener === 'function') {
        target.removeListener('SIGTERM', onSigTerm);
        target.removeListener('SIGINT', onSigInt);
      }
    };
  }

  const handler: ShutdownHandler = Object.assign((signal?: string) => shutdown(signal), {
    shutdown,
    isShuttingDown: () => inFlightShutdown !== null,
    registerSignals,
  });

  return handler;
}
