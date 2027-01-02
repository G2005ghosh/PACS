import { apiRequest, getAccessToken, type ApiPaginationMeta } from './apiClient.ts';

export type UploadEntityType =
  | 'DISTRICTS'
  | 'SOCIETIES'
  | 'PACS'
  | 'DEPARTMENTS'
  | 'BANK_STATEMENT';
export type UploadStatus = 'QUEUED' | 'VALIDATING' | 'COMPLETED' | 'PARTIAL' | 'FAILED';
export type ImportStatus =
  | 'NOT_STARTED'
  | 'PREVIEWED'
  | 'APPROVED'
  | 'REJECTED'
  | 'IMPORTING'
  | 'IMPORTED'
  | 'PARTIAL'
  | 'FAILED';
export type RowImportOutcome =
  | 'PENDING'
  | 'ELIGIBLE'
  | 'EXISTS'
  | 'CONFLICT'
  | 'PREFLIGHT_REJECTED'
  | 'EXCLUDED'
  | 'IMPORTED'
  | 'FAILED';
export type RowValidationStatus =
  | 'VALID'
  | 'REJECTED'
  | 'DUPLICATE'
  | 'FAILED'
  | 'CORRECTED'
  | 'IGNORED';

export interface UploadSummaryDto {
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  duplicateRows: number;
  ignoredRows?: number;
  failedRows: number;
}

export interface UploadBatchDto {
  id: string;
  uploadRef: string;
  entityType: UploadEntityType;
  fileName: string;
  fileFormat: 'CSV' | 'XLSX' | 'XLS' | 'PDF';
  sizeBytes: number;
  sha256: string;
  storageProvider?: 'local' | 'cloudinary';
  storageStatus?: 'STORED' | 'FAILED' | 'DELETED';
  scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED';
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  uploadedBy: string;
  uploadedByLoginId: string;
  uploadedByRole?: string;
  targetLabel?: string | null;
  uploadedAt: string;
  status: UploadStatus;
  statusMessage: string | null;
  summary: UploadSummaryDto;
  parentUploadId: string | null;
  version?: number;
  importStatus?: ImportStatus;
  importTargetCollection?: string | null;
}

export interface ImportPreviewSummaryDto {
  eligibleCount: number;
  existingCount: number;
  conflictCount: number;
  preflightRejectedCount: number;
  ignoredExcludedCount: number;
  rejectedExcludedCount: number;
  blockedReasons: string[];
}

export interface ImportStatusDto {
  uploadId: string;
  uploadRef: string;
  entityType: UploadEntityType;
  fileName: string;
  uploadedByLoginId: string;
  uploadedByRole: string;
  targetLabel: string | null;
  uploadStatus: UploadStatus;
  scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED';
  importStatus: ImportStatus;
  targetCollection: string | null;
  targetBlockedReason: string | null;
  summary: UploadSummaryDto;
  previewedAt: string | null;
  previewSummary: ImportPreviewSummaryDto | null;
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
  importSummary: {
    attemptedCount: number;
    importedCount: number;
    skippedExistingCount: number;
    conflictCount: number;
    failedCount: number;
  } | null;
}

