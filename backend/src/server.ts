import type { Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createDatabaseManager } from './database/mongoose.js';
import { createQueueRegistry, type QueueRegistry } from './queues/index.js';
import { createRedisManager } from './redis/index.js';
import { redactSecretsInText, sanitizeErrorForLog } from './utils/redact.js';
import { createShutdownHandler, type ShutdownHandler } from './utils/shutdown.js';

export interface RunningServerContext {
  server: Server;
  shutdownHandler: ShutdownHandler;
}

export async function startServer(): Promise<RunningServerContext> {
  dotenv.config();

  const env = loadEnv();
  const logger = createLogger(env);

  const database = createDatabaseManager({ env, logger });
  const redis = createRedisManager({ env, logger });

  try {
    await database.connect();
  } catch (err) {
    logger.warn(
      { err: sanitizeErrorForLog(err) },
      'MongoDB is unavailable at startup; readiness probe will report 503 until connected',
    );
  }

  try {
    await redis.connectAll();
  } catch (err) {
    logger.warn(
      { err: sanitizeErrorForLog(err) },
      'Redis is unavailable at startup; readiness probe will report 503 until connected',
    );
  }

  let queues: QueueRegistry | undefined;
  let server: Server;

  try {
    queues = createQueueRegistry({
      connection: redis.queueClient.client,
      prefix: env.REDIS_KEY_PREFIX,
      logger,
    });

    const app = createApp({
      env,
      logger,
      getDatabaseHealth: () => database.getHealth(),
      getRedisSecurityHealth: () => redis.securityClient.getHealth(),
      getRedisQueueHealth: () => redis.queueClient.getHealth(),
      getDatabaseConnection: () => database.getConnection(),
      getRedisSecurityClient: () => redis.securityClient.client,
    });

    server = await new Promise<Server>((resolve, reject) => {
      const httpServer = app.listen(env.PORT, () => {
        logger.info(
          {
            port: env.PORT,
            nodeEnv: env.NODE_ENV,
          },
          'BFMS PACS backend server listening',
        );
        resolve(httpServer);
      });

      httpServer.once('error', (err) => {
        logger.error({ err: sanitizeErrorForLog(err) }, 'HTTP server failed to start');
        reject(err);
      });
    });
  } catch (err) {
    try {
      await Promise.allSettled([
        queues !== undefined ? queues.closeAll(env.SHUTDOWN_TIMEOUT_MS) : Promise.resolve(),
      ]);
      await Promise.allSettled([redis.disconnectAll(), database.disconnect()]);
    } catch {
      // Best-effort cleanup before rethrowing startup error
    }
    throw err;
  }

  const shutdownHandler = createShutdownHandler({
    server,
    queues,
    redis,
    database,
    logger,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  });
  shutdownHandler.registerSignals();

  server.on('error', (err) => {
    logger.error({ err: sanitizeErrorForLog(err) }, 'HTTP server runtime error');
  });

  return { server, shutdownHandler };
}

function isMainEntrypoint(): boolean {
  const entryPath = process.argv[1];
  if (entryPath === undefined || entryPath.length === 0) {
    return false;
  }
  const currentFile = path.resolve(fileURLToPath(import.meta.url));
  const invokedFile = path.resolve(entryPath);
  if (process.platform === 'win32') {
    return currentFile.toLowerCase() === invokedFile.toLowerCase();
  }
  return currentFile === invokedFile;
}

if (isMainEntrypoint()) {
  startServer().catch((err: unknown) => {
    const rawMessage = err instanceof Error ? err.message : 'Fatal startup error';
    process.stderr.write(`${redactSecretsInText(rawMessage)}\n`);
    process.exit(1);
  });
}
