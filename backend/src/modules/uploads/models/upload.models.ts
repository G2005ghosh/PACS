import { Schema, type Connection, type Model, type Types } from 'mongoose';
import { ErrorCode, ServiceUnavailableError } from '../../../shared/errors.js';
import type { AuthConnectionProvider } from '../../auth/models/index.js';
import { DistrictSchema, type DistrictRecord } from '../../masters/models/district.model.js';
import { SocietySchema, type SocietyRecord } from '../../masters/models/society.model.js';
import { PacsSchema, type PacsRecord } from '../../masters/models/pacs.model.js';
import { DepartmentSchema, type DepartmentRecord } from '../../rbac/models/department.model.js';

export const UPLOAD_ENTITY_TYPES = [
  'DISTRICTS',
  'SOCIETIES',
  'PACS',
  'DEPARTMENTS',
  'BANK_STATEMENT',
] as const;
export type UploadEntityType = (typeof UPLOAD_ENTITY_TYPES)[number];

export const UPLOAD_STATUSES = ['QUEUED', 'VALIDATING', 'COMPLETED', 'PARTIAL', 'FAILED'] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

export const ROW_VALIDATION_STATUSES = [
  'VALID',
  'REJECTED',
  'DUPLICATE',
  'FAILED',
  'CORRECTED',
  'IGNORED',
] as const;
export type RowValidationStatus = (typeof ROW_VALIDATION_STATUSES)[number];

export const SCAN_STATUSES = ['PENDING', 'CLEAN', 'INFECTED'] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];

export const STORAGE_PROVIDERS = ['local', 'cloudinary'] as const;
export type StorageProviderType = (typeof STORAGE_PROVIDERS)[number];

export const STORAGE_STATUSES = ['STORED', 'FAILED', 'DELETED'] as const;
export type StorageStatus = (typeof STORAGE_STATUSES)[number];

export const IMPORT_STATUSES = [
  'NOT_STARTED',
  'PREVIEWED',
  'APPROVED',
  'REJECTED',
  'IMPORTING',
  'IMPORTED',
  'PARTIAL',
  'FAILED',
] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

export const ROW_IMPORT_OUTCOMES = [
  'PENDING',
  'ELIGIBLE',
  'EXISTS',
  'CONFLICT',
  'PREFLIGHT_REJECTED',
  'EXCLUDED',
  'IMPORTED',
  'FAILED',
] as const;
export type RowImportOutcome = (typeof ROW_IMPORT_OUTCOMES)[number];

export interface ImportPreviewSummary {
  eligibleCount: number;
  existingCount: number;
  conflictCount: number;
  preflightRejectedCount: number;
  ignoredExcludedCount: number;
  rejectedExcludedCount: number;
  blockedReasons: string[];
}

export interface ImportApprovalMetadata {
  decision: 'APPROVED' | 'REJECTED';
  decidedBy: Types.ObjectId;
  decidedByLoginId: string;
  decidedByRole: string;
  decidedAt: Date;
  confirmUploadRef: string;
  reason: string | null;
  approvedEligibleCount: number;
}

export interface ImportExecutionSummary {
  attemptedCount: number;
  importedCount: number;
  skippedExistingCount: number;
  conflictCount: number;
  failedCount: number;
}

