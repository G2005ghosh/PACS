import { randomBytes } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import {
  AppError,
  ConflictError,
  ErrorCode,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../../shared/errors.js';
import type { ResolvedUserScope } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import type { AuthConnectionProvider } from '../../auth/models/index.js';
import type { AuthAuditRepository } from '../../auth/repositories/authAudit.repository.js';
import {
  requireUploadsModels,
  type AttachmentRecord,
  type DataUploadRecord,
  type ImportApprovalMetadata,
  type ImportExecutionSummary,
  type ImportPreviewSummary,
  type ImportStatus,
  type UploadRowRecord,
} from '../models/upload.models.js';
import { IMPORT_ADAPTERS, loadImportReferenceSnapshot } from './importAdapters.js';
import type { UploadRequestMeta } from './uploads.service.js';

export interface ImportServiceDeps {
  getDatabaseConnection: AuthConnectionProvider;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  logger: AppLogger;
}

export interface ImportStatusDto {
  uploadId: string;
  uploadRef: string;
  entityType: DataUploadRecord['entityType'];
  fileName: string;
  uploadedByLoginId: string;
  uploadedByRole: string;
  targetLabel: string | null;
  uploadStatus: DataUploadRecord['status'];
  scanStatus: AttachmentRecord['scanStatus'];
  importStatus: ImportStatus;
  targetCollection: string | null;
  targetBlockedReason: string | null;
  summary: DataUploadRecord['summary'];
  previewedAt: string | null;
  previewSummary: ImportPreviewSummary | null;
  approval: {
    decision: 'APPROVED' | 'REJECTED';
    decidedByLoginId: string;
    decidedByRole: string;
    decidedAt: string;
    confirmUploadRef: string;
    reason: string | null;
    approvedEligibleCount: number;
  } | null;
  importStartedAt: string | null;
  importCompletedAt: string | null;
  importSummary: ImportExecutionSummary | null;
}

function assertUploadAccess(doc: DataUploadRecord, scope: ResolvedUserScope): void {
  if (scope.type === 'ALL') return;
  if (scope.type === 'DISTRICT' && scope.districtId) {
    if (doc.districtId?.toString() === scope.districtId) return;
    throw new ForbiddenError('Upload batch is outside your district jurisdiction');
  }
  if (scope.type === 'SOCIETY' && scope.societyId) {
    if (doc.societyId?.toString() === scope.societyId) return;
    throw new ForbiddenError('Upload batch is outside your society jurisdiction');
  }
  if (scope.type === 'PACS' && scope.pacsId) {
    if (doc.pacsId?.toString() === scope.pacsId) return;
    throw new ForbiddenError('Upload batch is outside your PACS jurisdiction');
  }
  if (doc.uploadedBy.toString() === scope.userId) return;
  throw new ForbiddenError('Upload batch is outside your authorized scope');
}

function assertCentralAdminApprover(meta: UploadRequestMeta): void {
  if (meta.actor.roleCode !== 'CENTRAL_ADMIN') {
    throw new ForbiddenError(
      'Only a Central Administrator is authorized to approve, reject, or execute production imports',
      ErrorCode.FORBIDDEN,
    );
  }
}

function toImportStatusDto(doc: DataUploadRecord, att: AttachmentRecord | null): ImportStatusDto {
  const adapter = IMPORT_ADAPTERS[doc.entityType];
  return {
    uploadId: doc._id.toString(),
    uploadRef: doc.uploadRef,
    entityType: doc.entityType,
    fileName: doc.fileName,
    uploadedByLoginId: doc.uploadedByLoginId,
    uploadedByRole: doc.uploadedByRole ?? 'CENTRAL_ADMIN',
    targetLabel: doc.targetLabel ?? null,
    uploadStatus: doc.status,
    scanStatus: att?.scanStatus ?? 'PENDING',
    importStatus: doc.importStatus ?? 'NOT_STARTED',
    targetCollection: adapter.targetCollection,
    targetBlockedReason: adapter.importBlockedReason,
    summary: {
      totalRows: doc.summary?.totalRows ?? 0,
      validRows: doc.summary?.validRows ?? 0,
      rejectedRows: doc.summary?.rejectedRows ?? 0,
      duplicateRows: doc.summary?.duplicateRows ?? 0,
      ignoredRows: doc.summary?.ignoredRows ?? 0,
      failedRows: doc.summary?.failedRows ?? 0,
    },
    previewedAt: doc.importPreviewedAt ? doc.importPreviewedAt.toISOString() : null,
    previewSummary: doc.importPreviewSummary ?? null,
    approval: doc.importApproval
      ? {
          decision: doc.importApproval.decision,
          decidedByLoginId: doc.importApproval.decidedByLoginId,
          decidedByRole: doc.importApproval.decidedByRole,
          decidedAt:
            doc.importApproval.decidedAt instanceof Date
              ? doc.importApproval.decidedAt.toISOString()
              : String(doc.importApproval.decidedAt),
          confirmUploadRef: doc.importApproval.confirmUploadRef,
          reason: doc.importApproval.reason ?? null,
          approvedEligibleCount: doc.importApproval.approvedEligibleCount,
        }
      : null,
    importStartedAt: doc.importStartedAt ? doc.importStartedAt.toISOString() : null,
    importCompletedAt: doc.importCompletedAt ? doc.importCompletedAt.toISOString() : null,
    importSummary: doc.importSummary ?? null,
  };
}

export function createImportService(deps: ImportServiceDeps) {
  const { getDatabaseConnection, authAuditRepository, logger } = deps;

  async function recordAudit(
    meta: UploadRequestMeta,
    action: string,
    doc: DataUploadRecord,
    updatedValue: unknown,
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED' = 'SUCCESS',
    severity: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW',
  ): Promise<void> {
    await authAuditRepository.append({
      actorUserId: meta.actor.userId,
      actorLoginId: meta.actor.loginId,
      actorRole: meta.actor.roleCode,
      action,
      module: 'uploads',
      recordRef: doc.uploadRef,
      recordId: doc._id.toString(),
      districtId: doc.districtId ? doc.districtId.toString() : null,
      societyId: doc.societyId ? doc.societyId.toString() : null,
      pacsId: doc.pacsId ? doc.pacsId.toString() : null,
      previousValue: null,
      updatedValue,
      outcome,
      severity,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  async function loadBatchAndAttachment(uploadId: string, scope: ResolvedUserScope) {
    const models = requireUploadsModels(getDatabaseConnection);
    const doc = await models.DataUpload.findOne({ _id: uploadId, isDeleted: false })
      .lean<DataUploadRecord | null>()
      .exec();
    if (!doc) throw new NotFoundError('Upload batch not found');
    assertUploadAccess(doc, scope);
    const att = await models.Attachment.findById(doc.attachmentId)
      .lean<AttachmentRecord | null>()
      .exec();
    return { models, doc, att };
  }

  return {
    async getImportStatus(uploadId: string, scope: ResolvedUserScope): Promise<ImportStatusDto> {
      const { doc, att } = await loadBatchAndAttachment(uploadId, scope);
      return toImportStatusDto(doc, att);
    },

    async previewImport(uploadId: string, meta: UploadRequestMeta): Promise<ImportStatusDto> {
      try {
        const { models, doc, att } = await loadBatchAndAttachment(uploadId, meta.scope);
        const adapter = IMPORT_ADAPTERS[doc.entityType];
        const currentImportStatus: ImportStatus = doc.importStatus ?? 'NOT_STARTED';
        if (currentImportStatus === 'IMPORTED' || currentImportStatus === 'IMPORTING') {
          throw new ConflictError(
            `Cannot re-preview batch in "${currentImportStatus}" state`,
            ErrorCode.CONFLICT_STALE_VERSION,
          );
        }

        const rows = await models.UploadRow.find({ uploadId: doc._id })
          .sort({ rowNumber: 1 })
          .lean<UploadRowRecord[]>()
          .exec();
        const refs = await loadImportReferenceSnapshot(models);
        const seenKeys = new Set<string>();
        const batchScope = {
          districtId: doc.districtId ?? null,
          societyId: doc.societyId ?? null,
          pacsId: doc.pacsId ?? null,
        };
        const actorObjId = new Types.ObjectId(meta.actor.userId);

        let eligibleCount = 0;
        let existingCount = 0;
        let conflictCount = 0;
        let preflightRejectedCount = 0;
        let ignoredExcludedCount = 0;
        let rejectedExcludedCount = 0;

        for (const row of rows) {
          let outcome: UploadRowRecord['importOutcome'] = 'EXCLUDED';
          let reason: string | null = null;
          let targetId: Types.ObjectId | null = null;

          if (row.validationStatus === 'IGNORED') {
            ignoredExcludedCount += 1;
            outcome = 'EXCLUDED';
            reason = row.ignoreReason ?? 'Ignored non-business row';
          } else if (row.validationStatus !== 'VALID') {
            rejectedExcludedCount += 1;
            outcome = 'EXCLUDED';
            reason = `Excluded (${row.validationStatus})`;
          } else {
            const evalRes = adapter.preflightRow(row, refs, seenKeys, meta.scope, batchScope, actorObjId);
            outcome = evalRes.outcome;
            reason = evalRes.reason;
            targetId = evalRes.targetId;
            if (outcome === 'ELIGIBLE') eligibleCount += 1;
            else if (outcome === 'EXISTS') existingCount += 1;
            else if (outcome === 'CONFLICT') conflictCount += 1;
            else preflightRejectedCount += 1;
          }

          await models.UploadRow.updateOne(
            { _id: row._id },
            { $set: { importOutcome: outcome, importTargetId: targetId, importReason: reason } },
          ).exec();
        }

        const blockedReasons: string[] = [];
        const scanStatus = att?.scanStatus ?? 'PENDING';
        if (scanStatus !== 'CLEAN') {
          blockedReasons.push(
            `Antivirus scan status is ${scanStatus} (must be CLEAN before production import).`,
          );
        }
        if (adapter.importBlockedReason) {
          blockedReasons.push(adapter.importBlockedReason);
        }
        if (eligibleCount === 0) {
          blockedReasons.push('Zero eligible rows remain after preflight validation.');
        }

        const previewSummary: ImportPreviewSummary = {
          eligibleCount,
          existingCount,
          conflictCount,
          preflightRejectedCount,
          ignoredExcludedCount,
          rejectedExcludedCount,
          blockedReasons,
        };
        const now = new Date();

        await models.DataUpload.updateOne(
          { _id: doc._id },
          {
            $set: {
              importStatus: 'PREVIEWED',
              importTargetCollection: adapter.targetCollection,
              importPreviewedAt: now,
              importPreviewedBy: actorObjId,
              importPreviewSummary: previewSummary,
            },
          },
        ).exec();

        await recordAudit(meta, 'IMPORT_PREVIEWED', doc, {
          targetCollection: adapter.targetCollection,
          scanStatus,
          previewSummary,
        });

        const updated: DataUploadRecord = {
          ...doc,
          importStatus: 'PREVIEWED',
          importTargetCollection: adapter.targetCollection,
          importPreviewedAt: now,
          importPreviewedBy: actorObjId,
          importPreviewSummary: previewSummary,
        };
        return toImportStatusDto(updated, att);
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error({ operation: 'previewImport', err: sanitizeErrorForLog(err) }, 'Import preview failed');
        throw new ServiceUnavailableError('Import preview service is unavailable', ErrorCode.SERVICE_UNAVAILABLE);
      }
    },

    async approveOrRejectImport(
      uploadId: string,
      input: { decision: 'APPROVED' | 'REJECTED'; confirmUploadRef: string; reason?: string },
      meta: UploadRequestMeta,
    ): Promise<ImportStatusDto> {
      assertCentralAdminApprover(meta);
      const { models, doc, att } = await loadBatchAndAttachment(uploadId, meta.scope);
      const currentStatus: ImportStatus = doc.importStatus ?? 'NOT_STARTED';

      if (currentStatus === 'IMPORTED' || currentStatus === 'IMPORTING') {
        throw new ConflictError(
          `Cannot modify approval while batch import status is "${currentStatus}"`,
          ErrorCode.CONFLICT_STALE_VERSION,
        );
      }

      if (input.confirmUploadRef.trim() !== doc.uploadRef) {
        throw new ValidationError(`Confirmation reference must exactly match "${doc.uploadRef}"`);
      }

      const now = new Date();
      const adapter = IMPORT_ADAPTERS[doc.entityType];
      const preview = doc.importPreviewSummary ?? null;
      const scanStatus = att?.scanStatus ?? 'PENDING';

      if (input.decision === 'APPROVED') {
        if (currentStatus !== 'PREVIEWED' || !preview) {
          throw new ValidationError('Run an Import Preview dry run before approving this batch');
        }
        if (adapter.importBlockedReason || !adapter.targetCollection) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            422,
            adapter.importBlockedReason ?? 'No verified target collection is approved for this entity type',
          );
        }
        if (scanStatus !== 'CLEAN') {
          await recordAudit(
            meta,
            'IMPORT_APPROVAL_BLOCKED',
            doc,
            { scanStatus, reason: 'scan_not_clean' },
            'DENIED',
            'MEDIUM',
          );
          throw new AppError(
            ErrorCode.LOCKED_SCAN_PENDING,
            423,
            `Import approval blocked: antivirus scan status is ${scanStatus} (must be CLEAN)`,
          );
        }
        if (preview.eligibleCount <= 0) {
          throw new ValidationError('Cannot approve a batch with zero eligible rows');
        }
      }

      const approval: ImportApprovalMetadata = {
        decision: input.decision,
        decidedBy: new Types.ObjectId(meta.actor.userId),
        decidedByLoginId: meta.actor.loginId,
        decidedByRole: meta.actor.roleCode,
        decidedAt: now,
        confirmUploadRef: doc.uploadRef,
        reason: input.reason?.trim() || null,
        approvedEligibleCount: preview?.eligibleCount ?? 0,
      };
      const nextStatus: ImportStatus = input.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';

      await models.DataUpload.updateOne(
        { _id: doc._id },
        { $set: { importStatus: nextStatus, importApproval: approval } },
      ).exec();

      await recordAudit(
        meta,
        input.decision === 'APPROVED' ? 'IMPORT_APPROVED' : 'IMPORT_REJECTED',
        doc,
        {
          decision: input.decision,
          targetCollection: adapter.targetCollection,
          approvedEligibleCount: approval.approvedEligibleCount,
          reason: approval.reason,
        },
        'SUCCESS',
        input.decision === 'APPROVED' ? 'MEDIUM' : 'LOW',
      );

      const updated: DataUploadRecord = {
        ...doc,
        importStatus: nextStatus,
        importApproval: approval,
      };
      return toImportStatusDto(updated, att);
    },

    async executeImport(
      uploadId: string,
      input: { confirmUploadRef: string },
      meta: UploadRequestMeta,
    ): Promise<ImportStatusDto> {
      assertCentralAdminApprover(meta);
      const { models, doc, att } = await loadBatchAndAttachment(uploadId, meta.scope);
      const currentStatus: ImportStatus = doc.importStatus ?? 'NOT_STARTED';

      // Idempotency & duplicate-import protection
      if (currentStatus === 'IMPORTED' || currentStatus === 'IMPORTING') {
        throw new ConflictError(
          `Batch ${doc.uploadRef} has already been imported or is currently importing`,
          ErrorCode.CONFLICT_STALE_VERSION,
        );
      }
      if (currentStatus !== 'APPROVED' || doc.importApproval?.decision !== 'APPROVED') {
        throw new ValidationError('Batch must be explicitly previewed and APPROVED before production import');
      }
      if (input.confirmUploadRef.trim() !== doc.uploadRef) {
        throw new ValidationError(`Confirmation reference must exactly match "${doc.uploadRef}"`);
      }

      const adapter = IMPORT_ADAPTERS[doc.entityType];
      if (adapter.importBlockedReason || !adapter.targetCollection || !adapter.insertRow) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          422,
          adapter.importBlockedReason ?? 'No verified target collection is approved for this entity type',
        );
      }

      const scanStatus = att?.scanStatus ?? 'PENDING';
      if (scanStatus !== 'CLEAN') {
        await recordAudit(
          meta,
          'IMPORT_FAILED',
          doc,
          { reason: 'scan_not_clean', scanStatus },
          'DENIED',
          'HIGH',
        );
        throw new AppError(
          ErrorCode.LOCKED_SCAN_PENDING,
          423,
          `Production import blocked: antivirus scan status is ${scanStatus} (must be CLEAN)`,
        );
      }

      const startedAt = new Date();
      const idempotencyKey = `imp-${doc.uploadRef}-${randomBytes(4).toString('hex')}`;
      await models.DataUpload.updateOne(
        { _id: doc._id, importStatus: 'APPROVED' },
        {
          $set: {
            importStatus: 'IMPORTING',
            importStartedAt: startedAt,
            importIdempotencyKey: idempotencyKey,
          },
        },
      ).exec();

      await recordAudit(meta, 'IMPORT_STARTED', doc, {
        targetCollection: adapter.targetCollection,
        idempotencyKey,
      });

      const conn = getDatabaseConnection();
      let session: ClientSession | null = null;
      const summary: ImportExecutionSummary = {
        attemptedCount: 0,
        importedCount: 0,
        skippedExistingCount: 0,
        conflictCount: 0,
        failedCount: 0,
      };
      const rowUpdates: Array<{
        rowId: Types.ObjectId;
        importOutcome: UploadRowRecord['importOutcome'];
        importTargetId: Types.ObjectId | null;
        importReason: string | null;
        importedAt: Date | null;
      }> = [];

      try {
        const connWithSession = conn as { startSession?: () => Promise<ClientSession> } | null;
        if (connWithSession && typeof connWithSession.startSession === 'function') {
          const startedSession = await connWithSession.startSession();
          startedSession.startTransaction();
          session = startedSession;
        }

        const rows = await models.UploadRow.find({
          uploadId: doc._id,
          validationStatus: 'VALID',
        })
          .sort({ rowNumber: 1 })
          .lean<UploadRowRecord[]>()
          .exec();

        const refs = await loadImportReferenceSnapshot(models, session);
        const seenKeys = new Set<string>();
        const batchScope = {
          districtId: doc.districtId ?? null,
          societyId: doc.societyId ?? null,
          pacsId: doc.pacsId ?? null,
        };
        const actorObjId = new Types.ObjectId(meta.actor.userId);

        for (const row of rows) {
          summary.attemptedCount += 1;
          const evalRes = adapter.preflightRow(row, refs, seenKeys, meta.scope, batchScope, actorObjId);
          if (evalRes.outcome === 'EXISTS') {
            summary.skippedExistingCount += 1;
            rowUpdates.push({
              rowId: row._id,
              importOutcome: 'EXISTS',
              importTargetId: evalRes.targetId,
              importReason: evalRes.reason,
              importedAt: null,
            });
            continue;
          }
          if (evalRes.outcome === 'CONFLICT') {
            summary.conflictCount += 1;
            rowUpdates.push({
              rowId: row._id,
              importOutcome: 'CONFLICT',
              importTargetId: null,
              importReason: evalRes.reason,
              importedAt: null,
            });
            continue;
          }
          if (evalRes.outcome !== 'ELIGIBLE' || !evalRes.payload) {
            summary.failedCount += 1;
            rowUpdates.push({
              rowId: row._id,
              importOutcome: 'FAILED',
              importTargetId: null,
              importReason: evalRes.reason ?? 'Failed final pre-insert validation',
              importedAt: null,
            });
            continue;
          }

          const insertedId = await adapter.insertRow(models, evalRes.payload, session);
          summary.importedCount += 1;
          rowUpdates.push({
            rowId: row._id,
            importOutcome: 'IMPORTED',
            importTargetId: insertedId,
            importReason: null,
            importedAt: new Date(),
          });
        }

        if (session) {
          await session.commitTransaction();
        }
      } catch (txErr) {
        if (session) {
          await session.abortTransaction().catch(() => undefined);
        }
        const failedAt = new Date();
        const failSummary: ImportExecutionSummary = {
          attemptedCount: summary.attemptedCount,
          importedCount: 0,
          skippedExistingCount: summary.skippedExistingCount,
          conflictCount: summary.conflictCount,
          failedCount: Math.max(1, summary.attemptedCount),
        };
        await models.DataUpload.updateOne(
          { _id: doc._id },
          {
            $set: {
              importStatus: 'FAILED',
              importCompletedAt: failedAt,
              importSummary: failSummary,
            },
          },
        ).exec();
        await recordAudit(
          meta,
          'IMPORT_FAILED',
          doc,
          { targetCollection: adapter.targetCollection, summary: failSummary, rolledBack: Boolean(session) },
          'FAILED',
          'HIGH',
        );
        logger.error({ operation: 'executeImport', err: sanitizeErrorForLog(txErr) }, 'Production import failed and rolled back');
        throw new ServiceUnavailableError('Import transaction failed and was rolled back', ErrorCode.SERVICE_UNAVAILABLE);
      } finally {
        if (session) {
          await session.endSession().catch(() => undefined);
        }
      }

      const completedAt = new Date();
      for (const u of rowUpdates) {
        await models.UploadRow.updateOne(
          { _id: u.rowId },
          {
            $set: {
              importOutcome: u.importOutcome,
              importTargetId: u.importTargetId,
              importReason: u.importReason,
              importedAt: u.importedAt,
            },
          },
        ).exec();
      }

      const finalStatus: ImportStatus =
        summary.importedCount === 0
          ? 'FAILED'
          : summary.failedCount > 0 || summary.conflictCount > 0 || summary.skippedExistingCount > 0
            ? 'PARTIAL'
            : 'IMPORTED';

      await models.DataUpload.updateOne(
        { _id: doc._id },
        {
          $set: {
            importStatus: finalStatus,
            importCompletedAt: completedAt,
            importSummary: summary,
          },
        },
      ).exec();

      const auditAction =
        finalStatus === 'IMPORTED'
          ? 'IMPORT_SUCCEEDED'
          : finalStatus === 'PARTIAL'
            ? 'IMPORT_PARTIAL'
            : 'IMPORT_FAILED';

      await recordAudit(
        meta,
        auditAction,
        doc,
        { targetCollection: adapter.targetCollection, idempotencyKey, summary },
        finalStatus === 'FAILED' ? 'FAILED' : 'SUCCESS',
        finalStatus === 'FAILED' ? 'HIGH' : 'MEDIUM',
      );

      const updated: DataUploadRecord = {
        ...doc,
        importStatus: finalStatus,
        importStartedAt: startedAt,
        importCompletedAt: completedAt,
        importSummary: summary,
        importIdempotencyKey: idempotencyKey,
      };
      return toImportStatusDto(updated, att);
    },
  };
}

export type ImportService = ReturnType<typeof createImportService>;
