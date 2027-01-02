import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { ApiClientError } from '../../services/apiClient';
import {
  uploadsApi,
  type ImportStatusDto,
  type RowValidationStatus,
  type UploadBatchDto,
  type UploadRowDto,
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

function importBadgeVariant(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'IMPORTED':
    case 'APPROVED':
      return 'success';
    case 'PREVIEWED':
    case 'IMPORTING':
      return 'info';
    case 'PARTIAL':
      return 'warning';
    case 'REJECTED':
    case 'FAILED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export const DataReviewPage: React.FC = () => {
  const { isCentralAdmin, hasPerm, notify } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialBatchId = searchParams.get('batchId') ?? '';

  const canExport = isCentralAdmin || hasPerm('uploads:export');

  const [batches, setBatches] = useState<UploadBatchDto[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState(initialBatchId);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [importState, setImportState] = useState<ImportStatusDto | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  const [rows, setRows] = useState<UploadRowDto[]>([]);
  const [rowsTotal, setRowsTotal] = useState(0);
  const [rowsPage, setRowsPage] = useState(1);
  const [rowTab, setRowTab] = useState<'ALL' | RowValidationStatus>('ALL');
  const [rowsLoading, setRowsLoading] = useState(false);

  // Approval / Rejection modal (CENTRAL_ADMIN only)
  const [decisionModal, setDecisionModal] = useState<'APPROVED' | 'REJECTED' | null>(null);
  const [confirmRef, setConfirmRef] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState(false);

  // Execute modal (CENTRAL_ADMIN only)
  const [executeModalOpen, setExecuteModalOpen] = useState(false);
  const [executeConfirmRef, setExecuteConfirmRef] = useState('');
  const [executeError, setExecuteError] = useState<string | null>(null);
  const [executing, setExecuting] = useState(false);

  const loadBatches = useCallback(async () => {
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const res = await uploadsApi.listUploads({ page: 1, limit: 50 });
      setBatches(res.uploads);
      if (!selectedId && res.uploads.length > 0) {
        const nextId = initialBatchId && res.uploads.some((b) => b.id === initialBatchId)
          ? initialBatchId
          : res.uploads[0]!.id;
        setSelectedId(nextId);
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to load upload batches.');
      setBatches([]);
    } finally {
      setLoadingList(false);
    }
  }, [initialBatchId, selectedId]);

  const loadImportStatus = useCallback(async (batchId: string) => {
    if (!batchId) {
      setImportState(null);
      return;
    }
    setLoadingStatus(true);
    try {
      const st = await uploadsApi.getImportStatus(batchId);
      setImportState(st);
    } catch (err) {
      setImportState(null);
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to load import review status.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const loadRows = useCallback(async (batchId: string) => {
    if (!batchId) {
      setRows([]);
      setRowsTotal(0);
      return;
    }
    setRowsLoading(true);
    try {
      const res = await uploadsApi.listRows(batchId, {
        page: rowsPage,
        limit: 15,
        validationStatus: rowTab !== 'ALL' ? rowTab : undefined,
      });
      setRows(res.rows);
      setRowsTotal(res.meta.total ?? res.rows.length);
    } catch {
      setRows([]);
      setRowsTotal(0);
    } finally {
      setRowsLoading(false);
    }
  }, [rowTab, rowsPage]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    if (!selectedId) return;
    void loadImportStatus(selectedId);
    void loadRows(selectedId);
  }, [selectedId, loadImportStatus, loadRows]);

  const handleSelectBatch = (id: string) => {
    setSelectedId(id);
    setRowsPage(1);
    setRowTab('ALL');
    setSearchParams({ batchId: id });
  };

  const handlePreview = async () => {
    if (!selectedId) return;
    setPreviewing(true);
    setErrorMsg(null);
    try {
      const st = await uploadsApi.previewImport(selectedId);
      setImportState(st);
      notify(`Dry-run preview completed for ${st.uploadRef}: ${st.previewSummary?.eligibleCount ?? 0} eligible row(s).`);
      await loadRows(selectedId);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Import preview failed.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importState || !decisionModal) return;
    if (confirmRef.trim() !== importState.uploadRef) {
      setDecisionError(`Type "${importState.uploadRef}" exactly to confirm.`);
      return;
    }
    setSubmittingDecision(true);
    setDecisionError(null);
    try {
      const st = await uploadsApi.approveOrRejectImport(importState.uploadId, {
        decision: decisionModal,
        confirmUploadRef: confirmRef.trim(),
        reason: decisionReason.trim() || undefined,
      });
      setImportState(st);
      setDecisionModal(null);
      setConfirmRef('');
      setDecisionReason('');
      notify(`Batch ${st.uploadRef} import marked ${st.importStatus}.`);
    } catch (err) {
      setDecisionError(err instanceof ApiClientError ? err.message : 'Decision submission failed.');
    } finally {
      setSubmittingDecision(false);
    }
  };

  const handleExecuteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importState) return;
    if (executeConfirmRef.trim() !== importState.uploadRef) {
      setExecuteError(`Type "${importState.uploadRef}" exactly to confirm.`);
      return;
    }
    setExecuting(true);
    setExecuteError(null);
    try {
      const st = await uploadsApi.executeImport(importState.uploadId, {
        confirmUploadRef: executeConfirmRef.trim(),
      });
      setImportState(st);
      setExecuteModalOpen(false);
      setExecuteConfirmRef('');
      notify(`Import completed for ${st.uploadRef}: ${st.importStatus}.`);
      await loadRows(importState.uploadId);
    } catch (err) {
      setExecuteError(err instanceof ApiClientError ? err.message : 'Production import failed.');
    } finally {
      setExecuting(false);
    }
  };

  const preview = importState?.previewSummary ?? null;
  const isScanClean = importState?.scanStatus === 'CLEAN';
  const hasApprovedTarget = Boolean(importState?.targetCollection && !importState?.targetBlockedReason);
  const canApprove =
    isCentralAdmin &&
    importState?.importStatus === 'PREVIEWED' &&
    isScanClean &&
    hasApprovedTarget &&
    (preview?.eligibleCount ?? 0) > 0;
  const canReject =
    isCentralAdmin &&
    (importState?.importStatus === 'PREVIEWED' || importState?.importStatus === 'NOT_STARTED' || importState?.importStatus === 'APPROVED');
  const canExecute =
    isCentralAdmin &&
    importState?.importStatus === 'APPROVED' &&
    isScanClean &&
    hasApprovedTarget;

  return (
    <div>
      <PageHeader
        title="Data Review & Import Approval"
        subtitle="Phase 5 · Dry-run preflight, duplicate/conflict checks, antivirus scan gate & Central Admin import approval"
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status={errorMsg ? 'UNAVAILABLE' : 'LIVE'} />
            <Link to="/uploads" className="btn btn-sm">
              <ArrowLeft size={14} /> Back to Uploads
            </Link>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                void loadBatches();
                if (selectedId) {
                  void loadImportStatus(selectedId);
                  void loadRows(selectedId);
                }
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        }
      />

      {errorMsg && (
        <div style={{ marginBottom: 16 }}>
          <Notice variant="danger">{errorMsg}</Notice>
        </div>
      )}

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-header">
          <div>
            <h3 className="card-title">Select Upload Batch for Review</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
              Upload status, antivirus scan status, and import status are tracked independently
            </div>
          </div>
        </div>
        {loadingList ? (
          <SkeletonBlock rows={2} />
        ) : batches.length === 0 ? (
          <EmptyState
            title="No staged upload batches"
            description="Upload a CSV or XLSX file in Data Upload & Mgmt to review and preview it here."
          />
        ) : (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="select"
              style={{ minWidth: 320, flex: 1 }}
              aria-label="Select upload batch"
              value={selectedId}
              onChange={(e) => handleSelectBatch(e.target.value)}
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.uploadRef} — {b.fileName} ({b.entityType} · {b.status} · Import: {b.importStatus ?? 'NOT_STARTED'})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!selectedId || previewing || importState?.importStatus === 'IMPORTED'}
              onClick={() => void handlePreview()}
            >
              <Database size={14} /> {previewing ? 'Running Preview...' : 'Run Import Preview (Dry Run)'}
            </button>
          </div>
        )}
      </div>

      {loadingStatus ? (
        <SkeletonBlock rows={4} />
      ) : importState ? (
        <>
          <div className="kpi-grid cols-5" style={{ marginBottom: 18 }}>
            <KpiCard label="Total Rows" value={importState.summary.totalRows} meta="Staged records" icon={<Database size={18} />} />
            <KpiCard label="Valid Rows" value={importState.summary.validRows} meta="Passed upload rules" icon={<CheckCircle2 size={18} />} />
            <KpiCard label="Rejected Rows" value={importState.summary.rejectedRows} meta="Never imported" icon={<XCircle size={18} />} />
            <KpiCard label="Ignored Rows" value={importState.summary.ignoredRows ?? 0} meta="Blank / footer / notes" icon={<AlertTriangle size={18} />} />
            <KpiCard
              label="Eligible (Preview)"
              value={preview ? preview.eligibleCount : '—'}
              meta={preview ? `${preview.existingCount} exist · ${preview.conflictCount} conflict` : 'Run preview first'}
              icon={<ShieldCheck size={18} />}
            />
          </div>

          <div className="grid-2" style={{ marginBottom: 18 }}>
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Batch Identity &amp; Status Separation</h3>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>{importState.fileName}</div>
                </div>
                <code>{importState.uploadRef}</code>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <div><strong>Detected Entity Type:</strong> <Badge variant="info">{importState.entityType}</Badge></div>
                <div>
                  <strong>Target Collection:</strong>{' '}
                  {importState.targetCollection ? (
                    <code>{importState.targetCollection}</code>
                  ) : (
                    <Badge variant="warning">BLOCKED — UQ-06 PENDING</Badge>
                  )}
                </div>
                <div><strong>Uploaded By:</strong> <code>{importState.uploadedByLoginId}</code> (<Badge variant="neutral">{importState.uploadedByRole}</Badge>)</div>
                <div><strong>Target Jurisdiction:</strong> {importState.targetLabel ?? 'All Jurisdictions'}</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
                  <span>Upload: <Badge variant={statusVariant(importState.uploadStatus)}>{importState.uploadStatus}</Badge></span>
                  <span>Scan: <Badge variant={importState.scanStatus === 'CLEAN' ? 'success' : 'warning'}>{importState.scanStatus}</Badge></span>
                  <span>Import: <Badge variant={importBadgeVariant(importState.importStatus)}>{importState.importStatus}</Badge></span>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Approval &amp; Import Controls</h3>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                    Fail-closed governance: CENTRAL_ADMIN only · CLEAN scan required
                  </div>
                </div>
                <ShieldAlert size={18} style={{ color: 'var(--warning)' }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {!isScanClean && (
                  <Notice variant="warning">
                    Production import is <strong>BLOCKED</strong> because antivirus scan status is <code>{importState.scanStatus}</code>. ClamAV verification (<code>CLEAN</code>) is required before approval/import.
                  </Notice>
                )}
                {importState.targetBlockedReason && (
                  <Notice variant="warning">{importState.targetBlockedReason}</Notice>
                )}
                {preview && (
                  <div style={{ fontSize: 12.5, padding: '8px 10px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                    <strong>Last Preview:</strong> {preview.eligibleCount} eligible · {preview.existingCount} already existing · {preview.conflictCount} conflict · {preview.preflightRejectedCount} preflight rejected · {preview.rejectedExcludedCount} rejected excluded · {preview.ignoredExcludedCount} ignored excluded
                  </div>
                )}
                {importState.approval && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    <strong>Last Decision:</strong> <Badge variant={importBadgeVariant(importState.approval.decision)}>{importState.approval.decision}</Badge> by <code>{importState.approval.decidedByLoginId}</code> at {formatAuditTimestampDisplay(importState.approval.decidedAt).displayDateTime}
                    {importState.approval.reason ? ` — "${importState.approval.reason}"` : ''}
                  </div>
                )}
                {importState.importSummary && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    <strong>Import Result:</strong> {importState.importSummary.importedCount} imported · {importState.importSummary.skippedExistingCount} existing skipped · {importState.importSummary.conflictCount} conflicts · {importState.importSummary.failedCount} failed
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!canApprove}
                    title={!isCentralAdmin ? 'CENTRAL_ADMIN only' : !isScanClean ? 'Scan must be CLEAN' : undefined}
                    onClick={() => { setDecisionModal('APPROVED'); setConfirmRef(''); setDecisionReason(''); setDecisionError(null); }}
                  >
                    <CheckCircle2 size={14} /> Approve Import
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                    disabled={!canReject}
                    onClick={() => { setDecisionModal('REJECTED'); setConfirmRef(''); setDecisionReason(''); setDecisionError(null); }}
                  >
                    <XCircle size={14} /> Reject Import
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!canExecute}
                    onClick={() => { setExecuteModalOpen(true); setExecuteConfirmRef(''); setExecuteError(null); }}
                  >
                    <Play size={14} /> Execute Import
                  </button>
                </div>
                {!isCentralAdmin && (
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                    Read-only review mode: only a Central Administrator may approve, reject, or execute production imports.
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 className="card-title">Row-Level Review &amp; Preflight Outcomes</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                  REJECTED and IGNORED rows are strictly excluded from production import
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
                {canExport && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      void uploadsApi.exportRejectedRows(importState.uploadId, importState.uploadRef).catch((err) => {
                        notify(err instanceof Error ? err.message : 'Export failed.');
                      })
                    }
                  >
                    <Download size={14} /> Export Rejected (CSV)
                  </button>
                )}
              </div>
            </div>

            {rowsLoading ? (
              <SkeletonBlock rows={4} />
            ) : rows.length === 0 ? (
              <EmptyState title="No rows for selected tab" description="Choose another validation status tab." />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Row #</th>
                        <th>Key</th>
                        <th>Validation</th>
                        <th>Import Outcome</th>
                        <th>Details / Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id}>
                          <td>{r.rowNumber}</td>
                          <td><code>{r.keyIdentifier ?? r.rawData?.['Number']?.slice(0, 48) ?? '—'}</code></td>
                          <td><Badge variant={statusVariant(r.validationStatus)}>{r.validationStatus}</Badge></td>
                          <td><Badge variant={importBadgeVariant(r.importOutcome)}>{r.importOutcome ?? 'PENDING'}</Badge></td>
                          <td style={{ fontSize: 12.5 }}>
                            {r.importReason && <div><strong>Preflight:</strong> {r.importReason}</div>}
                            {r.validationStatus === 'IGNORED' && (
                              <div><strong>IGNORED:</strong> {r.ignoreReason ?? 'Non-business row'}</div>
                            )}
                            {r.errors.map((e, i) => (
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
        </>
      ) : null}

      <Modal
        open={Boolean(decisionModal)}
        onClose={() => !submittingDecision && setDecisionModal(null)}
        title={decisionModal === 'APPROVED' ? 'Approve Production Import' : 'Reject Production Import'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDecisionModal(null)} disabled={submittingDecision}>Cancel</button>
            <button type="submit" form="import-decision-form" className="btn btn-primary" disabled={submittingDecision}>
              {submittingDecision ? 'Saving...' : decisionModal === 'APPROVED' ? 'Confirm Approval' : 'Confirm Rejection'}
            </button>
          </>
        }
      >
        {importState && (
          <form id="import-decision-form" onSubmit={(e) => void handleDecisionSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {decisionError && <Notice variant="danger">{decisionError}</Notice>}
            <Notice variant={decisionModal === 'APPROVED' ? 'info' : 'warning'}>
              Batch: <code>{importState.uploadRef}</code> · Target: <code>{importState.targetCollection ?? 'UNAPPROVED'}</code> · Eligible: <strong>{preview?.eligibleCount ?? 0}</strong>
            </Notice>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Type <code>{importState.uploadRef}</code> to confirm</span>
              <input className="input" value={confirmRef} onChange={(e) => setConfirmRef(e.target.value)} disabled={submittingDecision} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Reason / reviewer note (optional)</span>
              <input className="input" value={decisionReason} onChange={(e) => setDecisionReason(e.target.value)} disabled={submittingDecision} />
            </label>
          </form>
        )}
      </Modal>

      <Modal
        open={executeModalOpen}
        onClose={() => !executing && setExecuteModalOpen(false)}
        title="Execute Production Import"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setExecuteModalOpen(false)} disabled={executing}>Cancel</button>
            <button type="submit" form="import-execute-form" className="btn btn-primary" disabled={executing}>
              {executing ? 'Importing...' : 'Execute Import'}
            </button>
          </>
        }
      >
        {importState && (
          <form id="import-execute-form" onSubmit={(e) => void handleExecuteSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {executeError && <Notice variant="danger">{executeError}</Notice>}
            <Notice variant="warning">
              Inserts eligible rows into <code>{importState.targetCollection}</code> using a transaction. Existing records will never be overwritten.
            </Notice>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Type <code>{importState.uploadRef}</code> to confirm</span>
              <input className="input" value={executeConfirmRef} onChange={(e) => setExecuteConfirmRef(e.target.value)} disabled={executing} />
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};