export interface UploadRowDto {
  id: string;
  uploadId: string;
  rowNumber: number;
  keyIdentifier: string | null;
  rawData: Record<string, string>;
  validationStatus: RowValidationStatus;
  errors: Array<{ field: string; message: string; rejectedValue?: string | null }>;
  ignoreReason?: string | null;
  duplicateOfId: string | null;
  importOutcome?: RowImportOutcome;
  importReason?: string | null;
  importTargetId?: string | null;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function downloadAuthenticatedCsv(path: string, fallbackName: string): Promise<void> {
  const token = getAccessToken();
  const res = await fetch(`/api/v1${path}`, {
    method: 'GET',
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Download failed with HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/i.exec(cd);
  const fileName = match?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const uploadsApi = {
  async listUploads(params: {
    page?: number;
    limit?: number;
    entityType?: UploadEntityType;
    status?: UploadStatus;
    search?: string;
  } = {}): Promise<{ uploads: UploadBatchDto[]; meta: ApiPaginationMeta }> {
    const res = await apiRequest<{ uploads: UploadBatchDto[] }>(
      `/uploads${buildQuery({
        page: params.page,
        limit: params.limit,
        entityType: params.entityType,
        status: params.status,
        search: params.search?.trim() || undefined,
      })}`,
      { method: 'GET', requiresAuth: true },
    );
    const list = res.data?.uploads ?? [];
    return {
      uploads: list,
      meta: res.meta ?? {
        page: params.page ?? 1,
        limit: params.limit ?? 10,
        total: list.length,
        totalPages: 1,
      },
    };
  },

  async createUpload(payload: {
    entityType?: UploadEntityType;
    fileName: string;
    mimeType?: string;
    contentBase64: string;
    districtId?: string | null;
    societyId?: string | null;
    pacsId?: string | null;
  }): Promise<UploadBatchDto> {
    const res = await apiRequest<{ upload: UploadBatchDto }>('/uploads', {
      method: 'POST',
      body: payload,
      requiresAuth: true,
    });
    if (!res.data?.upload) throw new Error('Malformed upload response.');
    return res.data.upload;
  },

  async reupload(
    parentUploadId: string,
    payload: { fileName: string; mimeType?: string; contentBase64: string },
  ): Promise<UploadBatchDto> {
    const res = await apiRequest<{ upload: UploadBatchDto }>(
      `/uploads/${encodeURIComponent(parentUploadId)}/reupload`,
      { method: 'POST', body: payload, requiresAuth: true },
    );
    if (!res.data?.upload) throw new Error('Malformed re-upload response.');
    return res.data.upload;
  },

  async listRows(
    uploadId: string,
    params: {
      page?: number;
      limit?: number;
      validationStatus?: RowValidationStatus;
      search?: string;
    } = {},
  ): Promise<{ rows: UploadRowDto[]; meta: ApiPaginationMeta }> {
    const res = await apiRequest<{ rows: UploadRowDto[] }>(
      `/uploads/${encodeURIComponent(uploadId)}/rows${buildQuery({
        page: params.page,
        limit: params.limit,
        validationStatus: params.validationStatus,
        search: params.search?.trim() || undefined,
      })}`,
      { method: 'GET', requiresAuth: true },
    );
    const list = res.data?.rows ?? [];
    return {
      rows: list,
      meta: res.meta ?? {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        total: list.length,
        totalPages: 1,
      },
    };
  },

  async downloadTemplate(entityType: UploadEntityType): Promise<void> {
    await downloadAuthenticatedCsv(
      `/uploads/templates/${encodeURIComponent(entityType)}`,
      `${entityType.toLowerCase()}_template.csv`,
    );
  },

  async exportRejectedRows(uploadId: string, uploadRef: string): Promise<void> {
    await downloadAuthenticatedCsv(
      `/uploads/${encodeURIComponent(uploadId)}/rows/export`,
      `${uploadRef}_rejected_rows.csv`,
    );
  },

  async deleteUpload(
    uploadId: string,
    confirmUploadRef: string,
    expectedVersion?: number,
  ): Promise<{
    deleted: true;
    permanent: true;
    id: string;
    uploadRef: string;
    deletedRowsCount: number;
    storageRemoved: boolean;
    deletedAt: string;
  }> {
    const headers: Record<string, string> = {
      'X-Confirm-Upload-Ref': confirmUploadRef,
    };
    if (expectedVersion !== undefined) {
      headers['If-Match'] = `"v${expectedVersion}"`;
    }
    const res = await apiRequest<{
      deleted: true;
      permanent: true;
      id: string;
      uploadRef: string;
      deletedRowsCount: number;
      storageRemoved: boolean;
      deletedAt: string;
    }>(`/uploads/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
      headers,
      requiresAuth: true,
    });
    if (!res.data?.deleted) {
      throw new Error('Malformed upload deletion response.');
    }
    return res.data;
  },

  async getImportStatus(uploadId: string): Promise<ImportStatusDto> {
    const res = await apiRequest<{ importStatus: ImportStatusDto }>(
      `/uploads/${encodeURIComponent(uploadId)}/import-status`,
      { method: 'GET', requiresAuth: true },
    );
    if (!res.data?.importStatus) throw new Error('Malformed import status response.');
    return res.data.importStatus;
  },

  async previewImport(uploadId: string): Promise<ImportStatusDto> {
    const res = await apiRequest<{ importStatus: ImportStatusDto }>(
      `/uploads/${encodeURIComponent(uploadId)}/import-preview`,
      { method: 'POST', requiresAuth: true },
    );
    if (!res.data?.importStatus) throw new Error('Malformed import preview response.');
    return res.data.importStatus;
  },

  async approveOrRejectImport(
    uploadId: string,
    payload: { decision: 'APPROVED' | 'REJECTED'; confirmUploadRef: string; reason?: string },
  ): Promise<ImportStatusDto> {
    const res = await apiRequest<{ importStatus: ImportStatusDto }>(
      `/uploads/${encodeURIComponent(uploadId)}/import-approval`,
      { method: 'POST', body: payload, requiresAuth: true },
    );
    if (!res.data?.importStatus) throw new Error('Malformed import approval response.');
    return res.data.importStatus;
  },

  async executeImport(
    uploadId: string,
    payload: { confirmUploadRef: string },
  ): Promise<ImportStatusDto> {
    const res = await apiRequest<{ importStatus: ImportStatusDto }>(
      `/uploads/${encodeURIComponent(uploadId)}/import-execute`,
      { method: 'POST', body: payload, requiresAuth: true },
    );
    if (!res.data?.importStatus) throw new Error('Malformed import execution response.');
    return res.data.importStatus;
  },
};
