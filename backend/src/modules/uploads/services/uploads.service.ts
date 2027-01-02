import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { Types } from 'mongoose';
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
import type { AuthenticatedPrincipal } from '../../../types/auth.js';
import type { ResolvedUserScope } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import type { AuthConnectionProvider } from '../../auth/models/index.js';
import type { AuthAuditRepository } from '../../auth/repositories/authAudit.repository.js';
import { DEPARTMENT_LEVELS } from '../../rbac/constants.js';
import {
  requireUploadsModels,
  type AttachmentRecord,
  type DataUploadRecord,
  type UploadEntityType,
  type UploadRowError,
  type UploadRowRecord,
  type UploadStatus,
} from '../models/upload.models.js';
import {
  parseCsvBuffer,
  sanitizeCsvCell,
  validateAndDecodeUpload,
  type ParsedCsvResult,
} from '../security/fileValidation.js';
import { parseXlsxBuffer } from '../security/xlsxParser.js';
import {
  classifyIgnoredRow,
  detectSchemaFromHeaders,
} from '../security/schemaDetector.js';
import {
  createLocalStorageProvider,
  type StorageProvider,
  type StoredFileResult,
} from '../storage/index.js';
import type {
  CreateUploadBody,
  ListUploadRowsQuery,
  ListUploadsQuery,
  ReuploadBody,
} from '../validators/uploads.schemas.js';

export interface UploadRequestMeta {
  actor: AuthenticatedPrincipal;
  scope: ResolvedUserScope;
  requestId: string;
  ipAddress: string;
  userAgent: string;
}

export interface UploadTemplateSpec {
  entityType: UploadEntityType;
  requiredHeaders: readonly string[];
  optionalHeaders: readonly string[];
}

export const UPLOAD_TEMPLATES: Readonly<Record<UploadEntityType, UploadTemplateSpec>> = {
  DISTRICTS: {
    entityType: 'DISTRICTS',
    requiredHeaders: ['code', 'name'],
    optionalHeaders: ['stateCode'],
  },
  SOCIETIES: {
    entityType: 'SOCIETIES',
    requiredHeaders: ['code', 'name', 'districtCode'],
    optionalHeaders: ['registrationNumber'],
  },
  PACS: {
    entityType: 'PACS',
    requiredHeaders: ['code', 'name', 'districtCode', 'societyCode'],
    optionalHeaders: ['registrationNumber'],
  },
  DEPARTMENTS: {
    entityType: 'DEPARTMENTS',
    requiredHeaders: ['code', 'name', 'level'],
    optionalHeaders: ['description', 'districtCode', 'societyCode', 'pacsCode'],
  },
  BANK_STATEMENT: {
    entityType: 'BANK_STATEMENT',
    requiredHeaders: ['Account Name', 'Opening', 'Debit', 'Credit', 'Closing'],
    optionalHeaders: ['Number', 'Difference (H-N)'],
  },
};

export interface UploadBatchDto {
  id: string;
  uploadRef: string;
  entityType: UploadEntityType;
  fileName: string;
  fileFormat: 'CSV' | 'XLSX' | 'XLS' | 'PDF';
  sizeBytes: number;
  sha256: string;
  storageProvider: 'local' | 'cloudinary';
  storageStatus: 'STORED' | 'FAILED' | 'DELETED';
  scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED';
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  uploadedBy: string;
  uploadedByLoginId: string;
  uploadedByRole: string;
  targetLabel: string | null;
  uploadedAt: string;
  status: UploadStatus;
  statusMessage: string | null;
  summary: DataUploadRecord['summary'];
  parentUploadId: string | null;
  version: number;
  importStatus: NonNullable<DataUploadRecord['importStatus']>;
  importTargetCollection: string | null;
}

export interface UploadRowDto {
  id: string;
  uploadId: string;
  rowNumber: number;
  keyIdentifier: string | null;
  rawData: Record<string, string>;
  validationStatus: UploadRowRecord['validationStatus'];
  errors: UploadRowError[];
  ignoreReason: string | null;
  duplicateOfId: string | null;
  importOutcome: NonNullable<UploadRowRecord['importOutcome']>;
  importReason: string | null;
  importTargetId: string | null;
}

export interface UploadsServiceDeps {
  getDatabaseConnection: AuthConnectionProvider;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  logger: AppLogger;
  storageDir?: string;
  storageProvider?: StorageProvider;
}

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function generateUploadRef(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = randomBytes(3).toString('hex').toUpperCase();
  return `UPL-${stamp}-${rand}`;
}

