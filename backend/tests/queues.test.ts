/**
 * Mocked unit tests for BullMQ queue registry, retry/backoff/retention policies,
 * UnrecoverableError 4xx classification, deterministic jobIds, DLQ routing, and bounded closeAll.
 *
 * NOTE: These are mocked unit tests using an injected fake QueueLike factory.
 * They do NOT connect to Redis or execute live BullMQ workers.
 */

import { EventEmitter } from 'node:events';
import net from 'node:net';
import { UnrecoverableError, type JobsOptions, type QueueOptions } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createLogger } from '../src/config/logger.js';
import {
  APPROVED_QUEUE_NAMES,
  buildAttendanceJobId,
  buildDeterministicJobId,
  buildExportJobId,
  buildReminderJobId,
  classifyQueueError,
  createQueueRegistry,
  DEAD_LETTER_QUEUE_NAMES,
  QUEUE_POLICIES,
  sanitizeJobIdSegment,
  toUnrecoverableIf4xx,
  type QueueLike,
} from '../src/queues/index.js';
import { createRedisManager } from '../src/redis/index.js';
import { AppError, ErrorCode, NotFoundError, ValidationError } from '../src/shared/errors.js';

interface FakeQueueInstance {
  name: string;
  options: QueueOptions;
  queue: QueueLike & EventEmitter;
  connection: EventEmitter;
  addSpy: ReturnType<typeof vi.fn>;
  closeSpy: ReturnType<typeof vi.fn>;
}

function createFakeQueueFactory() {
  const instances = new Map<string, FakeQueueInstance>();

  const factory = (name: string, options: QueueOptions): QueueLike => {
    const emitter = new EventEmitter();
    const connection = new EventEmitter();
    const addSpy = vi.fn(async (jobName: string, _data: unknown, opts?: JobsOptions) => ({
      id: opts?.jobId ?? 'generated-id',
      name: jobName,
    }));
    const closeSpy = vi.fn(async () => {});

    const queue = Object.assign(emitter, {
      name,
      connection,
      add: addSpy,
      close: closeSpy,
    }) as unknown as QueueLike & EventEmitter;

    instances.set(name, { name, options, queue, connection, addSpy, closeSpy });
    return queue;
  };

  return { factory, instances };
}

