import { Queue, type ConnectionOptions, type JobsOptions, type QueueOptions } from 'bullmq';
import type { AppLogger } from '../config/logger.js';
import type { RedisClientLike } from '../redis/types.js';
import { redactSecretsInText, sanitizeErrorForLog } from '../utils/redact.js';
import {
  APPROVED_QUEUE_NAMES,
  DEAD_LETTER_QUEUE_NAMES,
  DLQ_JOB_OPTIONS,
  QUEUE_POLICIES,
  type ApprovedQueueName,
  type DeadLetterQueueName,
} from './constants.js';
import { buildDeterministicJobId } from './jobIds.js';

const DEFAULT_CLOSE_TIMEOUT_MS = 30000;

export interface QueueLike {
  readonly name: string;
  add(name: string, data: unknown, opts?: JobsOptions): Promise<unknown>;
  close(): Promise<void>;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export type QueueFactory = (name: string, options: QueueOptions) => QueueLike;

export interface DeadLetterJobMeta {
  jobId?: string;
  jobName: string;
  data: unknown;
  failedReason: string;
  attemptsMade: number;
  failedAt?: string;
}

export interface CreateQueueRegistryOptions {
  connection: RedisClientLike | ConnectionOptions;
  prefix?: string;
  logger: AppLogger;
  createQueue?: QueueFactory;
}

export interface QueueRegistry {
  getQueue(name: ApprovedQueueName): QueueLike;
  getDeadLetterQueue(name: ApprovedQueueName): QueueLike;
  getQueueNames(): readonly ApprovedQueueName[];
  getAllQueues(): readonly QueueLike[];
  moveToDeadLetter(queueName: ApprovedQueueName, jobMeta: DeadLetterJobMeta): Promise<unknown>;
  closeAll(timeoutMs?: number): Promise<void>;
}

function isApprovedQueueName(name: string): name is ApprovedQueueName {
  return (APPROVED_QUEUE_NAMES as readonly string[]).includes(name);
}

export function createQueueRegistry(options: CreateQueueRegistryOptions): QueueRegistry {
  const {
    connection,
    prefix,
    logger,
    createQueue = (name, queueOptions) => new Queue(name, queueOptions) as unknown as QueueLike,
  } = options;

  const mainQueues = new Map<ApprovedQueueName, QueueLike>();
  const dlqQueues = new Map<ApprovedQueueName, QueueLike>();
  const allQueues: QueueLike[] = [];

  function attachErrorListener(queue: QueueLike, queueType: 'primary' | 'dlq'): void {
    queue.on('error', (err: unknown) => {
      logger.error(
        {
          queue: queue.name,
          queueType,
          err: sanitizeErrorForLog(err),
        },
        'BullMQ queue error',
      );
    });
  }

  for (const queueName of APPROVED_QUEUE_NAMES) {
    const primaryQueue = createQueue(queueName, {
      connection: connection as ConnectionOptions,
      ...(prefix !== undefined ? { prefix } : {}),
      defaultJobOptions: { ...QUEUE_POLICIES[queueName] },
    });
    attachErrorListener(primaryQueue, 'primary');
    mainQueues.set(queueName, primaryQueue);
    allQueues.push(primaryQueue);

    const dlqName: DeadLetterQueueName = DEAD_LETTER_QUEUE_NAMES[queueName];
    const dlqQueue = createQueue(dlqName, {
      connection: connection as ConnectionOptions,
      ...(prefix !== undefined ? { prefix } : {}),
      defaultJobOptions: { ...DLQ_JOB_OPTIONS },
    });
    attachErrorListener(dlqQueue, 'dlq');
    dlqQueues.set(queueName, dlqQueue);
    allQueues.push(dlqQueue);
  }

  function getQueue(name: ApprovedQueueName): QueueLike {
    const queue = mainQueues.get(name);
    if (queue === undefined) {
      throw new Error(`Unknown approved queue: ${name}`);
    }
    return queue;
  }

  function getDeadLetterQueue(name: ApprovedQueueName): QueueLike {
    const queue = dlqQueues.get(name);
    if (queue === undefined) {
      throw new Error(`Unknown approved dead-letter queue for: ${name}`);
    }
    return queue;
  }

  async function moveToDeadLetter(
    queueName: ApprovedQueueName,
    jobMeta: DeadLetterJobMeta,
  ): Promise<unknown> {
    if (!isApprovedQueueName(queueName)) {
      throw new Error(`Unknown approved queue: ${String(queueName)}`);
    }

    const dlq = getDeadLetterQueue(queueName);
    const payload = {
      originalQueue: queueName,
      jobId: jobMeta.jobId,
      jobName: jobMeta.jobName,
      data: jobMeta.data,
      failedReason: redactSecretsInText(jobMeta.failedReason),
      attemptsMade: jobMeta.attemptsMade,
      failedAt: jobMeta.failedAt ?? new Date().toISOString(),
    };

    const jobOpts: JobsOptions =
      jobMeta.jobId !== undefined && jobMeta.jobId.trim().length > 0
        ? { jobId: buildDeterministicJobId(['dlq', queueName, jobMeta.jobId]) }
        : {};

    return dlq.add(jobMeta.jobName, payload, jobOpts);
  }

  async function closeAll(timeoutMs = DEFAULT_CLOSE_TIMEOUT_MS): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;

    const closePromises = Promise.allSettled(
      allQueues.map(async (queue) => {
        try {
          await queue.close();
        } catch (err) {
          logger.error(
            {
              queue: queue.name,
              err: sanitizeErrorForLog(err),
            },
            'Failed to close BullMQ queue cleanly',
          );
          throw err;
        } finally {
          type ErrorListenable = {
            on?: (event: string, listener: (err: unknown) => void) => unknown;
          };
          const queueWithConnection = queue as {
            backend?: { connection?: ErrorListenable };
            connection?: ErrorListenable;
          };
          const internalConnection =
            queueWithConnection.backend?.connection ?? queueWithConnection.connection;
          internalConnection?.on?.('error', () => {});
        }
      }),
    );

    const timeoutPromise = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve('timeout');
      }, timeoutMs);
    });

    try {
      const outcome = await Promise.race([closePromises, timeoutPromise]);
      if (outcome === 'timeout' || timedOut) {
        logger.error({ timeoutMs }, 'BullMQ queue registry close timed out');
        throw new Error(`Queue closeAll timed out after ${timeoutMs}ms`);
      }

      const rejected = outcome.filter(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      if (rejected.length > 0) {
        throw new Error(`Failed to close ${rejected.length} BullMQ queue(s)`);
      }
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  return {
    getQueue,
    getDeadLetterQueue,
    getQueueNames: () => APPROVED_QUEUE_NAMES,
    getAllQueues: () => [...allQueues],
    moveToDeadLetter,
    closeAll,
  };
}
