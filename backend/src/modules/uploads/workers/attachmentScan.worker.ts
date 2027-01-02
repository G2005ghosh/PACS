import { Types } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import type { QueueRegistry } from '../../../queues/index.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import type { AuthConnectionProvider } from '../../auth/models/index.js';
import type { AuthAuditRepository } from '../../auth/repositories/authAudit.repository.js';
import { requireUploadsModels } from '../models/upload.models.js';
import type { ClamAvClient } from '../security/clamavClient.js';
import type { StorageProvider } from '../storage/index.js';

export interface AttachmentScanJobData {
  attachmentId: string;
  uploadId?: string;
  uploadRef?: string;
  requestedByUserId?: string;
  requestedByLoginId?: string;
}

export interface AttachmentScanProcessorDeps {
  getDatabaseConnection: AuthConnectionProvider;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  storageProvider: StorageProvider;
  clamAvClient: ClamAvClient;
  logger: AppLogger;
  queueRegistry?: Pick<QueueRegistry, 'moveToDeadLetter'>;
}

export interface AttachmentScanJobResult {
  attachmentId: string;
  scanStatus: 'CLEAN' | 'INFECTED';
  signature: string | null;
}

/**
 * Pure BullMQ job processor for the approved `attachment-scan` queue.
 * - Never marks a file CLEAN without a verified `stream: OK` verdict from clamd.
 * - Persists an immutable ATTACHMENT_SCANNED audit event.
 * - Routes exhausted errors to `attachment-scan-dlq` when queueRegistry is provided.
 */
export function createAttachmentScanProcessor(deps: AttachmentScanProcessorDeps) {
  const { getDatabaseConnection, authAuditRepository, storageProvider, clamAvClient, logger } = deps;

  return async function processAttachmentScanJob(
    data: AttachmentScanJobData,
  ): Promise<AttachmentScanJobResult> {
    if (!Types.ObjectId.isValid(data.attachmentId)) {
      throw new Error(`Invalid attachmentId for scan job: ${data.attachmentId}`);
    }

    const models = requireUploadsModels(getDatabaseConnection);
    const att = await models.Attachment.findById(data.attachmentId).lean().exec();
    if (!att) {
      throw new Error(`Attachment not found for scan job: ${data.attachmentId}`);
    }

    if (att.scanStatus === 'CLEAN' || att.scanStatus === 'INFECTED') {
      return {
        attachmentId: att._id.toString(),
        scanStatus: att.scanStatus,
        signature: null,
      };
    }

    if (!storageProvider.readBuffer) {
      throw new Error(
        `Storage provider "${att.storageProvider}" does not expose readBuffer for ClamAV scanning yet`,
      );
    }

    const buffer = await storageProvider.readBuffer({
      storageKey: att.storageKey,
      cloudinaryPublicId: att.cloudinaryPublicId,
      resourceType: att.resourceType,
    });

    const verdict = await clamAvClient.scanBuffer(buffer);

    await models.Attachment.updateOne(
      { _id: att._id },
      { $set: { scanStatus: verdict.status } },
    ).exec();

    await authAuditRepository.append({
      actorUserId: data.requestedByUserId ?? '000000000000000000000000',
      actorLoginId: data.requestedByLoginId ?? 'system:clamav-worker',
      actorRole: 'SYSTEM',
      action: 'ATTACHMENT_SCANNED',
      module: 'uploads',
      recordRef: data.uploadRef ?? att.storageKey,
      recordId: att._id.toString(),
      districtId: att.districtId ? att.districtId.toString() : null,
      societyId: att.societyId ? att.societyId.toString() : null,
      pacsId: att.pacsId ? att.pacsId.toString() : null,
      previousValue: { scanStatus: att.scanStatus },
      updatedValue: {
        scanStatus: verdict.status,
        signature: verdict.signature,
      },
      outcome: verdict.status === 'CLEAN' ? 'SUCCESS' : 'DENIED',
      severity: verdict.status === 'INFECTED' ? 'HIGH' : 'LOW',
      ipAddress: '127.0.0.1',
      userAgent: 'bfms-pacs:attachment-scan-worker',
      requestId: `scan-${att._id.toString()}`,
    });

    logger.info(
      {
        attachmentId: att._id.toString(),
        scanStatus: verdict.status,
      },
      'ClamAV attachment scan completed',
    );

    return {
      attachmentId: att._id.toString(),
      scanStatus: verdict.status,
      signature: verdict.signature,
    };
  };
}

export async function handleScanJobFailure(
  deps: Pick<AttachmentScanProcessorDeps, 'queueRegistry' | 'logger'>,
  jobMeta: { jobId?: string; data: AttachmentScanJobData; attemptsMade: number; err: unknown },
): Promise<void> {
  const reason =
    jobMeta.err instanceof Error ? jobMeta.err.message : 'ClamAV scan job failed unexpectedly';
  deps.logger.error(
    {
      attachmentId: jobMeta.data.attachmentId,
      attemptsMade: jobMeta.attemptsMade,
      err: sanitizeErrorForLog(jobMeta.err),
    },
    'Attachment scan job failed; leaving scanStatus PENDING',
  );
  if (deps.queueRegistry) {
    await deps.queueRegistry.moveToDeadLetter('attachment-scan', {
      jobId: jobMeta.jobId,
      jobName: 'scan-attachment',
      data: jobMeta.data,
      failedReason: reason,
      attemptsMade: jobMeta.attemptsMade,
    });
  }
}
