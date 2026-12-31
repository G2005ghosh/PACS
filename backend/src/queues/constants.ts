import type { DefaultJobOptions } from 'bullmq';

export const APPROVED_QUEUE_NAMES = [
  'attendance-sync',
  'notifications-dispatch',
  'report-exports',
  'upload-processing',
  'attachment-scan',
] as const;

export type ApprovedQueueName = (typeof APPROVED_QUEUE_NAMES)[number];

export type DeadLetterQueueName<T extends ApprovedQueueName = ApprovedQueueName> = `${T}-dlq`;

export function getDeadLetterQueueName<T extends ApprovedQueueName>(
  queueName: T,
): DeadLetterQueueName<T> {
  return `${queueName}-dlq`;
}

export const DEAD_LETTER_QUEUE_NAMES: Readonly<Record<ApprovedQueueName, DeadLetterQueueName>> = {
  'attendance-sync': 'attendance-sync-dlq',
  'notifications-dispatch': 'notifications-dispatch-dlq',
  'report-exports': 'report-exports-dlq',
  'upload-processing': 'upload-processing-dlq',
  'attachment-scan': 'attachment-scan-dlq',
} as const;

export const DEFAULT_BACKOFF_POLICY = {
  type: 'exponential',
  delay: 2000,
  jitter: 0.25,
} as const;

export const DEFAULT_RETENTION_POLICY = {
  removeOnComplete: {
    count: 1000,
    age: 86400,
  },
  removeOnFail: {
    count: 5000,
    age: 604800,
  },
} as const;

export const QUEUE_ATTEMPTS: Readonly<Record<ApprovedQueueName, number>> = {
  'attendance-sync': 5,
  'notifications-dispatch': 5,
  'report-exports': 3,
  'upload-processing': 3,
  'attachment-scan': 3,
} as const;

export const QUEUE_POLICIES: Readonly<Record<ApprovedQueueName, DefaultJobOptions>> = {
  'attendance-sync': {
    attempts: QUEUE_ATTEMPTS['attendance-sync'],
    backoff: { ...DEFAULT_BACKOFF_POLICY },
    removeOnComplete: { ...DEFAULT_RETENTION_POLICY.removeOnComplete },
    removeOnFail: { ...DEFAULT_RETENTION_POLICY.removeOnFail },
  },
  'notifications-dispatch': {
    attempts: QUEUE_ATTEMPTS['notifications-dispatch'],
    backoff: { ...DEFAULT_BACKOFF_POLICY },
    removeOnComplete: { ...DEFAULT_RETENTION_POLICY.removeOnComplete },
    removeOnFail: { ...DEFAULT_RETENTION_POLICY.removeOnFail },
  },
  'report-exports': {
    attempts: QUEUE_ATTEMPTS['report-exports'],
    backoff: { ...DEFAULT_BACKOFF_POLICY },
    removeOnComplete: { ...DEFAULT_RETENTION_POLICY.removeOnComplete },
    removeOnFail: { ...DEFAULT_RETENTION_POLICY.removeOnFail },
  },
  'upload-processing': {
    attempts: QUEUE_ATTEMPTS['upload-processing'],
    backoff: { ...DEFAULT_BACKOFF_POLICY },
    removeOnComplete: { ...DEFAULT_RETENTION_POLICY.removeOnComplete },
    removeOnFail: { ...DEFAULT_RETENTION_POLICY.removeOnFail },
  },
  'attachment-scan': {
    attempts: QUEUE_ATTEMPTS['attachment-scan'],
    backoff: { ...DEFAULT_BACKOFF_POLICY },
    removeOnComplete: { ...DEFAULT_RETENTION_POLICY.removeOnComplete },
    removeOnFail: { ...DEFAULT_RETENTION_POLICY.removeOnFail },
  },
} as const;

export const DLQ_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 1,
  removeOnComplete: { ...DEFAULT_RETENTION_POLICY.removeOnComplete },
  removeOnFail: { ...DEFAULT_RETENTION_POLICY.removeOnFail },
};