export interface AttachmentRecord {
  _id: Types.ObjectId;
  storageProvider: StorageProviderType;
  storageStatus: StorageStatus;
  storageKey: string;
  cloudinaryAssetId: string | null;
  cloudinaryPublicId: string | null;
  resourceType: string | null;
  format: string | null;
  originalName: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  module: string;
  recordId: Types.ObjectId | null;
  districtId: Types.ObjectId | null;
  societyId: Types.ObjectId | null;
  pacsId: Types.ObjectId | null;
  uploadedBy: Types.ObjectId;
  uploadedAt: Date;
  scanStatus: ScanStatus;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface DataUploadSummary {
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  duplicateRows: number;
  ignoredRows?: number;
  failedRows: number;
}

export interface DataUploadRecord {
  _id: Types.ObjectId;
  uploadRef: string;
  entityType: UploadEntityType;
  fileName: string;
  fileFormat: 'CSV' | 'XLSX' | 'XLS' | 'PDF';
  attachmentId: Types.ObjectId;
  districtId: Types.ObjectId | null;
  societyId: Types.ObjectId | null;
  pacsId: Types.ObjectId | null;
  uploadedBy: Types.ObjectId;
  uploadedByLoginId: string;
  uploadedByRole?: string;
  targetLabel?: string | null;
  uploadedAt: Date;
  status: UploadStatus;
  statusMessage: string | null;
  summary: DataUploadSummary;
  parentUploadId: Types.ObjectId | null;
  version: number;
  importStatus?: ImportStatus;
  importTargetCollection?: string | null;
  importPreviewedAt?: Date | null;
  importPreviewedBy?: Types.ObjectId | null;
  importPreviewSummary?: ImportPreviewSummary | null;
  importApproval?: ImportApprovalMetadata | null;
  importStartedAt?: Date | null;
  importCompletedAt?: Date | null;
  importSummary?: ImportExecutionSummary | null;
  importIdempotencyKey?: string | null;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UploadRowError {
  field: string;
  message: string;
  rejectedValue?: string | null;
}

export interface UploadRowRecord {
  _id: Types.ObjectId;
  uploadId: Types.ObjectId;
  rowNumber: number;
  keyIdentifier: string | null;
  rawData: Record<string, string>;
  validationStatus: RowValidationStatus;
  errors: UploadRowError[];
  ignoreReason?: string | null;
  duplicateOfId: Types.ObjectId | null;
  districtId: Types.ObjectId | null;
  societyId: Types.ObjectId | null;
  pacsId: Types.ObjectId | null;
  importOutcome?: RowImportOutcome;
  importTargetId?: Types.ObjectId | null;
  importReason?: string | null;
  importedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const AttachmentSchema = new Schema<AttachmentRecord>(
  {
    storageProvider: { type: String, enum: STORAGE_PROVIDERS, required: true, default: 'local' },
    storageStatus: { type: String, enum: STORAGE_STATUSES, required: true, default: 'STORED' },
    storageKey: { type: String, required: true, trim: true },
    cloudinaryAssetId: { type: String, default: null, trim: true },
    cloudinaryPublicId: { type: String, default: null, trim: true },
    resourceType: { type: String, default: null, trim: true },
    format: { type: String, default: null, trim: true },
    originalName: { type: String, required: true, trim: true, maxlength: 255 },
    extension: { type: String, required: true, trim: true, lowercase: true, maxlength: 16 },
    mimeType: { type: String, required: true, trim: true, maxlength: 120 },
    sizeBytes: { type: Number, required: true, min: 1 },
    sha256: { type: String, required: true, trim: true, minlength: 64, maxlength: 64 },
    module: { type: String, required: true, default: 'uploads', trim: true },
    recordId: { type: Schema.Types.ObjectId, default: null },
    districtId: { type: Schema.Types.ObjectId, default: null },
    societyId: { type: Schema.Types.ObjectId, default: null },
    pacsId: { type: Schema.Types.ObjectId, default: null },
    uploadedBy: { type: Schema.Types.ObjectId, required: true },
    uploadedAt: { type: Date, required: true },
    scanStatus: { type: String, enum: SCAN_STATUSES, required: true, default: 'PENDING' },
    isDeleted: { type: Boolean, default: false },
  },
  { collection: 'attachments', timestamps: true },
);
AttachmentSchema.index({ storageKey: 1 }, { unique: true });
AttachmentSchema.index({ module: 1, recordId: 1 });

const DataUploadSummarySchema = new Schema<DataUploadSummary>(
  {
    totalRows: { type: Number, required: true, default: 0, min: 0 },
    validRows: { type: Number, required: true, default: 0, min: 0 },
    rejectedRows: { type: Number, required: true, default: 0, min: 0 },
    duplicateRows: { type: Number, required: true, default: 0, min: 0 },
    ignoredRows: { type: Number, required: false, default: 0, min: 0 },
    failedRows: { type: Number, required: true, default: 0, min: 0 },
  },
  { _id: false },
);

export const DataUploadSchema = new Schema<DataUploadRecord>(
  {
    uploadRef: { type: String, required: true, trim: true },
    entityType: { type: String, enum: UPLOAD_ENTITY_TYPES, required: true },
    fileName: { type: String, required: true, trim: true, maxlength: 255 },
    fileFormat: { type: String, enum: ['CSV', 'XLSX', 'XLS', 'PDF'], required: true },
    attachmentId: { type: Schema.Types.ObjectId, required: true, ref: 'Attachment' },
    districtId: { type: Schema.Types.ObjectId, default: null },
    societyId: { type: Schema.Types.ObjectId, default: null },
    pacsId: { type: Schema.Types.ObjectId, default: null },
    uploadedBy: { type: Schema.Types.ObjectId, required: true },
    uploadedByLoginId: { type: String, required: true, trim: true },
    uploadedByRole: { type: String, required: false, default: 'CENTRAL_ADMIN', trim: true },
    targetLabel: { type: String, required: false, default: null, trim: true, maxlength: 200 },
    uploadedAt: { type: Date, required: true },
    status: { type: String, enum: UPLOAD_STATUSES, required: true, default: 'QUEUED' },
    statusMessage: { type: String, default: null, maxlength: 500 },
    summary: { type: DataUploadSummarySchema, required: true },
    parentUploadId: { type: Schema.Types.ObjectId, default: null },
    version: { type: Number, default: 1, min: 1 },
    importStatus: { type: String, enum: IMPORT_STATUSES, default: 'NOT_STARTED' },
    importTargetCollection: { type: String, default: null, trim: true, maxlength: 64 },
    importPreviewedAt: { type: Date, default: null },
    importPreviewedBy: { type: Schema.Types.ObjectId, default: null },
    importPreviewSummary: { type: Schema.Types.Mixed, default: null },
    importApproval: { type: Schema.Types.Mixed, default: null },
    importStartedAt: { type: Date, default: null },
    importCompletedAt: { type: Date, default: null },
    importSummary: { type: Schema.Types.Mixed, default: null },
    importIdempotencyKey: { type: String, default: null, trim: true, maxlength: 128 },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { collection: 'data_uploads', timestamps: true },
);
DataUploadSchema.index({ uploadRef: 1 }, { unique: true });
DataUploadSchema.index({ districtId: 1, societyId: 1, pacsId: 1, uploadedAt: -1 });
DataUploadSchema.index({ uploadedBy: 1, status: 1 });

const UploadRowErrorSchema = new Schema<UploadRowError>(
  {
    field: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    rejectedValue: { type: String, required: false, default: null },
  },
  { _id: false },
);

export const UploadRowSchema = new Schema<UploadRowRecord>(
  {
    uploadId: { type: Schema.Types.ObjectId, required: true, ref: 'DataUpload' },
    rowNumber: { type: Number, required: true, min: 1 },
    keyIdentifier: { type: String, default: null, trim: true },
    rawData: { type: Schema.Types.Mixed, required: true, default: {} },
    validationStatus: { type: String, enum: ROW_VALIDATION_STATUSES, required: true },
    errors: { type: [UploadRowErrorSchema], required: true, default: [] },
    ignoreReason: { type: String, required: false, default: null, trim: true, maxlength: 300 },
    duplicateOfId: { type: Schema.Types.ObjectId, default: null },
    districtId: { type: Schema.Types.ObjectId, default: null },
    societyId: { type: Schema.Types.ObjectId, default: null },
    pacsId: { type: Schema.Types.ObjectId, default: null },
    importOutcome: { type: String, enum: ROW_IMPORT_OUTCOMES, default: 'PENDING' },
    importTargetId: { type: Schema.Types.ObjectId, default: null },
    importReason: { type: String, default: null, trim: true, maxlength: 300 },
    importedAt: { type: Date, default: null },
  },
  { collection: 'upload_rows', timestamps: true, suppressReservedKeysWarning: true },
);
UploadRowSchema.index({ uploadId: 1, validationStatus: 1, rowNumber: 1 });

export interface UploadsModels {
  Attachment: Model<AttachmentRecord>;
  DataUpload: Model<DataUploadRecord>;
  UploadRow: Model<UploadRowRecord>;
  District: Model<DistrictRecord>;
  Society: Model<SocietyRecord>;
  Pacs: Model<PacsRecord>;
  Department: Model<DepartmentRecord>;
}

function getOrRegister<T>(connection: Connection, name: string, schema: Schema): Model<T> {
  const existing = connection.models[name] as Model<T> | undefined;
  if (existing !== undefined) {
    return existing;
  }
  return connection.model(name, schema) as unknown as Model<T>;
}

export function requireUploadsModels(getConnection: AuthConnectionProvider): UploadsModels {
  const conn = getConnection();
  if (conn === null || conn.readyState !== 1) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }
  const c = conn as Connection;
  return {
    Attachment: getOrRegister<AttachmentRecord>(c, 'Attachment', AttachmentSchema),
    DataUpload: getOrRegister<DataUploadRecord>(c, 'DataUpload', DataUploadSchema),
    UploadRow: getOrRegister<UploadRowRecord>(c, 'UploadRow', UploadRowSchema),
    District: getOrRegister<DistrictRecord>(c, 'District', DistrictSchema),
    Society: getOrRegister<SocietyRecord>(c, 'Society', SocietySchema),
    Pacs: getOrRegister<PacsRecord>(c, 'Pacs', PacsSchema),
    Department: getOrRegister<DepartmentRecord>(c, 'Department', DepartmentSchema),
  };
}