describe('BullMQ QueueRegistry — approved queues, policies, DLQ & shutdown drain', () => {
  it('initializes exact 5 approved queues and 5 companion DLQs without auto-enqueuing fake jobs', () => {
    const { factory, instances } = createFakeQueueFactory();
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    const errorSpy = vi.spyOn(logger, 'error');

    const registry = createQueueRegistry({
      connection: { host: 'localhost', port: 6379 },
      prefix: 'bfms:test',
      logger,
      createQueue: factory,
    });

    expect(registry.getQueueNames()).toEqual([
      'attendance-sync',
      'notifications-dispatch',
      'report-exports',
      'upload-processing',
      'attachment-scan',
    ]);
    expect(registry.getAllQueues()).toHaveLength(10);
    expect(instances.size).toBe(10);

    for (const queueName of APPROVED_QUEUE_NAMES) {
      const dlqName = DEAD_LETTER_QUEUE_NAMES[queueName];
      const primary = instances.get(queueName);
      const dlq = instances.get(dlqName);

      expect(primary).toBeDefined();
      expect(dlq).toBeDefined();
      expect(registry.getQueue(queueName).name).toBe(queueName);
      expect(registry.getDeadLetterQueue(queueName).name).toBe(dlqName);

      // No fake jobs created on startup
      expect(primary?.addSpy).not.toHaveBeenCalled();
      expect(dlq?.addSpy).not.toHaveBeenCalled();

      // Error listener attached on every primary and DLQ queue
      expect(primary?.queue.listenerCount('error')).toBeGreaterThanOrEqual(1);
      expect(dlq?.queue.listenerCount('error')).toBeGreaterThanOrEqual(1);
    }

    // Emitting an error event must not crash
    instances
      .get('attendance-sync')
      ?.queue.emit('error', new Error('redis://user:pass@host/0 down'));
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(':pass@');
  });

  it('applies approved retry attempts, exponential backoff + jitter, and retention policies', () => {
    expect(QUEUE_POLICIES['attendance-sync'].attempts).toBe(5);
    expect(QUEUE_POLICIES['notifications-dispatch'].attempts).toBe(5);
    expect(QUEUE_POLICIES['report-exports'].attempts).toBe(3);
    expect(QUEUE_POLICIES['upload-processing'].attempts).toBe(3);
    expect(QUEUE_POLICIES['attachment-scan'].attempts).toBe(3);

    for (const queueName of APPROVED_QUEUE_NAMES) {
      const policy = QUEUE_POLICIES[queueName];
      expect(policy.backoff).toEqual({ type: 'exponential', delay: 2000, jitter: 0.25 });
      expect(policy.removeOnComplete).toEqual({ count: 1000, age: 86400 });
      expect(policy.removeOnFail).toEqual({ count: 5000, age: 604800 });
    }
  });

  it('routes failed job metadata to companion <queue>-dlq with redacted reason and deterministic jobId', async () => {
    const { factory, instances } = createFakeQueueFactory();
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

    const registry = createQueueRegistry({
      connection: { host: 'localhost', port: 6379 },
      logger,
      createQueue: factory,
    });

    await registry.moveToDeadLetter('report-exports', {
      jobId: 'export:rep-42',
      jobName: 'generate-export',
      data: { reportId: 'rep-42' },
      failedReason: 'Failed with token=secretTokenValue',
      attemptsMade: 3,
      failedAt: '2026-12-30T18:00:00.000Z',
    });

    const dlqAdd = instances.get('report-exports-dlq')?.addSpy;
    expect(dlqAdd).toHaveBeenCalledTimes(1);
    expect(dlqAdd).toHaveBeenCalledWith(
      'generate-export',
      {
        originalQueue: 'report-exports',
        jobId: 'export:rep-42',
        jobName: 'generate-export',
        data: { reportId: 'rep-42' },
        failedReason: 'Failed with token=[REDACTED]',
        attemptsMade: 3,
        failedAt: '2026-12-30T18:00:00.000Z',
      },
      { jobId: 'dlq__report-exports__export-rep-42' },
    );
  });

  it('closeAll closes all 10 queues cleanly and enforces bounded timeout when a queue hangs', async () => {
    const { factory, instances } = createFakeQueueFactory();
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

    const registry = createQueueRegistry({
      connection: { host: 'localhost', port: 6379 },
      logger,
      createQueue: factory,
    });

    await registry.closeAll(1000);
    for (const instance of instances.values()) {
      expect(instance.closeSpy).toHaveBeenCalledTimes(1);
      // closeAll() attaches post-close 'error' guard on queue.connection
      expect(instance.connection.listenerCount('error')).toBeGreaterThanOrEqual(1);
      expect(() =>
        instance.connection.emit('error', new Error('Connection is closed')),
      ).not.toThrow();
    }

    // Hanging close triggers bounded timeout rejection
    const { factory: hangFactory, instances: hangInstances } = createFakeQueueFactory();
    const hangingRegistry = createQueueRegistry({
      connection: { host: 'localhost', port: 6379 },
      logger,
      createQueue: hangFactory,
    });

    hangInstances
      .get('attachment-scan')
      ?.closeSpy.mockImplementationOnce(() => new Promise(() => {}));
    await expect(hangingRegistry.closeAll(30)).rejects.toThrow(/timed out after 30ms/);
  });

  it('closes real BullMQ Queues backed by real lazyConnect ioredis on an unprovisioned port without unhandled error crashes', async () => {
    // Reserve and immediately release an ephemeral port so nothing is listening on it
    const closedPort = await new Promise<number>((resolve, reject) => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        const port = typeof addr === 'object' && addr !== null ? addr.port : 63999;
        srv.close((closeErr) => {
          if (closeErr) {
            reject(closeErr);
            return;
          }
          resolve(port);
        });
      });
    });

    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    const redis = createRedisManager({
      env: {
        REDIS_QUEUE_URL: `redis://127.0.0.1:${closedPort}/0`,
        REDIS_SECURITY_URL: `redis://127.0.0.1:${closedPort}/1`,
        REDIS_TLS_ENABLED: false,
      },
      logger,
    });

    const queues = createQueueRegistry({
      connection: redis.queueClient.client,
      prefix: 'bfms:test',
      logger,
    });

    const uncaughtErrors: unknown[] = [];
    const onUnhandled = (err: unknown) => {
      uncaughtErrors.push(err);
    };
    process.on('uncaughtException', onUnhandled);
    process.on('unhandledRejection', onUnhandled);

    try {
      await expect(queues.closeAll(5000)).resolves.toBeUndefined();
      await expect(redis.disconnectAll()).resolves.toBeUndefined();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(uncaughtErrors).toEqual([]);
    } finally {
      process.off('uncaughtException', onUnhandled);
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('classifyQueueError & toUnrecoverableIf4xx', () => {
  it('wraps permanent 4xx errors and ZodError in UnrecoverableError while redacting secrets', () => {
    const appErr = new ValidationError('Bad input token=secretVal123');
    const classifiedApp = classifyQueueError(appErr);
    expect(classifiedApp.recoverable).toBe(false);
    expect(classifiedApp.statusCode).toBe(400);
    expect(classifiedApp.error).toBeInstanceOf(UnrecoverableError);
    expect(classifiedApp.error.message).not.toContain('secretVal123');

    const notFound = toUnrecoverableIf4xx(new NotFoundError('Record missing'));
    expect(notFound).toBeInstanceOf(UnrecoverableError);

    const zodResult = z.object({ id: z.string() }).safeParse({});
    expect(zodResult.success).toBe(false);
    if (!zodResult.success) {
      expect(toUnrecoverableIf4xx(zodResult.error)).toBeInstanceOf(UnrecoverableError);
    }

    expect(toUnrecoverableIf4xx({ status: 422, message: 'Unprocessable' })).toBeInstanceOf(
      UnrecoverableError,
    );
    expect(
      toUnrecoverableIf4xx({ response: { status: 403 }, message: 'Forbidden' }),
    ).toBeInstanceOf(UnrecoverableError);

    const existing = new UnrecoverableError('already unrecoverable');
    expect(toUnrecoverableIf4xx(existing)).toBe(existing);
  });

  it('keeps transient 408, 429, 5xx, and generic network errors retryable', () => {
    const rateLimited = classifyQueueError(new AppError(ErrorCode.RATE_LIMITED, 429, 'Slow down'));
    expect(rateLimited.recoverable).toBe(true);
    expect(rateLimited.error).not.toBeInstanceOf(UnrecoverableError);

    const timeout = classifyQueueError({ statusCode: 408, message: 'Request Timeout' });
    expect(timeout.recoverable).toBe(true);
    expect(timeout.error).not.toBeInstanceOf(UnrecoverableError);

    const serverErr = classifyQueueError(
      new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503, 'Upstream down'),
    );
    expect(serverErr.recoverable).toBe(true);
    expect(serverErr.error).not.toBeInstanceOf(UnrecoverableError);

    const netErr = classifyQueueError(new Error('ETIMEDOUT'));
    expect(netErr.recoverable).toBe(true);
    expect(netErr.error).not.toBeInstanceOf(UnrecoverableError);
  });
});

describe('Deterministic jobId builders', () => {
  it('sanitizes ":" and unsafe characters and joins segments with "__"', () => {
    expect(sanitizeJobIdSegment('pacs:001')).toBe('pacs-001');
    expect(buildDeterministicJobId(['export', 'job:2026:01'])).toBe('export__job-2026-01');
    expect(buildExportJobId('rep:99')).toBe('export__rep-99');
    expect(buildAttendanceJobId('2026-12-30', 'DIST:04')).toBe('attendance__2026-12-30__DIST-04');
    expect(buildReminderJobId('DUE:7D', 'loan:55', '2026-12-30')).toBe(
      'reminder__DUE-7D__loan-55__2026-12-30',
    );
  });

  it('rejects empty arrays or empty/non-alphanumeric segments', () => {
    expect(() => buildDeterministicJobId([])).toThrow();
    expect(() => sanitizeJobIdSegment('   ')).toThrow();
    expect(() => sanitizeJobIdSegment(':::')).toThrow();
  });
});