function buildScopeFilter(scope: ResolvedUserScope): Record<string, unknown> {
  if (scope.type === 'ALL') return {};
  if (scope.type === 'DISTRICT' && scope.districtId) {
    return { districtId: new Types.ObjectId(scope.districtId) };
  }
  if (scope.type === 'SOCIETY' && scope.societyId) {
    return { societyId: new Types.ObjectId(scope.societyId) };
  }
  if (scope.type === 'PACS' && scope.pacsId) {
    return { pacsId: new Types.ObjectId(scope.pacsId) };
  }
  if (scope.type === 'SELF' && scope.userId) {
    return { uploadedBy: new Types.ObjectId(scope.userId) };
  }
  return { uploadedBy: new Types.ObjectId(scope.userId) };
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

function toBatchDto(doc: DataUploadRecord, att: AttachmentRecord | null): UploadBatchDto {
  return {
    id: doc._id.toString(),
    uploadRef: doc.uploadRef,
    entityType: doc.entityType,
    fileName: doc.fileName,
    fileFormat: doc.fileFormat,
    sizeBytes: att?.sizeBytes ?? 0,
    sha256: att?.sha256 ?? '',
    storageProvider: att?.storageProvider ?? 'local',
    storageStatus: att?.storageStatus ?? 'STORED',
    scanStatus: att?.scanStatus ?? 'PENDING',
    districtId: doc.districtId ? doc.districtId.toString() : null,
    societyId: doc.societyId ? doc.societyId.toString() : null,
    pacsId: doc.pacsId ? doc.pacsId.toString() : null,
    uploadedBy: doc.uploadedBy.toString(),
    uploadedByLoginId: doc.uploadedByLoginId,
    uploadedByRole: doc.uploadedByRole ?? 'CENTRAL_ADMIN',
    targetLabel: doc.targetLabel ?? null,
    uploadedAt: doc.uploadedAt.toISOString(),
    status: doc.status,
    statusMessage: doc.statusMessage ?? null,
    summary: {
      totalRows: doc.summary?.totalRows ?? 0,
      validRows: doc.summary?.validRows ?? 0,
      rejectedRows: doc.summary?.rejectedRows ?? 0,
      duplicateRows: doc.summary?.duplicateRows ?? 0,
      ignoredRows: doc.summary?.ignoredRows ?? 0,
      failedRows: doc.summary?.failedRows ?? 0,
    },
    parentUploadId: doc.parentUploadId ? doc.parentUploadId.toString() : null,
    version: typeof doc.version === 'number' && doc.version >= 1 ? doc.version : 1,
    importStatus: doc.importStatus ?? 'NOT_STARTED',
    importTargetCollection: doc.importTargetCollection ?? null,
  };
}

function toRowDto(row: UploadRowRecord): UploadRowDto {
  return {
    id: row._id.toString(),
    uploadId: row.uploadId.toString(),
    rowNumber: row.rowNumber,
    keyIdentifier: row.keyIdentifier ?? null,
    rawData: row.rawData ?? {},
    validationStatus: row.validationStatus,
    errors: row.errors ?? [],
    ignoreReason: row.ignoreReason ?? null,
    duplicateOfId: row.duplicateOfId ? row.duplicateOfId.toString() : null,
    importOutcome: row.importOutcome ?? 'PENDING',
    importReason: row.importReason ?? null,
    importTargetId: row.importTargetId ? row.importTargetId.toString() : null,
  };
}

export function createUploadsService(deps: UploadsServiceDeps) {
  const {
    getDatabaseConnection,
    authAuditRepository,
    logger,
    storageDir = process.env['UPLOAD_STORAGE_DIR'] || path.resolve(process.cwd(), '.uploads'),
    storageProvider = createLocalStorageProvider(storageDir),
  } = deps;

  async function recordAudit(
    meta: UploadRequestMeta,
    action: string,
    recordRef: string,
    recordId: string,
    updatedValue: unknown,
    scopeIds?: { districtId?: string | null; societyId?: string | null; pacsId?: string | null },
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED' = 'SUCCESS',
  ): Promise<void> {
    await authAuditRepository.append({
      actorUserId: meta.actor.userId,
      actorLoginId: meta.actor.loginId,
      actorRole: meta.actor.roleCode,
      action,
      module: 'uploads',
      recordRef,
      recordId,
      districtId: scopeIds?.districtId ?? null,
      societyId: scopeIds?.societyId ?? null,
      pacsId: scopeIds?.pacsId ?? null,
      previousValue: null,
      updatedValue,
      outcome,
      severity: action === 'UPLOAD_DOWNLOAD_BLOCKED' ? 'MEDIUM' : 'LOW',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  async function validateTabularRowsAgainstMasters(
    entityType: UploadEntityType,
    parsed: ParsedCsvResult,
    formatLabel: 'CSV' | 'XLSX',
    scopeIds: { districtId: Types.ObjectId | null; societyId: Types.ObjectId | null; pacsId: Types.ObjectId | null },
    uploaderScope: ResolvedUserScope,
  ): Promise<{
    rows: Array<Omit<UploadRowRecord, '_id' | 'uploadId' | 'createdAt' | 'updatedAt'>>;
    summary: DataUploadRecord['summary'];
    status: UploadStatus;
    statusMessage: string;
  }> {
    const models = requireUploadsModels(getDatabaseConnection);
    const spec = UPLOAD_TEMPLATES[entityType];
    const headerSet = new Set(parsed.headers.map((h) => h.trim()));
    const missingHeaders = spec.requiredHeaders.filter((h) => !headerSet.has(h));
    if (missingHeaders.length > 0) {
      throw new ValidationError(
        `Missing required ${formatLabel} header column(s): ${missingHeaders.join(', ')}`,
      );
    }

    const [districts, societies, pacsList, departments] = await Promise.all([
      models.District.find({ isDeleted: false }).select('_id code status').lean().exec(),
      models.Society.find({ isDeleted: false }).select('_id code districtId status').lean().exec(),
      models.Pacs.find({ isDeleted: false }).select('_id code societyId districtId status').lean().exec(),
      models.Department.find({ isDeleted: false }).select('_id code status').lean().exec(),
    ]);

    const districtByCode = new Map(districts.map((d) => [d.code.toUpperCase(), d]));
    const societyByCode = new Map(societies.map((s) => [s.code.toUpperCase(), s]));
    const pacsByCode = new Map(pacsList.map((p) => [p.code.toUpperCase(), p]));
    const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d]));

    const seenCodes = new Set<string>();
    const evaluated: Array<Omit<UploadRowRecord, '_id' | 'uploadId' | 'createdAt' | 'updatedAt'>> = [];
    let validRows = 0;
    let rejectedRows = 0;
    let duplicateRows = 0;
    let ignoredRows = 0;
    const failedRows = 0;

    for (const row of parsed.rows) {
      // Explicit IGNORED classification for truly blank / TOTAL / disclaimer rows only
      const ignoreReason = classifyIgnoredRow(entityType, row.data);
      if (ignoreReason !== null) {
        ignoredRows += 1;
        evaluated.push({
          rowNumber: row.rowNumber,
          keyIdentifier: (row.data['Number'] ?? '').trim().slice(0, 60) || null,
          rawData: row.data,
          validationStatus: 'IGNORED',
          errors: [],
          ignoreReason,
          duplicateOfId: null,
          districtId: scopeIds.districtId,
          societyId: scopeIds.societyId,
          pacsId: scopeIds.pacsId,
        });
        continue;
      }

      const errors: UploadRowError[] = [];
      let isDuplicate = false;
      let duplicateOfId: Types.ObjectId | null = null;

      for (const reqHeader of spec.requiredHeaders) {
        if (!row.data[reqHeader] || row.data[reqHeader]!.trim() === '') {
          errors.push({
            field: reqHeader,
            rejectedValue: row.data[reqHeader] ?? '',
            message: `Required field "${reqHeader}" is empty`,
          });
        }
      }

      const code =
        entityType === 'BANK_STATEMENT'
          ? (row.data['Account Name'] ?? '').trim().toUpperCase()
          : (row.data['code'] ?? '').trim().toUpperCase();
      if (entityType !== 'BANK_STATEMENT' && code && (code.length < 2 || code.length > 32)) {
        errors.push({
          field: 'code',
          rejectedValue: code,
          message: 'Code must be between 2 and 32 characters',
        });
      }

      if (code) {
        if (seenCodes.has(code)) {
          isDuplicate = true;
          errors.push({
            field: entityType === 'BANK_STATEMENT' ? 'Account Name' : 'code',
            rejectedValue: code,
            message: `Duplicate ${entityType === 'BANK_STATEMENT' ? 'account' : 'code'} "${code}" found within this file`,
          });
        } else {
          seenCodes.add(code);
          if (entityType !== 'BANK_STATEMENT') {
            const existing =
              entityType === 'DISTRICTS'
                ? districtByCode.get(code)
                : entityType === 'SOCIETIES'
                  ? societyByCode.get(code)
                  : entityType === 'PACS'
                    ? pacsByCode.get(code)
                    : deptByCode.get(code);
            if (existing) {
              isDuplicate = true;
              duplicateOfId = existing._id as Types.ObjectId;
              errors.push({
                field: 'code',
                rejectedValue: code,
                message: `Code "${code}" already exists in Atlas`,
              });
            }
          }
        }
      }

      if (entityType === 'BANK_STATEMENT') {
        for (const numField of ['Opening', 'Debit', 'Credit', 'Closing']) {
          const rawNum = (row.data[numField] ?? '').replace(/,/g, '').trim();
          if (rawNum !== '' && !Number.isFinite(Number(rawNum))) {
            errors.push({
              field: numField,
              rejectedValue: row.data[numField] ?? '',
              message: `Field "${numField}" must be a valid number`,
            });
          }
        }
      }

      if (entityType === 'SOCIETIES') {
        const distCode = (row.data['districtCode'] ?? '').trim().toUpperCase();
        if (distCode) {
          const dist = districtByCode.get(distCode);
          if (!dist || dist.status !== 'ACTIVE') {
            errors.push({
              field: 'districtCode',
              rejectedValue: distCode,
              message: `District "${distCode}" does not exist or is not ACTIVE`,
            });
          } else if (
            uploaderScope.type === 'DISTRICT' &&
            uploaderScope.districtId &&
            dist._id.toString() !== uploaderScope.districtId
          ) {
            errors.push({
              field: 'districtCode',
              rejectedValue: distCode,
              message: `Row jurisdiction "${distCode}" is outside your authorized District scope`,
            });
          }
        }
      } else if (entityType === 'PACS') {
        const distCode = (row.data['districtCode'] ?? '').trim().toUpperCase();
        const socCode = (row.data['societyCode'] ?? '').trim().toUpperCase();
        const dist = distCode ? districtByCode.get(distCode) : undefined;
        const soc = socCode ? societyByCode.get(socCode) : undefined;
        if (distCode && (!dist || dist.status !== 'ACTIVE')) {
          errors.push({
            field: 'districtCode',
            rejectedValue: distCode,
            message: `District "${distCode}" does not exist or is not ACTIVE`,
          });
        } else if (
          dist &&
          uploaderScope.type === 'DISTRICT' &&
          uploaderScope.districtId &&
          dist._id.toString() !== uploaderScope.districtId
        ) {
          errors.push({
            field: 'districtCode',
            rejectedValue: distCode,
            message: `Row jurisdiction "${distCode}" is outside your authorized District scope`,
          });
        }
        if (socCode && (!soc || soc.status !== 'ACTIVE')) {
          errors.push({
            field: 'societyCode',
            rejectedValue: socCode,
            message: `Society "${socCode}" does not exist or is not ACTIVE`,
          });
        } else if (dist && soc && soc.districtId.toString() !== dist._id.toString()) {
          errors.push({
            field: 'societyCode',
            rejectedValue: socCode,
            message: `Society "${socCode}" does not belong to District "${distCode}"`,
          });
        } else if (
          soc &&
          uploaderScope.type === 'SOCIETY' &&
          uploaderScope.societyId &&
          soc._id.toString() !== uploaderScope.societyId
        ) {
          errors.push({
            field: 'societyCode',
            rejectedValue: socCode,
            message: `Row society "${socCode}" is outside your authorized Society scope`,
          });
        }
      } else if (entityType === 'DEPARTMENTS') {
        const level = (row.data['level'] ?? '').trim().toUpperCase();
        if (level && !(DEPARTMENT_LEVELS as readonly string[]).includes(level)) {
          errors.push({
            field: 'level',
            rejectedValue: level,
            message: `Invalid department level "${level}". Allowed: ${DEPARTMENT_LEVELS.join(', ')}`,
          });
        }
      }

      let validationStatus: UploadRowRecord['validationStatus'];
      if (isDuplicate) {
        validationStatus = 'DUPLICATE';
        duplicateRows += 1;
      } else if (errors.length > 0) {
        validationStatus = 'REJECTED';
        rejectedRows += 1;
      } else {
        validationStatus = 'VALID';
        validRows += 1;
      }

      evaluated.push({
        rowNumber: row.rowNumber,
        keyIdentifier: code || null,
        rawData: row.data,
        validationStatus,
        errors,
        ignoreReason: null,
        duplicateOfId,
        districtId: scopeIds.districtId,
        societyId: scopeIds.societyId,
        pacsId: scopeIds.pacsId,
      });
    }

    const totalRows = evaluated.length;
    const businessRows = validRows + rejectedRows + duplicateRows;
    let status: UploadStatus = 'COMPLETED';
    if (businessRows === 0) {
      status = 'FAILED';
    } else if (validRows === 0 && (rejectedRows > 0 || duplicateRows > 0)) {
      status = 'FAILED';
    } else if (rejectedRows > 0 || duplicateRows > 0) {
      status = 'PARTIAL';
    }

    const statusMessage =
      businessRows === 0
        ? `${formatLabel} parsed ${totalRows} row(s), but no business records were found.`
        : `Validated ${totalRows} row(s): ${validRows} valid, ${rejectedRows} rejected, ${duplicateRows} duplicate, ${ignoredRows} ignored. Dry-run staging only — no production records modified.`;

    return {
      rows: evaluated,
      summary: { totalRows, validRows, rejectedRows, duplicateRows, ignoredRows, failedRows },
      status,
      statusMessage,
    };
  }

  async function resolveParsedAndEntityType(
    fileFormat: 'CSV' | 'XLSX',
    buffer: Buffer,
    requestedEntityType: UploadEntityType | undefined,
  ): Promise<{ entityType: UploadEntityType; parsed: ParsedCsvResult }> {
    let parsed: ParsedCsvResult;
    if (fileFormat === 'CSV') {
      parsed = parseCsvBuffer(buffer);
    } else {
      // Try banner-skipping / sparse header mode first when BANK_STATEMENT or auto-detecting
      try {
        parsed = await parseXlsxBuffer(buffer, {
          skipTitleBanner: true,
          allowSparseHeaders: true,
        });
      } catch {
        parsed = await parseXlsxBuffer(buffer);
      }
    }

    if (requestedEntityType) {
      return { entityType: requestedEntityType, parsed };
    }

    const detection = detectSchemaFromHeaders(parsed.headers);
    if (detection.status === 'MATCHED' && detection.detectedType) {
      return { entityType: detection.detectedType, parsed };
    }
    if (detection.status === 'AMBIGUOUS') {
      throw new ValidationError(
        detection.reason,
        detection.candidates.map((c) => ({
          field: 'entityType',
          message: `Candidate schema: ${c}`,
          code: c,
        })),
      );
    }
    throw new ValidationError(detection.reason);
  }

  async function resolveAdminTargetScope(input: {
    districtId?: string | null;
    societyId?: string | null;
    pacsId?: string | null;
  }): Promise<{
    districtId: Types.ObjectId | null;
    societyId: Types.ObjectId | null;
    pacsId: Types.ObjectId | null;
    targetLabel: string;
  }> {
    if (!input.districtId && !input.societyId && !input.pacsId) {
      return {
        districtId: null,
        societyId: null,
        pacsId: null,
        targetLabel: 'All Jurisdictions',
      };
    }

    const models = requireUploadsModels(getDatabaseConnection);

    let districtDoc: { _id: Types.ObjectId; code: string; name: string; status: string } | null = null;
    let societyDoc: {
      _id: Types.ObjectId;
      code: string;
      name: string;
      districtId: Types.ObjectId;
      status: string;
    } | null = null;
    let pacsDoc: {
      _id: Types.ObjectId;
      code: string;
      name: string;
      districtId: Types.ObjectId;
      societyId: Types.ObjectId;
      status: string;
    } | null = null;

    if (input.districtId) {
      districtDoc = await models.District.findOne({ _id: input.districtId, isDeleted: false })
        .select('_id code name status')
        .lean<{ _id: Types.ObjectId; code: string; name: string; status: string } | null>()
        .exec();
      if (!districtDoc || districtDoc.status !== 'ACTIVE') {
        throw new ValidationError('Selected target District does not exist or is not ACTIVE');
      }
    }

    if (input.societyId) {
      societyDoc = await models.Society.findOne({ _id: input.societyId, isDeleted: false })
        .select('_id code name districtId status')
        .lean<{
          _id: Types.ObjectId;
          code: string;
          name: string;
          districtId: Types.ObjectId;
          status: string;
        } | null>()
        .exec();
      if (!societyDoc || societyDoc.status !== 'ACTIVE') {
        throw new ValidationError('Selected target Society does not exist or is not ACTIVE');
      }
      if (districtDoc && societyDoc.districtId.toString() !== districtDoc._id.toString()) {
        throw new ValidationError(
          `Selected Society "${societyDoc.code}" does not belong to District "${districtDoc.code}"`,
        );
      }
      if (!districtDoc) {
        districtDoc = await models.District.findOne({ _id: societyDoc.districtId, isDeleted: false })
          .select('_id code name status')
          .lean<{ _id: Types.ObjectId; code: string; name: string; status: string } | null>()
          .exec();
        if (!districtDoc || districtDoc.status !== 'ACTIVE') {
          throw new ValidationError('Parent District of selected Society is not ACTIVE');
        }
      }
    }

    if (input.pacsId) {
      pacsDoc = await models.Pacs.findOne({ _id: input.pacsId, isDeleted: false })
        .select('_id code name districtId societyId status')
        .lean<{
          _id: Types.ObjectId;
          code: string;
          name: string;
          districtId: Types.ObjectId;
          societyId: Types.ObjectId;
          status: string;
        } | null>()
        .exec();
      if (!pacsDoc || pacsDoc.status !== 'ACTIVE') {
        throw new ValidationError('Selected target PACS does not exist or is not ACTIVE');
      }
      if (societyDoc && pacsDoc.societyId.toString() !== societyDoc._id.toString()) {
        throw new ValidationError(
          `Selected PACS "${pacsDoc.code}" does not belong to Society "${societyDoc.code}"`,
        );
      }
      if (districtDoc && pacsDoc.districtId.toString() !== districtDoc._id.toString()) {
        throw new ValidationError(
          `Selected PACS "${pacsDoc.code}" does not belong to District "${districtDoc.code}"`,
        );
      }
      if (!societyDoc) {
        societyDoc = await models.Society.findOne({ _id: pacsDoc.societyId, isDeleted: false })
          .select('_id code name districtId status')
          .lean<{
            _id: Types.ObjectId;
            code: string;
            name: string;
            districtId: Types.ObjectId;
            status: string;
          } | null>()
          .exec();
        if (!societyDoc || societyDoc.status !== 'ACTIVE') {
          throw new ValidationError('Parent Society of selected PACS is not ACTIVE');
        }
      }
      if (!districtDoc) {
        districtDoc = await models.District.findOne({ _id: pacsDoc.districtId, isDeleted: false })
          .select('_id code name status')
          .lean<{ _id: Types.ObjectId; code: string; name: string; status: string } | null>()
          .exec();
        if (!districtDoc || districtDoc.status !== 'ACTIVE') {
          throw new ValidationError('Parent District of selected PACS is not ACTIVE');
        }
      }
    }

    const parts: string[] = [];
    if (districtDoc) parts.push(`${districtDoc.code}`);
    if (societyDoc) parts.push(`${societyDoc.code}`);
    if (pacsDoc) parts.push(`${pacsDoc.code}`);
    const primary = pacsDoc ?? societyDoc ?? districtDoc;
    const targetLabel = primary ? `${parts.join(' → ')} (${primary.name})` : 'All Jurisdictions';

    return {
      districtId: districtDoc ? new Types.ObjectId(districtDoc._id.toString()) : null,
      societyId: societyDoc ? new Types.ObjectId(societyDoc._id.toString()) : null,
      pacsId: pacsDoc ? new Types.ObjectId(pacsDoc._id.toString()) : null,
      targetLabel,
    };
  }

  async function processUploadInternal(
    requestedEntityType: UploadEntityType | undefined,
    input: { fileName: string; mimeType?: string; contentBase64: string },
    scopeIds: { districtId: Types.ObjectId | null; societyId: Types.ObjectId | null; pacsId: Types.ObjectId | null },
    parentUploadId: Types.ObjectId | null,
    meta: UploadRequestMeta,
    explicitTargetLabel?: string,
  ): Promise<UploadBatchDto> {
    const models = requireUploadsModels(getDatabaseConnection);
    const fileInfo = validateAndDecodeUpload(input);

    // Reject PDF from automatic structured data parsing (no verified PDF table parser exists)
    if (fileInfo.fileFormat === 'PDF' && !requestedEntityType) {
      throw new ValidationError(
        'PDF files cannot be parsed as structured spreadsheets. Upload a CSV or XLSX dataset file.',
      );
    }

    // Parse & auto-detect schema BEFORE storing to Cloudinary/local so unsupported files never create orphan assets
    let resolvedEntityType: UploadEntityType = requestedEntityType ?? 'DISTRICTS';
    let parsedTabular: ParsedCsvResult | null = null;
    if (fileInfo.fileFormat === 'CSV' || fileInfo.fileFormat === 'XLSX') {
      const detected = await resolveParsedAndEntityType(
        fileInfo.fileFormat,
        fileInfo.buffer,
        requestedEntityType,
      );
      resolvedEntityType = detected.entityType;
      parsedTabular = detected.parsed;
    }

    const now = new Date();
    const uploadRef = generateUploadRef();

    const stored: StoredFileResult = await storageProvider.store({
      storageKey: fileInfo.storageKey,
      extension: fileInfo.extension,
      mimeType: fileInfo.canonicalMimeType,
      buffer: fileInfo.buffer,
    });

    let attachment: AttachmentRecord;
    let uploadDoc: DataUploadRecord;
    let status: UploadStatus = 'QUEUED';
    let statusMessage: string | null =
      'File passed extension, magic-byte, and safety checks. Queued for Excel parser / malware scan (PENDING).';
    let summary: DataUploadRecord['summary'] = {
      totalRows: 0,
      validRows: 0,
      rejectedRows: 0,
      duplicateRows: 0,
      ignoredRows: 0,
      failedRows: 0,
    };
    let evaluatedRows: Array<Omit<UploadRowRecord, '_id' | 'uploadId' | 'createdAt' | 'updatedAt'>> = [];

    const targetLabel =
      explicitTargetLabel ??
      (meta.scope.type === 'ALL'
        ? scopeIds.pacsId
          ? `PACS:${scopeIds.pacsId.toString().slice(-6)}`
          : scopeIds.societyId
            ? `Society:${scopeIds.societyId.toString().slice(-6)}`
            : scopeIds.districtId
              ? `District:${scopeIds.districtId.toString().slice(-6)}`
              : 'All Jurisdictions'
        : `${meta.scope.type}`);

    try {
      if (parsedTabular && (fileInfo.fileFormat === 'CSV' || fileInfo.fileFormat === 'XLSX')) {
        const validation = await validateTabularRowsAgainstMasters(
          resolvedEntityType,
          parsedTabular,
          fileInfo.fileFormat,
          scopeIds,
          meta.scope,
        );
        status = validation.status;
        statusMessage = validation.statusMessage;
        summary = validation.summary;
        evaluatedRows = validation.rows;
      }

      attachment = await models.Attachment.create({
        storageProvider: stored.storageProvider,
        storageStatus: 'STORED',
        storageKey: stored.storageKey,
        cloudinaryAssetId: stored.cloudinaryAssetId,
        cloudinaryPublicId: stored.cloudinaryPublicId,
        resourceType: stored.resourceType,
        format: stored.format,
        originalName: fileInfo.safeDisplayName,
        extension: fileInfo.extension,
        mimeType: fileInfo.canonicalMimeType,
        sizeBytes: fileInfo.sizeBytes,
        sha256: fileInfo.sha256,
        module: 'uploads',
        recordId: null,
        districtId: scopeIds.districtId,
        societyId: scopeIds.societyId,
        pacsId: scopeIds.pacsId,
        uploadedBy: new Types.ObjectId(meta.actor.userId),
        uploadedAt: now,
        scanStatus: 'PENDING',
        isDeleted: false,
      });

      uploadDoc = await models.DataUpload.create({
        uploadRef,
        entityType: resolvedEntityType,
        fileName: fileInfo.safeDisplayName,
        fileFormat: fileInfo.fileFormat,
        attachmentId: attachment._id,
        districtId: scopeIds.districtId,
        societyId: scopeIds.societyId,
        pacsId: scopeIds.pacsId,
        uploadedBy: new Types.ObjectId(meta.actor.userId),
        uploadedByLoginId: meta.actor.loginId,
        uploadedByRole: meta.actor.roleCode,
        targetLabel,
        uploadedAt: now,
        status,
        statusMessage,
        summary,
        parentUploadId,
        version: 1,
        isDeleted: false,
      });
    } catch (dbErr) {
      // Prevent orphaned stored files (especially remote Cloudinary assets) when validation or DB persistence fails
      await storageProvider
        .delete({
          storageKey: stored.storageKey,
          cloudinaryPublicId: stored.cloudinaryPublicId,
          resourceType: stored.resourceType,
        })
        .catch(() => undefined);
      throw dbErr;
    }

    await models.Attachment.updateOne({ _id: attachment._id }, { $set: { recordId: uploadDoc._id } }).exec();

    if (evaluatedRows.length > 0) {
      await models.UploadRow.insertMany(
        evaluatedRows.map((r) => ({ ...r, uploadId: uploadDoc._id })),
      );
    }

    const scopeStr = {
      districtId: scopeIds.districtId ? scopeIds.districtId.toString() : null,
      societyId: scopeIds.societyId ? scopeIds.societyId.toString() : null,
      pacsId: scopeIds.pacsId ? scopeIds.pacsId.toString() : null,
    };

    await recordAudit(
      meta,
      parentUploadId ? 'UPLOAD_REUPLOADED' : 'UPLOAD_CREATED',
      uploadRef,
      uploadDoc._id.toString(),
      {
        entityType: resolvedEntityType,
        uploadedByRole: meta.actor.roleCode,
        fileFormat: fileInfo.fileFormat,
        sizeBytes: fileInfo.sizeBytes,
        sha256: fileInfo.sha256,
        status,
        summary,
        parentUploadId: parentUploadId ? parentUploadId.toString() : null,
      },
      scopeStr,
    );

    if (fileInfo.fileFormat === 'CSV' || fileInfo.fileFormat === 'XLSX') {
      await recordAudit(
        meta,
        'UPLOAD_VALIDATED',
        uploadRef,
        uploadDoc._id.toString(),
        { status, summary },
        scopeStr,
      );
    }

    return toBatchDto(uploadDoc, attachment);
  }

  return {
    getTemplateCsv(entityType: UploadEntityType): { fileName: string; content: string } {
      const spec = UPLOAD_TEMPLATES[entityType];
      const headers = [...spec.requiredHeaders, ...spec.optionalHeaders];
      const content = `${headers.map(sanitizeCsvCell).join(',')}\n`;
      return {
        fileName: `${entityType.toLowerCase()}_template.csv`,
        content,
      };
    },

    async createUpload(body: CreateUploadBody, meta: UploadRequestMeta): Promise<UploadBatchDto> {
      try {
        // Strict server-side scope locking: only CENTRAL_ADMIN may specify a target scope;
        // all other roles are strictly locked to their authenticated account jurisdiction.
        const isAdmin = meta.actor.roleCode === 'CENTRAL_ADMIN';
        let effDistrictId: Types.ObjectId | null = null;
        let effSocietyId: Types.ObjectId | null = null;
        let effPacsId: Types.ObjectId | null = null;
        let explicitTargetLabel: string | undefined;

        if (isAdmin) {
          const resolved = await resolveAdminTargetScope({
            districtId: body.districtId,
            societyId: body.societyId,
            pacsId: body.pacsId,
          });
          effDistrictId = resolved.districtId;
          effSocietyId = resolved.societyId;
          effPacsId = resolved.pacsId;
          explicitTargetLabel = resolved.targetLabel;
        } else {
          effDistrictId = meta.scope.districtId ? new Types.ObjectId(meta.scope.districtId) : null;
          effSocietyId = meta.scope.societyId ? new Types.ObjectId(meta.scope.societyId) : null;
          effPacsId = meta.scope.pacsId ? new Types.ObjectId(meta.scope.pacsId) : null;
        }

        return await processUploadInternal(
          body.entityType,
          { fileName: body.fileName, mimeType: body.mimeType, contentBase64: body.contentBase64 },
          { districtId: effDistrictId, societyId: effSocietyId, pacsId: effPacsId },
          null,
          meta,
          explicitTargetLabel,
        );
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error({ operation: 'createUpload', err: sanitizeErrorForLog(err) }, 'Upload creation failed');
        throw new ServiceUnavailableError('Upload service is unavailable', ErrorCode.SERVICE_UNAVAILABLE);
      }
    },

    async reupload(parentId: string, body: ReuploadBody, meta: UploadRequestMeta): Promise<UploadBatchDto> {
      try {
        const models = requireUploadsModels(getDatabaseConnection);
        const parent = await models.DataUpload.findOne({ _id: parentId, isDeleted: false }).exec();
        if (!parent) throw new NotFoundError('Original upload batch not found');
        assertUploadAccess(parent, meta.scope);

        return await processUploadInternal(
          parent.entityType,
          { fileName: body.fileName, mimeType: body.mimeType, contentBase64: body.contentBase64 },
          {
            districtId: parent.districtId ?? null,
            societyId: parent.societyId ?? null,
            pacsId: parent.pacsId ?? null,
          },
          parent._id,
          meta,
        );
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error({ operation: 'reupload', err: sanitizeErrorForLog(err) }, 'Re-upload failed');
        throw new ServiceUnavailableError('Upload service is unavailable', ErrorCode.SERVICE_UNAVAILABLE);
      }
    },

    async listUploads(query: ListUploadsQuery, scope: ResolvedUserScope) {
      try {
        const models = requireUploadsModels(getDatabaseConnection);
        const filter: Record<string, unknown> = { isDeleted: false, ...buildScopeFilter(scope) };
        if (query.entityType) filter['entityType'] = query.entityType;
        if (query.status) filter['status'] = query.status;
        if (query.search) {
          const rx = escapeRegex(query.search);
          filter['$or'] = [
            { uploadRef: { $regex: rx, $options: 'i' } },
            { fileName: { $regex: rx, $options: 'i' } },
            { uploadedByLoginId: { $regex: rx, $options: 'i' } },
          ];
        }

        const skip = (query.page - 1) * query.limit;
        const [docs, total] = await Promise.all([
          models.DataUpload.find(filter)
            .sort({ uploadedAt: -1 })
            .skip(skip)
            .limit(query.limit)
            .lean<DataUploadRecord[]>()
            .exec(),
          models.DataUpload.countDocuments(filter).exec(),
        ]);

        const attIds = docs.map((d) => d.attachmentId);
        const atts =
          attIds.length > 0
            ? await models.Attachment.find({ _id: { $in: attIds } }).lean<AttachmentRecord[]>().exec()
            : [];
        const attMap = new Map(atts.map((a) => [a._id.toString(), a]));

        return {
          uploads: docs.map((d) => toBatchDto(d, attMap.get(d.attachmentId.toString()) ?? null)),
          meta: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / query.limit)),
          },
        };
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error({ operation: 'listUploads', err: sanitizeErrorForLog(err) }, 'Failed to list uploads');
        throw new ServiceUnavailableError('Upload service is unavailable', ErrorCode.SERVICE_UNAVAILABLE);
      }
    },

    async getUploadById(id: string, scope: ResolvedUserScope): Promise<UploadBatchDto> {
      const models = requireUploadsModels(getDatabaseConnection);
      const doc = await models.DataUpload.findOne({ _id: id, isDeleted: false }).lean<DataUploadRecord | null>().exec();
      if (!doc) throw new NotFoundError('Upload batch not found');
      assertUploadAccess(doc, scope);
      const att = await models.Attachment.findById(doc.attachmentId).lean<AttachmentRecord | null>().exec();
      return toBatchDto(doc, att);
    },

    async listUploadRows(id: string, query: ListUploadRowsQuery, scope: ResolvedUserScope) {
      const models = requireUploadsModels(getDatabaseConnection);
      const doc = await models.DataUpload.findOne({ _id: id, isDeleted: false }).lean<DataUploadRecord | null>().exec();
      if (!doc) throw new NotFoundError('Upload batch not found');
      assertUploadAccess(doc, scope);

      const filter: Record<string, unknown> = { uploadId: new Types.ObjectId(id) };
      if (query.validationStatus) filter['validationStatus'] = query.validationStatus;
      if (query.search) {
        const rx = escapeRegex(query.search);
        filter['$or'] = [
          { keyIdentifier: { $regex: rx, $options: 'i' } },
          { 'errors.message': { $regex: rx, $options: 'i' } },
        ];
      }

      const skip = (query.page - 1) * query.limit;
      const [rows, total] = await Promise.all([
        models.UploadRow.find(filter)
          .sort({ rowNumber: 1 })
          .skip(skip)
          .limit(query.limit)
          .lean<UploadRowRecord[]>()
          .exec(),
        models.UploadRow.countDocuments(filter).exec(),
      ]);

      return {
        rows: rows.map(toRowDto),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.limit)),
        },
      };
    },

    async exportRejectedRowsCsv(
      id: string,
      meta: UploadRequestMeta,
    ): Promise<{ fileName: string; content: string }> {
      const models = requireUploadsModels(getDatabaseConnection);
      const doc = await models.DataUpload.findOne({ _id: id, isDeleted: false }).lean<DataUploadRecord | null>().exec();
      if (!doc) throw new NotFoundError('Upload batch not found');
      assertUploadAccess(doc, meta.scope);

      const rows = await models.UploadRow.find({
        uploadId: new Types.ObjectId(id),
        validationStatus: { $in: ['REJECTED', 'DUPLICATE', 'FAILED'] },
      })
        .sort({ rowNumber: 1 })
        .limit(5000)
        .lean<UploadRowRecord[]>()
        .exec();

      const header = ['rowNumber', 'validationStatus', 'keyIdentifier', 'errors', 'rawData'];
      const lines = [header.map(sanitizeCsvCell).join(',')];
      for (const r of rows) {
        const errText = (r.errors ?? []).map((e) => `${e.field}: ${e.message}`).join('; ');
        lines.push(
          [
            r.rowNumber,
            r.validationStatus,
            r.keyIdentifier ?? '',
            errText,
            JSON.stringify(r.rawData ?? {}),
          ]
            .map(sanitizeCsvCell)
            .join(','),
        );
      }

      await recordAudit(
        meta,
        'UPLOAD_ROWS_EXPORTED',
        doc.uploadRef,
        doc._id.toString(),
        { exportedCount: rows.length },
      );

      return {
        fileName: `${doc.uploadRef}_rejected_rows.csv`,
        content: `${lines.join('\n')}\n`,
      };
    },

    async downloadUpload(id: string, meta: UploadRequestMeta): Promise<
      | { mode: 'buffer'; fileName: string; mimeType: string; buffer: Buffer }
      | { mode: 'signed_url'; fileName: string; downloadUrl: string; expiresInSeconds: number }
    > {
      const models = requireUploadsModels(getDatabaseConnection);
      const doc = await models.DataUpload.findOne({ _id: id, isDeleted: false }).lean<DataUploadRecord | null>().exec();
      if (!doc) throw new NotFoundError('Upload batch not found');
      assertUploadAccess(doc, meta.scope);

      const att = await models.Attachment.findById(doc.attachmentId).lean<AttachmentRecord | null>().exec();
      if (!att) throw new NotFoundError('Attachment metadata not found');

      // SEC-03 strict download gate: block downloads unless malware scan verdict is CLEAN
      if (att.scanStatus !== 'CLEAN') {
        await recordAudit(
          meta,
          'UPLOAD_DOWNLOAD_BLOCKED',
          doc.uploadRef,
          doc._id.toString(),
          { scanStatus: att.scanStatus },
          undefined,
          'DENIED',
        );
        throw new AppError(
          ErrorCode.LOCKED_SCAN_PENDING,
          423,
          `File download blocked: malware scan status is ${att.scanStatus} (must be CLEAN)`,
        );
      }

      if (att.storageProvider === 'cloudinary' && storageProvider.getSignedDownloadUrl) {
        const signed = await storageProvider.getSignedDownloadUrl({
          storageKey: att.storageKey,
          cloudinaryPublicId: att.cloudinaryPublicId,
          resourceType: att.resourceType,
        });
        return {
          mode: 'signed_url',
          fileName: att.originalName,
          downloadUrl: signed.url,
          expiresInSeconds: signed.expiresInSeconds,
        };
      }

      if (!storageProvider.readBuffer) {
        throw new ServiceUnavailableError(
          'Storage provider does not support direct file reads for this asset',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
      const buffer = await storageProvider.readBuffer({
        storageKey: att.storageKey,
        cloudinaryPublicId: att.cloudinaryPublicId,
        resourceType: att.resourceType,
      });
      return {
        mode: 'buffer',
        fileName: att.originalName,
        mimeType: att.mimeType,
        buffer,
      };
    },

    async deleteUpload(
      id: string,
      ifMatchHeader: string | string[] | undefined,
      confirmUploadRef: string | undefined,
      meta: UploadRequestMeta,
    ): Promise<{
      deleted: true;
      permanent: true;
      id: string;
      uploadRef: string;
      deletedRowsCount: number;
      storageRemoved: boolean;
      deletedAt: string;
    }> {
      if (meta.actor.roleCode !== 'CENTRAL_ADMIN') {
        throw new ForbiddenError(
          'Only a Central Administrator may permanently delete upload batches',
          ErrorCode.FORBIDDEN,
        );
      }

      const rawIfMatch = Array.isArray(ifMatchHeader) ? ifMatchHeader[0] : ifMatchHeader;
      let expectedVersion: number | undefined;
      if (typeof rawIfMatch === 'string' && rawIfMatch.trim().length > 0) {
        const match = /^(?:W\/)?"?(?:v)?([1-9]\d*)"?$/i.exec(rawIfMatch.trim());
        if (!match || !match[1]) {
          throw new ValidationError('Invalid If-Match header format');
        }
        expectedVersion = Number.parseInt(match[1], 10);
      }

      const models = requireUploadsModels(getDatabaseConnection);
      const current = await models.DataUpload.findOne({ _id: id })
        .lean<DataUploadRecord | null>()
        .exec();
      if (!current) {
        throw new NotFoundError('Upload batch not found or already permanently deleted');
      }
      assertUploadAccess(current, meta.scope);

      if (current.status === 'VALIDATING') {
        throw new ConflictError(
          'Cannot delete an upload batch while validation is actively processing',
          ErrorCode.CONFLICT_STALE_VERSION,
        );
      }

      const currentVersion =
        typeof current.version === 'number' && current.version >= 1 ? current.version : 1;
      if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
        throw new ConflictError(
          'Upload batch was modified by another administrator; refresh and retry',
          ErrorCode.CONFLICT_STALE_VERSION,
        );
      }

      const cleanConfirm = (confirmUploadRef ?? '').trim();
      if (!cleanConfirm || cleanConfirm !== current.uploadRef) {
        throw new ValidationError(
          `Confirmation reference must exactly match "${current.uploadRef}"`,
        );
      }

      const att = await models.Attachment.findById(current.attachmentId)
        .lean<AttachmentRecord | null>()
        .exec();

      // Step 1: Delete underlying stored asset FIRST so failed remote deletes never orphan files
      let storageRemoved = false;
      const now = new Date();
      if (att) {
        const providerToUse =
          att.storageProvider === 'local' && storageProvider.name !== 'local'
            ? createLocalStorageProvider(storageDir)
            : storageProvider;
        const deleteRef = {
          storageKey: att.storageKey,
          cloudinaryPublicId: att.cloudinaryPublicId,
          resourceType: att.resourceType,
        };
        try {
          if (providerToUse.deletePermanent) {
            const res = await providerToUse.deletePermanent(deleteRef);
            storageRemoved = res.removed;
          } else {
            await providerToUse.delete(deleteRef);
            storageRemoved = true;
          }
        } catch (storageErr) {
          await models.Attachment.updateOne(
            { _id: att._id },
            { $set: { storageStatus: 'FAILED' } },
          ).exec();
          await recordAudit(
            meta,
            'UPLOAD_PERMANENT_DELETE_FAILED',
            current.uploadRef,
            current._id.toString(),
            {
              stage: 'storage_delete',
              storageProvider: att.storageProvider,
              reason: 'remote_or_local_storage_delete_failed',
            },
            {
              districtId: current.districtId ? current.districtId.toString() : null,
              societyId: current.societyId ? current.societyId.toString() : null,
              pacsId: current.pacsId ? current.pacsId.toString() : null,
            },
            'FAILED',
          );
          if (storageErr instanceof AppError) throw storageErr;
          throw new ServiceUnavailableError(
            'Failed to delete underlying stored file; database metadata preserved for safe retry',
            ErrorCode.EXTERNAL_API_UNAVAILABLE,
          );
        }
      }

      // Step 2: Permanently remove rows, attachment metadata, and upload record
      const rowDeleteRes = await models.UploadRow.deleteMany({ uploadId: current._id }).exec();
      const deletedRowsCount =
        typeof (rowDeleteRes as { deletedCount?: number })?.deletedCount === 'number'
          ? (rowDeleteRes as { deletedCount: number }).deletedCount
          : 0;
      if (att) {
        await models.Attachment.deleteOne({ _id: att._id }).exec();
      }
      await models.DataUpload.deleteOne({ _id: current._id }).exec();

      // Step 3: Preserve immutable audit log permanently (no file contents or secrets)
      await recordAudit(
        meta,
        'UPLOAD_PERMANENTLY_DELETED',
        current.uploadRef,
        current._id.toString(),
        {
          uploadRef: current.uploadRef,
          fileName: current.fileName,
          entityType: current.entityType,
          storageProvider: att?.storageProvider ?? null,
          storageRemoved,
          deletedRowsCount,
          deletedAt: now.toISOString(),
        },
        {
          districtId: current.districtId ? current.districtId.toString() : null,
          societyId: current.societyId ? current.societyId.toString() : null,
          pacsId: current.pacsId ? current.pacsId.toString() : null,
        },
      );

      return {
        deleted: true,
        permanent: true,
        id: current._id.toString(),
        uploadRef: current.uploadRef,
        deletedRowsCount,
        storageRemoved,
        deletedAt: now.toISOString(),
      };
    },
  };
}

export type UploadsService = ReturnType<typeof createUploadsService>;
