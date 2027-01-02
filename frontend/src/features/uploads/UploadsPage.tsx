import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FilterX,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { formatScopeBadge } from '../../constants/roles';
import { ApiClientError } from '../../services/apiClient';
import {
  mastersApi,
  type DistrictDto,
  type PacsDto,
  type SocietyDto,
} from '../../services/mastersApi';
import {
  fileToBase64,
  uploadsApi,
  type RowValidationStatus,
  type UploadBatchDto,
  type UploadEntityType,
  type UploadRowDto,
  type UploadStatus,
} from '../../services/uploadsApi';
import {
  Badge,
  EmptyState,
  KpiCard,
  Modal,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
  SkeletonBlock,
  statusVariant,
} from '../../components/UI';
import { formatAuditTimestampDisplay } from '../../utils/dateTime';

const ENTITY_OPTIONS: Array<{ value: UploadEntityType; label: string }> = [
  { value: 'DISTRICTS', label: 'Districts Master' },
  { value: 'SOCIETIES', label: 'Societies Master' },
  { value: 'PACS', label: 'PACS Master' },
  { value: 'DEPARTMENTS', label: 'Departments Master' },
  { value: 'BANK_STATEMENT', label: 'ERP Bank Statement (UQ-06)' },
];

const ACCEPTED_EXTENSIONS = ['.csv', '.xlsx', '.xls', '.pdf'];
const MAX_UPLOAD_SIZE_MB = 5;

export const UploadsPage: React.FC = () => {
  const { effectiveScope, hasPerm, isCentralAdmin, notify, roleKey } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const reuploadInputRef = useRef<HTMLInputElement>(null);

  const canUpload = isCentralAdmin || hasPerm('uploads:upload');
  const canReupload = isCentralAdmin || hasPerm('uploads:reupload');
  const canExport = isCentralAdmin || hasPerm('uploads:export');

  // Optional template override ONLY used for CSV template downloads or ambiguous-file disambiguation
  const [templateType, setTemplateType] = useState<UploadEntityType>('DISTRICTS');
  const [ambiguousCandidates, setAmbiguousCandidates] = useState<UploadEntityType[]>([]);
  const [confirmedEntityType, setConfirmedEntityType] = useState<UploadEntityType | ''>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Central Admin-only dependent target jurisdiction selector (District -> Society -> PACS)
  const [districts, setDistricts] = useState<DistrictDto[]>([]);
  const [societies, setSocieties] = useState<SocietyDto[]>([]);
  const [pacsList, setPacsList] = useState<PacsDto[]>([]);
  const [mastersLoading, setMastersLoading] = useState(false);
  const [mastersError, setMastersError] = useState<string | null>(null);
  const [targetDistrictId, setTargetDistrictId] = useState('');
  const [targetSocietyId, setTargetSocietyId] = useState('');
  const [targetPacsId, setTargetPacsId] = useState('');

  const [uploads, setUploads] = useState<UploadBatchDto[]>([]);
  const [totalUploads, setTotalUploads] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [batchFilter, setBatchFilter] = useState<'ALL' | UploadStatus>('ALL');
  const [entityFilter, setEntityFilter] = useState<'ALL' | UploadEntityType>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected batch for row-level correction queue
  const [activeBatch, setActiveBatch] = useState<UploadBatchDto | null>(null);
  const [rows, setRows] = useState<UploadRowDto[]>([]);
  const [rowsTotal, setRowsTotal] = useState(0);
  const [rowsPage, setRowsPage] = useState(1);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rowTab, setRowTab] = useState<'ALL' | RowValidationStatus>('ALL');
  const [rowSearch, setRowSearch] = useState('');

  // Re-upload modal
  const [reuploadBatch, setReuploadBatch] = useState<UploadBatchDto | null>(null);
  const [reuploadFile, setReuploadFile] = useState<File | null>(null);
  const [reuploadError, setReuploadError] = useState<string | null>(null);
  const [reuploading, setReuploading] = useState(false);

  // Soft Delete modal (CENTRAL_ADMIN only)
  const [deleteTarget, setDeleteTarget] = useState<UploadBatchDto | null>(null);
  const [deleteConfirmRef, setDeleteConfirmRef] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    if (deleteConfirmRef.trim() !== deleteTarget.uploadRef) {
      setDeleteError(`Please type "${deleteTarget.uploadRef}" exactly to confirm permanent deletion.`);
      return;
    }
    setDeleteError(null);
    setDeleting(true);
    try {
      const res = await uploadsApi.deleteUpload(
        deleteTarget.id,
        deleteConfirmRef.trim(),
        deleteTarget.version ?? 1,
      );
      const removedRef = deleteTarget.uploadRef;
      if (activeBatch?.id === deleteTarget.id) {
        setActiveBatch(null);
        setRows([]);
        setRowsTotal(0);
      }
      setDeleteTarget(null);
      setDeleteConfirmRef('');
      notify(
        `Permanently deleted ${removedRef} (${res.deletedRowsCount} rows removed; storage removed: ${res.storageRemoved ? 'yes' : 'already absent'}). Audit log retained.`,
      );
      await loadUploads();
    } catch (err) {
      setDeleteError(
        err instanceof ApiClientError ? err.message : 'Unable to permanently delete upload batch.',
      );
    } finally {
      setDeleting(false);
    }
  };

  const loadUploads = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await uploadsApi.listUploads({
        page: historyPage,
        limit: 10,
        entityType: entityFilter !== 'ALL' ? entityFilter : undefined,
        status: batchFilter !== 'ALL' ? batchFilter : undefined,
        search: searchQuery || undefined,
      });
      setUploads(res.uploads);
      setTotalUploads(res.meta.total ?? res.uploads.length);
      if (res.uploads.length > 0 && !activeBatch) {
        setActiveBatch(res.uploads[0]!);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Unable to load upload batches from backend.',
      );
      setUploads([]);
      setTotalUploads(0);
    } finally {
      setLoading(false);
    }
  }, [activeBatch, batchFilter, entityFilter, historyPage, searchQuery]);

  const loadRows = useCallback(async () => {
    if (!activeBatch) {
      setRows([]);
      setRowsTotal(0);
      return;
    }
    setRowsLoading(true);
    try {
      const res = await uploadsApi.listRows(activeBatch.id, {
        page: rowsPage,
        limit: 15,
        validationStatus: rowTab !== 'ALL' ? rowTab : undefined,
        search: rowSearch.trim() || undefined,
      });
      setRows(res.rows);
      setRowsTotal(res.meta.total ?? res.rows.length);
    } catch {
      setRows([]);
      setRowsTotal(0);
    } finally {
      setRowsLoading(false);
    }
  }, [activeBatch, rowSearch, rowTab, rowsPage]);

  useEffect(() => {
    void loadUploads();
  }, [loadUploads]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  useEffect(() => {
    if (!isCentralAdmin) {
      setDistricts([]);
      setSocieties([]);
      setPacsList([]);
      setTargetDistrictId('');
      setTargetSocietyId('');
      setTargetPacsId('');
      return;
    }
    let cancelled = false;
    setMastersLoading(true);
    setMastersError(null);
    mastersApi
      .listDistricts({ status: 'ACTIVE', limit: 100 })
      .then((res) => {
        if (!cancelled) setDistricts(res.districts);
      })
      .catch((err) => {
        if (!cancelled) {
          setDistricts([]);
          setMastersError(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load active Districts from MongoDB Atlas.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setMastersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isCentralAdmin]);

  useEffect(() => {
    if (!isCentralAdmin || !targetDistrictId) {
      setSocieties([]);
      setTargetSocietyId('');
      setPacsList([]);
      setTargetPacsId('');
      return;
    }
    let cancelled = false;
    mastersApi
      .listSocieties({ status: 'ACTIVE', districtId: targetDistrictId, limit: 100 })
      .then((res) => {
        if (!cancelled) setSocieties(res.societies);
      })
      .catch(() => {
        if (!cancelled) setSocieties([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isCentralAdmin, targetDistrictId]);

  useEffect(() => {
    if (!isCentralAdmin || !targetSocietyId) {
      setPacsList([]);
      setTargetPacsId('');
      return;
    }
    let cancelled = false;
    mastersApi
      .listPacs({ status: 'ACTIVE', societyId: targetSocietyId, limit: 100 })
      .then((res) => {
        if (!cancelled) setPacsList(res.pacs);
      })
      .catch(() => {
        if (!cancelled) setPacsList([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isCentralAdmin, targetSocietyId]);

  const validateFileClient = (file: File | null): string | null => {
    if (!file) return null;
    const lower = file.name.toLowerCase();
    if (!ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      return `Unsupported file type. Allowed: ${ACCEPTED_EXTENSIONS.join(', ')}.`;
    }
    if (file.size === 0) return 'Selected file is empty.';
    if (file.size > MAX_UPLOAD_SIZE_MB * 1024 * 1024) {
      return `File exceeds the ${MAX_UPLOAD_SIZE_MB} MB upload limit.`;
    }
    return null;
  };

  const handleSelectedFile = (file: File | null) => {
    const err = validateFileClient(file);
    if (err) {
      setFileError(err);
      setSelectedFile(null);
      return;
    }
    setFileError(null);
    setAmbiguousCandidates([]);
    setConfirmedEntityType('');
    setSelectedFile(file);
  };

  const handleSubmitUpload = async () => {
    if (!selectedFile) return;
    setSubmitting(true);
    setFileError(null);
    try {
      const contentBase64 = await fileToBase64(selectedFile);
      const batch = await uploadsApi.createUpload({
        ...(confirmedEntityType ? { entityType: confirmedEntityType } : {}),
        fileName: selectedFile.name,
        mimeType: selectedFile.type || undefined,
        contentBase64,
        ...(isCentralAdmin && targetDistrictId ? { districtId: targetDistrictId } : {}),
        ...(isCentralAdmin && targetSocietyId ? { societyId: targetSocietyId } : {}),
        ...(isCentralAdmin && targetPacsId ? { pacsId: targetPacsId } : {}),
      });
      setSelectedFile(null);
      setAmbiguousCandidates([]);
      setConfirmedEntityType('');
      setTargetDistrictId('');
      setTargetSocietyId('');
      setTargetPacsId('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setActiveBatch(batch);
      setRowTab('ALL');
      setRowsPage(1);
      notify(`Batch ${batch.uploadRef} auto-detected as ${batch.entityType} (${batch.status}).`);
      await loadUploads();
    } catch (err) {
      if (err instanceof ApiClientError && Array.isArray(err.details)) {
        const candidates = err.details
          .map((d) => (typeof d === 'object' && d !== null ? (d as { code?: string }).code : undefined))
          .filter((c): c is UploadEntityType =>
            c === 'DISTRICTS' ||
            c === 'SOCIETIES' ||
            c === 'PACS' ||
            c === 'DEPARTMENTS' ||
            c === 'BANK_STATEMENT',
          );
        if (candidates.length > 1) {
          setAmbiguousCandidates(candidates);
          setConfirmedEntityType(candidates[0]!);
        }
      }
      setFileError(
        err instanceof ApiClientError ? err.message : 'Unable to upload file to backend.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReuploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reuploadBatch || !reuploadFile) return;
    setReuploading(true);
    setReuploadError(null);
    try {
      const contentBase64 = await fileToBase64(reuploadFile);
      const batch = await uploadsApi.reupload(reuploadBatch.id, {
        fileName: reuploadFile.name,
        mimeType: reuploadFile.type || undefined,
        contentBase64,
      });
      setReuploadBatch(null);
      setReuploadFile(null);
      setActiveBatch(batch);
      notify(`Re-upload batch ${batch.uploadRef} linked to ${reuploadBatch.uploadRef}.`);
      await loadUploads();
    } catch (err) {
      setReuploadError(
        err instanceof ApiClientError ? err.message : 'Re-upload failed.',
      );
    } finally {
      setReuploading(false);
    }
  };

  const completedCount = uploads.filter((u) => u.status === 'COMPLETED').length;
  const partialCount = uploads.filter((u) => u.status === 'PARTIAL').length;
  const failedCount = uploads.filter((u) => u.status === 'FAILED').length;
  const dupRejectedTotal = uploads.reduce(
    (sum, u) => sum + (u.summary.rejectedRows ?? 0) + (u.summary.duplicateRows ?? 0),
    0,
  );

  const resetFilters = () => {
    setBatchFilter('ALL');
    setEntityFilter('ALL');
    setSearchInput('');
    setSearchQuery('');
    setHistoryPage(1);
  };

  return (
    <div>
      <PageHeader
        title="Batch Pipeline & Validation Workbench"
        subtitle={`FR-001–FR-008 · Live validation, duplicate detection, SEC-03 scan gate & row rework · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status={errorMsg ? 'UNAVAILABLE' : 'LIVE'} />
            <button type="button" className="btn btn-sm" onClick={() => void loadUploads()} disabled={loading}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="info">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13 }}>
            <span><strong>Uploading as:</strong> <code>{roleKey}</code> (server-verified)</span>
            <span><strong>Data Owner / Jurisdiction:</strong> {scopeLabel}</span>
            <span><strong>Mode:</strong> Smart Auto-Detect &amp; Dry-Run Staging (no production inserts)</span>
          </div>
        </Notice>
      </div>

      {errorMsg && (
        <div style={{ marginBottom: 16 }}>
          <Notice variant="danger">{errorMsg}</Notice>
        </div>
      )}

      <div className="kpi-grid cols-5" style={{ marginBottom: 18 }}>
        <KpiCard
          label="Total Batches"
          value={totalUploads}
          meta="MongoDB Atlas (scoped)"
          icon={<FileSpreadsheet size={18} />}
          active={batchFilter === 'ALL'}
          onClick={() => { setBatchFilter('ALL'); setHistoryPage(1); }}
        />
        <KpiCard
          label="Completed (Page)"
          value={completedCount}
          meta="Clean validated batches"
          icon={<CheckCircle2 size={18} />}
          active={batchFilter === 'COMPLETED'}
          onClick={() => { setBatchFilter('COMPLETED'); setHistoryPage(1); }}
        />
        <KpiCard
          label="Partial (Page)"
          value={partialCount}
          meta="Requires row correction"
          icon={<Clock size={18} />}
          active={batchFilter === 'PARTIAL'}
          onClick={() => { setBatchFilter('PARTIAL'); setHistoryPage(1); }}
        />
        <KpiCard
          label="Failed (Page)"
          value={failedCount}
          meta="No valid rows / rejected"
          icon={<AlertTriangle size={18} />}
          active={batchFilter === 'FAILED'}
          onClick={() => { setBatchFilter('FAILED'); setHistoryPage(1); }}
        />
        <KpiCard
          label="Duplicate / Rejected"
          value={dupRejectedTotal}
          meta="Across current page"
          icon={<ShieldCheck size={18} />}
        />
      </div>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Smart File Upload (Auto-Detect Schema)</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Simply drop a CSV or XLSX file — data type is detected from actual headers &amp; content
              </div>
            </div>
            <Badge variant="success">AUTO-DETECT</Badge>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {isCentralAdmin && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-alt)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                    Target Jurisdiction (Optional — Central Admin only)
                  </span>
                  <Badge variant="info">
                    {targetPacsId
                      ? 'PACS TARGET'
                      : targetSocietyId
                        ? 'SOCIETY TARGET'
                        : targetDistrictId
                          ? 'DISTRICT TARGET'
                          : 'ALL JURISDICTIONS'}
                  </Badge>
                </div>
                {mastersError && <Notice variant="warning">{mastersError}</Notice>}
                {!mastersLoading && districts.length === 0 && !mastersError ? (
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                    No active Districts found in MongoDB Atlas. Upload will target <strong>All Jurisdictions</strong> until master records are created in Settings → Master Registries.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ fontWeight: 600 }}>District</span>
                      <select
                        className="select"
                        aria-label="Target District"
                        value={targetDistrictId}
                        onChange={(e) => {
                          setTargetDistrictId(e.target.value);
                          setTargetSocietyId('');
                          setTargetPacsId('');
                        }}
                        disabled={submitting || mastersLoading}
                      >
                        <option value="">All Jurisdictions</option>
                        {districts.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code} — {d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ fontWeight: 600 }}>Society</span>
                      <select
                        className="select"
                        aria-label="Target Society"
                        value={targetSocietyId}
                        onChange={(e) => {
                          setTargetSocietyId(e.target.value);
                          setTargetPacsId('');
                        }}
                        disabled={submitting || !targetDistrictId || societies.length === 0}
                      >
                        <option value="">
                          {!targetDistrictId
                            ? 'Select District first'
                            : societies.length === 0
                              ? 'No active Societies'
                              : 'All Societies in District'}
                        </option>
                        {societies.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ fontWeight: 600 }}>PACS</span>
                      <select
                        className="select"
                        aria-label="Target PACS"
                        value={targetPacsId}
                        onChange={(e) => setTargetPacsId(e.target.value)}
                        disabled={submitting || !targetSocietyId || pacsList.length === 0}
                      >
                        <option value="">
                          {!targetSocietyId
                            ? 'Select Society first'
                            : pacsList.length === 0
                              ? 'No active PACS'
                              : 'All PACS in Society'}
                        </option>
                        {pacsList.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} — {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            {ambiguousCandidates.length > 0 && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <span style={{ fontWeight: 600 }}>Ambiguous schema — confirm data type</span>
                <select
                  className="select"
                  value={confirmedEntityType}
                  onChange={(e) => setConfirmedEntityType(e.target.value as UploadEntityType)}
                  disabled={submitting}
                >
                  {ambiguousCandidates.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}

            <div
              role="button"
              tabIndex={0}
              onClick={() => canUpload && fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && canUpload) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (canUpload) handleSelectedFile(e.dataTransfer.files?.[0] ?? null);
              }}
              style={{
                border: `2px dashed ${isDragging ? 'var(--primary)' : 'var(--border)'}`,
                borderRadius: 10,
                padding: '26px 18px',
                textAlign: 'center',
                cursor: canUpload ? 'pointer' : 'not-allowed',
                background: isDragging ? 'var(--surface-alt)' : 'transparent',
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => handleSelectedFile(e.target.files?.[0] ?? null)}
              />
              <Upload size={26} style={{ color: 'var(--primary)', marginBottom: 8 }} />
              <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>
                {canUpload ? 'Drag & drop CSV/Excel/PDF here, or click to browse' : 'Upload permission required'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 4 }}>
                Accepted: <code>.csv</code>, <code>.xlsx</code>, <code>.xls</code>, <code>.pdf</code> · Max: {MAX_UPLOAD_SIZE_MB} MB
              </div>
            </div>

            {fileError && <Notice variant="danger">{fileError}</Notice>}

            {selectedFile && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {selectedFile.name}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>
                    {(selectedFile.size / 1024).toFixed(1)} KB · Ready to submit
                  </div>
                </div>
                <button type="button" className="icon-btn" aria-label="Remove file" onClick={() => handleSelectedFile(null)} disabled={submitting}>
                  <X size={15} />
                </button>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!canUpload || !selectedFile || submitting}
                onClick={() => void handleSubmitUpload()}
              >
                <Upload size={14} /> {submitting ? 'Detecting & Validating...' : 'Upload & Auto-Validate'}
              </button>
              <select
                className="select"
                style={{ maxWidth: 200, fontSize: 12 }}
                value={templateType}
                onChange={(e) => setTemplateType(e.target.value as UploadEntityType)}
                aria-label="Template format"
              >
                {ENTITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  void uploadsApi.downloadTemplate(templateType).catch((err) => {
                    notify(err instanceof Error ? err.message : 'Template download failed.');
                  })
                }
              >
                <Download size={14} /> Download Template
              </button>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Security &amp; Validation Pipeline</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Enforced server-side on every upload
              </div>
            </div>
            <Badge variant="info">ENFORCED</Badge>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
            <div><strong>1. File Security:</strong> Extension, MIME, magic-byte check, path-traversal blocking, executable/HTML/SVG rejection, macro check (<code>vbaProject.bin</code>), and ZIP-bomb ratio guard.</div>
            <div><strong>2. Private Storage &amp; SEC-03 Gate:</strong> UUID storage key outside web root + SHA-256 checksum; downloads blocked (HTTP 423) while <code>scanStatus !== CLEAN</code>.</div>
            <div><strong>3. Master Integrity:</strong> Mandatory fields, within-file duplicates, live Atlas duplicate checks, and District → Society → PACS hierarchy checks.</div>
            <div><strong>4. Formula-Safe Export (SEC-04):</strong> Rejected row CSV exports neutralize leading <code>= + - @ \t \r</code> characters.</div>
            <div><strong>5. Immutable Audit:</strong> <code>UPLOAD_CREATED</code>, <code>UPLOAD_VALIDATED</code>, <code>UPLOAD_REUPLOADED</code>, <code>UPLOAD_ROWS_EXPORTED</code>, and <code>UPLOAD_DOWNLOAD_BLOCKED</code> logged without sensitive file contents.</div>
          </div>
        </div>
      </div>

      {/* Upload History Table */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-header">
          <div>
            <h3 className="card-title">Upload History ({totalUploads})</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Select any batch to inspect row-level validation results
            </div>
          </div>
        </div>

        <form
          style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}
          onSubmit={(e) => { e.preventDefault(); setSearchQuery(searchInput.trim()); setHistoryPage(1); }}
        >
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search batch ref, filename, or uploader..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-sm">Search</button>
          <select className="select" value={entityFilter} onChange={(e) => { setEntityFilter(e.target.value as 'ALL' | UploadEntityType); setHistoryPage(1); }}>
            <option value="ALL">All Entities</option>
            {ENTITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className="select" value={batchFilter} onChange={(e) => { setBatchFilter(e.target.value as 'ALL' | UploadStatus); setHistoryPage(1); }}>
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="PARTIAL">PARTIAL</option>
            <option value="FAILED">FAILED</option>
            <option value="QUEUED">QUEUED</option>
          </select>
          <button type="button" className="btn btn-sm" onClick={resetFilters}>
            <FilterX size={14} /> Reset
          </button>
        </form>

        {loading ? (
          <SkeletonBlock rows={5} />
        ) : uploads.length === 0 ? (
          <EmptyState
            title="No upload batches yet"
            description="Upload a CSV template above to run live validation against MongoDB Atlas."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Batch Ref</th>
                    <th>File</th>
                    <th>Detected Type</th>
                    <th>Uploaded By</th>
                    <th>Role</th>
                    <th>Target</th>
                    <th>Total</th>
                    <th>Valid</th>
                    <th>Rejected</th>
                    <th>Ignored</th>
                    <th>Scan</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {uploads.map((u) => (
                    <tr key={u.id} style={activeBatch?.id === u.id ? { background: 'var(--surface-alt)' } : undefined}>
                      <td><code>{u.uploadRef}</code></td>
                      <td>
                        <div>{u.fileName}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-soft)' }}>
                          {formatAuditTimestampDisplay(u.uploadedAt).displayDateTime}
                        </div>
                      </td>
                      <td><Badge variant="info">{u.entityType}</Badge></td>
                      <td><code>{u.uploadedByLoginId}</code></td>
                      <td><Badge variant="neutral">{u.uploadedByRole ?? 'CENTRAL_ADMIN'}</Badge></td>
                      <td style={{ fontSize: 12 }}>{u.targetLabel ?? 'All Jurisdictions'}</td>
                      <td>{u.summary.totalRows}</td>
                      <td>{u.summary.validRows}</td>
                      <td>{u.summary.rejectedRows}</td>
                      <td>{u.summary.ignoredRows ?? 0}</td>
                      <td><Badge variant={u.scanStatus === 'CLEAN' ? 'success' : 'warning'}>{u.scanStatus}</Badge></td>
                      <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-sm" onClick={() => { setActiveBatch(u); setRowsPage(1); setRowTab('ALL'); }}>
                            Inspect Rows
                          </button>
                          <Link to={`/data-review?batchId=${encodeURIComponent(u.id)}`} className="btn btn-sm">
                            Review &amp; Import
                          </Link>
                          {canReupload && (
                            <button type="button" className="btn btn-sm" onClick={() => { setReuploadBatch(u); setReuploadFile(null); setReuploadError(null); }}>
                              <RotateCcw size={13} /> Re-upload
                            </button>
                          )}
                          {isCentralAdmin && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                              onClick={() => {
                                setDeleteTarget(u);
                                setDeleteConfirmRef('');
                                setDeleteError(null);
                              }}
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar page={historyPage} pageSize={10} total={totalUploads} onPageChange={setHistoryPage} />
          </>
        )}
      </div>

      {/* Row-Level Correction Queue */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="card-title">
              Row Validation Details {activeBatch ? `— ${activeBatch.uploadRef}` : ''}
            </h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              {activeBatch?.statusMessage ?? 'Select an upload batch above to view validation rows'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['ALL', 'VALID', 'REJECTED', 'DUPLICATE', 'IGNORED', 'FAILED'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={`btn btn-sm ${rowTab === tab ? 'btn-primary' : ''}`}
                onClick={() => { setRowTab(tab); setRowsPage(1); }}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search key identifier or error message..."
              value={rowSearch}
              onChange={(e) => { setRowSearch(e.target.value); setRowsPage(1); }}
            />
          </div>
          {canExport && activeBatch && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                void uploadsApi.exportRejectedRows(activeBatch.id, activeBatch.uploadRef).catch((err) => {
                  notify(err instanceof Error ? err.message : 'Export failed.');
                })
              }
            >
              <Download size={14} /> Export Rejected Rows (CSV)
            </button>
          )}
        </div>

        {rowsLoading ? (
          <SkeletonBlock rows={4} />
        ) : !activeBatch ? (
          <EmptyState title="No batch selected" description="Select an upload batch from Upload History above." />
        ) : rows.length === 0 ? (
          <EmptyState title="No validation rows for this filter" description="Switch tab or upload a CSV batch to see row-level results." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Row #</th>
                    <th>Key</th>
                    <th>Status</th>
                    <th>Validation Errors</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.rowNumber}</td>
                      <td>
                        <code>{r.keyIdentifier ?? r.rawData?.['Number']?.slice(0, 48) ?? '—'}</code>
                      </td>
                      <td><Badge variant={statusVariant(r.validationStatus)}>{r.validationStatus}</Badge></td>
                      <td style={{ fontSize: 12.5 }}>
                        {r.validationStatus === 'IGNORED'
                          ? <span><strong>IGNORED:</strong> {r.ignoreReason ?? 'Non-business row'}</span>
                          : r.errors.length === 0
                            ? 'Valid'
                            : r.errors.map((e, i) => (
                                <div key={i}>
                                  <strong>{e.field}:</strong> {e.message}
                                  {e.rejectedValue ? ` (value: "${e.rejectedValue}")` : ''}
                                </div>
                              ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar page={rowsPage} pageSize={15} total={rowsTotal} onPageChange={setRowsPage} />
          </>
        )}
      </div>

      <Modal
        open={Boolean(reuploadBatch)}
        onClose={() => !reuploading && setReuploadBatch(null)}
        title={reuploadBatch ? `Re-upload Corrected File — ${reuploadBatch.uploadRef}` : 'Re-upload'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setReuploadBatch(null)} disabled={reuploading}>Cancel</button>
            <button type="submit" form="reupload-form" className="btn btn-primary" disabled={reuploading || !reuploadFile}>
              {reuploading ? 'Uploading...' : 'Submit Corrected File'}
            </button>
          </>
        }
      >
        {reuploadBatch && (
          <form id="reupload-form" onSubmit={(e) => void handleReuploadSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {reuploadError && <Notice variant="danger">{reuploadError}</Notice>}
            <Notice variant="info">
              Creates a linked child batch (<code>parentUploadId</code> = <code>{reuploadBatch.uploadRef}</code>) for entity type <strong>{reuploadBatch.entityType}</strong>.
            </Notice>
            <input
              ref={reuploadInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                const err = validateFileClient(f);
                if (err) {
                  setReuploadError(err);
                  setReuploadFile(null);
                } else {
                  setReuploadError(null);
                  setReuploadFile(f);
                }
              }}
              disabled={reuploading}
            />
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title={deleteTarget ? `Permanently Delete Upload — ${deleteTarget.uploadRef}` : 'Permanently Delete Upload'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </button>
            <button
              type="submit"
              form="delete-upload-form"
              className="btn btn-primary"
              style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
              disabled={deleting || deleteConfirmRef.trim() !== (deleteTarget?.uploadRef ?? '')}
            >
              {deleting ? 'Deleting Permanently...' : 'Permanently Delete'}
            </button>
          </>
        }
      >
        {deleteTarget && (
          <form id="delete-upload-form" onSubmit={(e) => void handleConfirmDelete(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {deleteError && <Notice variant="danger">{deleteError}</Notice>}
            <Notice variant="danger">
              <div>
                <strong>Permanent Deletion — This CANNOT be undone.</strong>
                <div style={{ fontSize: 12.5, marginTop: 4 }}>
                  <strong>Batch Ref:</strong> <code>{deleteTarget.uploadRef}</code>
                </div>
                <div style={{ fontSize: 12.5, marginTop: 2 }}>
                  <strong>File:</strong> {deleteTarget.fileName} ({deleteTarget.storageProvider})
                </div>
                <p style={{ margin: '6px 0 0', fontSize: 12.5 }}>
                  This will permanently remove the upload batch, all associated validation rows, attachment metadata, and the underlying stored file ({deleteTarget.storageProvider === 'cloudinary' ? 'Cloudinary authenticated asset' : 'private local file'}). Immutable audit logs are retained permanently.
                </p>
              </div>
            </Notice>
            <label className="form-field">
              <span className="form-label">
                Type <code>{deleteTarget.uploadRef}</code> to confirm permanent deletion *
              </span>
              <input
                className="input"
                autoComplete="off"
                placeholder={deleteTarget.uploadRef}
                value={deleteConfirmRef}
                onChange={(e) => {
                  setDeleteConfirmRef(e.target.value);
                  setDeleteError(null);
                }}
                disabled={deleting}
              />
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};
