import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  Upload,
  Download,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  Layers,
  ShieldAlert,
  FileCheck2,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_DISTRICTS, DEMO_PACS, DEMO_SOCIETIES, DEMO_UPLOAD_ROWS } from '../../data/demoData';
import { AppError, DemoUpload, DemoUploadAttachment, DemoUploadRow, ScopedResource } from '../../types';
import {
  Badge,
  ChartCard,
  DemoDataBanner,
  DetailDrawer,
  EmptyState,
  FieldError,
  KpiCard,
  Modal,
  Notice,
  PageHeader,
  PaginationBar,
  PendingTag,
  SkeletonBlock,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import {
  createLockedScanError,
  createNetworkOfflineError,
  extractFieldErrors,
  isNetworkError,
} from '../../utils/errorHandler';
import { ForbiddenPage, NotFoundPage } from '../system/SystemStatePages';
import { filterRecordsByScope, normalizeOrgName } from '../../utils/rbac';

function mapUploadToResource(u: DemoUpload): ScopedResource {
  const normJur = normalizeOrgName(u.jurisdiction);
  const pacsMatch = DEMO_PACS.find(
    (p) => normalizeOrgName(p.name) === normJur || normalizeOrgName(p.code) === normJur,
  );
  if (pacsMatch) {
    return {
      module: 'uploads',
      district: pacsMatch.district,
      society: pacsMatch.society,
      pacs: pacsMatch.name,
      pacsCode: pacsMatch.code,
      jurisdiction: u.jurisdiction,
    };
  }
  const socMatch = DEMO_SOCIETIES.find(
    (s) => normalizeOrgName(s.name) === normJur || normalizeOrgName(s.code) === normJur,
  );
  if (socMatch) {
    return {
      module: 'uploads',
      district: socMatch.district,
      society: socMatch.name,
      jurisdiction: u.jurisdiction,
    };
  }
  return {
    module: 'uploads',
    district: u.jurisdiction,
    jurisdiction: u.jurisdiction,
  };
}

function mapUploadRowToResource(r: DemoUploadRow): ScopedResource {
  const normRef = normalizeOrgName(r.entityRef);
  const pacsMatch = DEMO_PACS.find(
    (p) => normalizeOrgName(p.code) === normRef || normalizeOrgName(p.name) === normRef,
  );
  return {
    module: 'uploads',
    district: pacsMatch?.district || r.district,
    society: pacsMatch?.society,
    pacs: pacsMatch?.name,
    pacsCode: pacsMatch?.code || r.entityRef,
  };
}

const ROW_TAB_BY_PIE: Record<string, string> = {
  Success: 'IMPORTED',
  Rejected: 'REJECTED',
  Duplicates: 'DUPLICATE',
  Failed: 'FAILED',
};

type BatchSortKey = 'ref' | 'fileName' | 'jurisdiction' | 'totalRows' | 'successRows' | 'rejectedRows' | 'duplicateRows' | 'status';
type RowSortKey = 'rowNumber' | 'entityRef' | 'district' | 'status';

export const UploadsPage: React.FC = () => {
  const {
    uploads,
    setUploads,
    hasPerm,
    notify,
    session,
    recordAuditDemo,
    setActiveError,
    effectiveScope,
    roleKey,
    role,
    canAccessRecord,
  } = useApp();
  const ct = useChartTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get('record')?.trim() || '';
  const loggedBlockedRef = useRef<string>('');

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const scopedUploads = useMemo(
    () => filterRecordsByScope(scopeSubject, uploads, mapUploadToResource),
    [scopeSubject, uploads],
  );

  const scopedUploadRows = useMemo(
    () => filterRecordsByScope(scopeSubject, DEMO_UPLOAD_ROWS, mapUploadRowToResource),
    [scopeSubject],
  );

  const scopedJurisdictionOptions = useMemo(() => {
    const districtNames = DEMO_DISTRICTS.map((d) => d.name.replace(' (Demo)', ''));
    const matchingDistricts = filterRecordsByScope(scopeSubject, districtNames, (dist) => ({
      module: 'uploads',
      district: dist,
      jurisdiction: dist,
    }));
    if (effectiveScope.type === 'PACS' && effectiveScope.pacs) {
      return [effectiveScope.pacs];
    }
    if (effectiveScope.type === 'SOCIETY' && effectiveScope.society) {
      return [effectiveScope.society, ...matchingDistricts];
    }
    return matchingDistricts.length > 0 ? matchingDistricts : [effectiveScope.pacs || effectiveScope.district || 'Eastport'];
  }, [effectiveScope.district, effectiveScope.pacs, effectiveScope.society, effectiveScope.type, scopeSubject]);

  const [viewState, setViewState] = useState<'normal' | 'loading' | 'empty' | 'error'>('normal');
  const [selectedId, setSelectedId] = useState<string>(scopedUploads[0]?.id ?? '');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [batchSortKey, setBatchSortKey] = useState<BatchSortKey>('ref');
  const [batchSortDir, setBatchSortDir] = useState<'asc' | 'desc'>('desc');
  const [historyPage, setHistoryPage] = useState(1);
  const historyPageSize = 5;

  const [rowFilter, setRowFilter] = useState('ALL');
  const [rowSearch, setRowSearch] = useState('');
  const [rowSortKey, setRowSortKey] = useState<RowSortKey>('rowNumber');
  const [rowSortDir, setRowSortDir] = useState<'asc' | 'desc'>('asc');
  const [rowPage, setRowPage] = useState(1);
  const rowPageSize = 5;

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    entityType: 'PACS Activity Data [Template UQ-06]',
    jurisdiction: scopedJurisdictionOptions[0] || 'Eastport',
    fileName: '',
  });
  const [uploadErrors, setUploadErrors] = useState<Record<string, string>>({});
  const [offlineCheckError, setOfflineCheckError] = useState<AppError | null>(null);

  const [reuploadOpen, setReuploadOpen] = useState(false);
  const [reuploadForm, setReuploadForm] = useState({ fileName: '', notes: '' });
  const [reuploadErrors, setReuploadErrors] = useState<Record<string, string>>({});

  const [lockedPreviewErr, setLockedPreviewErr] = useState<AppError | null>(null);

  const matchedRecord = useMemo(() => {
    if (!recordParam) return null;
    const q = recordParam.toLowerCase();
    return uploads.find((u) => u.id.toLowerCase() === q || u.ref.toLowerCase() === q) ?? null;
  }, [recordParam, uploads]);

  const isRecordAuthorized = useMemo(() => {
    if (!matchedRecord) return true;
    return canAccessRecord(mapUploadToResource(matchedRecord));
  }, [canAccessRecord, matchedRecord]);

  useEffect(() => {
    if (recordParam && matchedRecord && !isRecordAuthorized && session) {
      const dedupKey = `${recordParam}:${session.loginId}:${session.sessionRef ?? ''}`;
      if (loggedBlockedRef.current !== dedupKey) {
        loggedBlockedRef.current = dedupKey;
        recordAuditDemo({
          actor: session.fullName,
          actorUserId: session.loginId,
          loginId: session.loginId,
          role: session.roleKey,
          eventType: 'ACCESS_DENIED',
          module: 'Data Upload',
          action: 'DEMO_UNAUTHORIZED_RECORD',
          recordRef: matchedRecord.ref,
          outcome: 'DENIED',
          sessionRef: session.sessionRef,
          previousValue: 'authorized_only',
          updatedValue: '403_CROSS_SCOPE_BLOCKED',
        });
      }
    }
  }, [isRecordAuthorized, matchedRecord, recordAuditDemo, recordParam, session]);

  useEffect(() => {
    if (matchedRecord && isRecordAuthorized) {
      setSelectedId(matchedRecord.id);
      setLockedPreviewErr(null);
      setDrawerOpen(true);
    } else if (recordParam && !isRecordAuthorized) {
      setDrawerOpen(false);
    }
  }, [isRecordAuthorized, matchedRecord, recordParam]);

  const selected: DemoUpload | null = useMemo(
    () => scopedUploads.find((u) => u.id === selectedId) ?? scopedUploads[0] ?? null,
    [scopedUploads, selectedId],
  );

  const totals = useMemo(
    () => ({
      completed: scopedUploads.filter((u) => u.status === 'COMPLETED').length,
      partial: scopedUploads.filter((u) => u.status === 'PARTIAL').length,
      failed: scopedUploads.filter((u) => u.status === 'FAILED').length,
      successRows: scopedUploads.reduce((s, u) => s + u.successRows, 0),
      rejectedRows: scopedUploads.reduce((s, u) => s + u.rejectedRows, 0),
      duplicateRows: scopedUploads.reduce((s, u) => s + u.duplicateRows, 0),
      failedRows: scopedUploads.reduce((s, u) => s + u.failedRows, 0),
    }),
    [scopedUploads],
  );

  const entityTypes = useMemo(() => Array.from(new Set(scopedUploads.map((u) => u.entityType))), [scopedUploads]);

  const batchChart = useMemo(
    () =>
      scopedUploads.map((u) => ({
        id: u.id,
        ref: u.ref.replace('UPL-2026-', '#'),
        success: u.successRows,
        rejected: u.rejectedRows,
        duplicate: u.duplicateRows,
        failed: u.failedRows,
      })),
    [scopedUploads],
  );

  const breakdownPie = useMemo(
    () =>
      [
        { name: 'Success', value: totals.successRows, color: ct.emerald },
        { name: 'Rejected', value: totals.rejectedRows, color: ct.warning },
        { name: 'Duplicates', value: totals.duplicateRows, color: ct.primary },
        { name: 'Failed', value: totals.failedRows, color: ct.danger },
      ].filter((d) => d.value > 0),
    [totals, ct],
  );

  const visibleUploads = useMemo(() => {
    const filtered = scopedUploads.filter((u) => {
      const q = search.trim().toLowerCase();
      const matchText = !q || `${u.ref} ${u.fileName} ${u.entityType} ${u.uploadedBy} ${u.jurisdiction}`.toLowerCase().includes(q);
      const matchStatus = batchFilter === 'ALL' || u.status === batchFilter;
      const matchEntity = entityFilter === 'ALL' || u.entityType === entityFilter;
      return matchText && matchStatus && matchEntity;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (batchSortKey === 'totalRows' || batchSortKey === 'successRows' || batchSortKey === 'rejectedRows' || batchSortKey === 'duplicateRows') {
        cmp = a[batchSortKey] - b[batchSortKey];
      } else {
        cmp = String(a[batchSortKey]).localeCompare(String(b[batchSortKey]));
      }
      return batchSortDir === 'asc' ? cmp : -cmp;
    });
  }, [scopedUploads, search, batchFilter, entityFilter, batchSortKey, batchSortDir]);

  const pagedUploads = visibleUploads.slice((historyPage - 1) * historyPageSize, historyPage * historyPageSize);

  const filteredRows = useMemo(() => {
    const base = scopedUploadRows.filter((r) => {
      const matchStatus = rowFilter === 'ALL' || r.status === rowFilter;
      const q = rowSearch.trim().toLowerCase();
      const matchText = !q || `${r.rowNumber} ${r.entityRef} ${r.district} ${r.errors.join(' ')}`.toLowerCase().includes(q);
      return matchStatus && matchText;
    });

    return [...base].sort((a, b) => {
      let cmp = 0;
      if (rowSortKey === 'rowNumber') {
        cmp = a.rowNumber - b.rowNumber;
      } else {
        cmp = String(a[rowSortKey]).localeCompare(String(b[rowSortKey]));
      }
      return rowSortDir === 'asc' ? cmp : -cmp;
    });
  }, [scopedUploadRows, rowFilter, rowSearch, rowSortKey, rowSortDir]);

  const pagedRows = filteredRows.slice((rowPage - 1) * rowPageSize, rowPage * rowPageSize);

  const handleBatchSort = (key: string) => {
    const typed = key as BatchSortKey;
    if (batchSortKey === typed) {
      setBatchSortDir((p) => (p === 'asc' ? 'desc' : 'asc'));
    } else {
      setBatchSortKey(typed);
      setBatchSortDir('asc');
    }
    setHistoryPage(1);
  };

  const handleRowSort = (key: string) => {
    const typed = key as RowSortKey;
    if (rowSortKey === typed) {
      setRowSortDir((p) => (p === 'asc' ? 'desc' : 'asc'));
    } else {
      setRowSortKey(typed);
      setRowSortDir('asc');
    }
    setRowPage(1);
  };

  const resetBatchFilters = () => {
    setSearch('');
    setBatchFilter('ALL');
    setEntityFilter('ALL');
    setHistoryPage(1);
  };

  const inspectBatch = (id: string) => {
    setSelectedId(id);
    setLockedPreviewErr(null);
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    if (recordParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('record');
      setSearchParams(next, { replace: true });
    }
  };

  if (recordParam && !matchedRecord) {
    return <NotFoundPage recordRef={recordParam} moduleLabel="Data Upload & Management" moduleListPath="/uploads" />;
  }
  if (recordParam && matchedRecord && !isRecordAuthorized) {
    return <ForbiddenPage />;
  }

  const handleExportCsv = () => {
    if (!selected) return;
    const exportRows = scopedUploadRows.filter((r) => r.status === 'REJECTED' || r.status === 'FAILED' || r.status === 'DUPLICATE');
    const safeCell = (val: string | number) => {
      const s = String(val);
      const neutralized = /^[=+\-@]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const csv = [
      ['RowNumber', 'EntityRef', 'District', 'Status', 'Errors'].join(','),
      ...exportRows.map((r) => [r.rowNumber, r.entityRef, r.district, r.status, r.errors.join('; ')].map(safeCell).join(',')),
    ].join('\n');

    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${selected.ref.toLowerCase()}-corrections-demo.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      // ignore DOM download restrictions in headless environments
    }
    notify(`Simulated: Formula-safe CSV export generated for ${selected.ref}.`);
  };

  const handleSimulateUpload = () => {
    const errs: Record<string, string> = {};
    if (!uploadForm.entityType) errs.entityType = 'Select an entity template type.';
    if (!uploadForm.jurisdiction) errs.jurisdiction = 'Select a target district jurisdiction.';
    if (!uploadForm.fileName.trim()) {
      errs.fileName = 'Choose or enter a sample .xlsx / .xls / .csv filename before submitting.';
    } else if (!/\.(xlsx|xls|csv)$/i.test(uploadForm.fileName.trim())) {
      errs.fileName = 'Supported formats are .xlsx, .xls, and .csv only.';
    }

    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setUploadErrors(normalized);
      return;
    }

    const cleanName = uploadForm.fileName.trim();
    const newId = `up-${Date.now()}`;
    const newRef = `UPL-2026-00${42 + uploads.length}`;
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const created: DemoUpload = {
      id: newId,
      ref: newRef,
      fileName: cleanName,
      entityType: uploadForm.entityType,
      uploadedBy: session?.fullName || 'Current Demo User',
      jurisdiction: uploadForm.jurisdiction,
      uploadedAt: nowStr,
      status: 'PARTIAL',
      totalRows: 50,
      successRows: 44,
      rejectedRows: 4,
      duplicateRows: 2,
      failedRows: 0,
      attachments: [
        { id: `att-${Date.now()}`, fileName: cleanName, sizeLabel: '214 KB', scanStatus: 'PENDING' },
      ],
    };

    setUploads((prev) => [created, ...prev]);
    setSelectedId(newId);
    setDrawerOpen(true);
    setOfflineCheckError(null);
    setUploadErrors({});
    setUploadOpen(false);
    setUploadForm({ ...uploadForm, fileName: '' });
    recordAuditDemo({
      actor: session?.fullName || 'Demo User',
      role: session?.roleKey || 'DISTRICT_USER',
      module: 'Data Upload',
      action: 'UPLOAD_SIMULATED',
      recordRef: newRef,
      outcome: 'SUCCESS',
      previousValue: 'none',
      updatedValue: `${cleanName} (scanStatus=PENDING)`,
    });
    notify(`Simulated: ${newRef} queued for validation & antivirus scan (scanStatus: PENDING).`);
  };

  const handleSimulateOfflineUpload = () => {
    const netErr = createNetworkOfflineError('/uploads');
    setOfflineCheckError(netErr);
    recordAuditDemo({
      actor: session?.fullName || 'Demo User',
      role: session?.roleKey || 'DISTRICT_USER',
      module: 'Data Upload',
      action: 'UPLOAD_NETWORK_ERROR_SIM',
      recordRef: uploadForm.fileName.trim() || 'offline-check',
      outcome: 'FAILED',
      previousValue: 'online',
      updatedValue: 'NETWORK_ERROR (statusCode=0)',
    });
  };

  const handleReuploadSubmit = () => {
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (!reuploadForm.fileName.trim()) {
      errs.fileName = 'Provide the corrected file name (e.g. corrected_rows.csv).';
    }
    if (reuploadForm.notes.trim().length < 5) {
      errs.notes = 'Enter a brief correction summary (minimum 5 characters).';
    }

    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setReuploadErrors(normalized);
      return;
    }

    setUploads((prev) =>
      prev.map((u) =>
        u.id === selected.id
          ? {
              ...u,
              status: 'COMPLETED',
              successRows: u.totalRows,
              rejectedRows: 0,
              duplicateRows: 0,
              failedRows: 0,
            }
          : u,
      ),
    );
    setReuploadOpen(false);
    setReuploadForm({ fileName: '', notes: '' });
    setReuploadErrors({});
    notify(`Simulated: Corrected rows re-uploaded for ${selected.ref}; batch reconciled.`);
  };

  const handleAttachmentAction = (att: DemoUploadAttachment) => {
    if (att.scanStatus === 'CLEAN') {
      setLockedPreviewErr(null);
      notify(`Simulated safe download started for ${att.fileName} (scanStatus: CLEAN).`);
      return;
    }
    const err = createLockedScanError(att.fileName, att.scanStatus);
    setLockedPreviewErr(err);
  };

  const handleCycleScanStatus = (fileName: string) => {
    if (!selected || !selected.attachments) return;
    const currentAtt = selected.attachments.find((a) => a.fileName === fileName);
    const nextStatus: 'PENDING' | 'SCANNING' | 'CLEAN' =
      currentAtt?.scanStatus === 'PENDING' ? 'SCANNING' : 'CLEAN';
    const scannedAt = nextStatus === 'CLEAN' ? new Date().toISOString().replace('T', ' ').slice(0, 16) : undefined;

    setUploads((prev) =>
      prev.map((u) => {
        if (u.id !== selected.id || !u.attachments) return u;
        return {
          ...u,
          attachments: u.attachments.map((att) =>
            att.fileName === fileName ? { ...att, scanStatus: nextStatus, scannedAt } : att,
          ),
        };
      }),
    );
    if (nextStatus === 'CLEAN') {
      setLockedPreviewErr(null);
      notify(`Security scan finished: ${fileName} is CLEAN and ready for download.`);
    } else {
      setLockedPreviewErr(createLockedScanError(fileName, nextStatus));
      notify(`Security scan in progress (${nextStatus}) for ${fileName}...`);
    }
  };

  return (
    <>
      <PageHeader
        title="Batch Pipeline & Validation Workbench"
        subtitle="FR-001–FR-008 · Excel/CSV validation, duplicate detection, 423 scan locks & row-level correction"
        actions={
          <div className="quick-actions">
            <DemoDataBanner />
            <div style={{ display: 'inline-flex', gap: 4, border: '1px solid var(--border)', borderRadius: 6, padding: 2, background: 'var(--surface-alt)' }} role="group" aria-label="View state">
              {(['normal', 'loading', 'empty', 'error'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`btn btn-sm ${viewState === st ? 'btn-primary' : ''}`}
                  style={{ minHeight: 26, padding: '2px 8px', fontSize: 11.5 }}
                  onClick={() => setViewState(st)}
                >
                  {st.charAt(0).toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn"
              onClick={handleSimulateOfflineUpload}
              title="Test NETWORK_ERROR (statusCode: 0) offline handling"
            >
              <WifiOff size={15} /> Test Offline (0)
            </button>
            {hasPerm('uploads:upload') && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setUploadErrors({});
                  setOfflineCheckError(null);
                  setUploadOpen(true);
                }}
              >
                <Upload size={15} /> New Upload (Demo)
              </button>
            )}
          </div>
        }
      />

      <Notice variant="info">
        Official Excel/CSV column templates and duplicate-matching keys are provisional <PendingTag label="PENDING APPROVAL — UQ-06" />. No real files are uploaded or stored in this prototype.
      </Notice>

      {offlineCheckError && isNetworkError(offlineCheckError) && (
        <Notice variant="warning">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>Connectivity Issue (STATUS 0 · {offlineCheckError.code}):</strong> {offlineCheckError.userMessage}{' '}
              <span>(No HTTP 500 correlation ID — distinct offline retry state.)</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setOfflineCheckError(null);
                  notify('Network connectivity check succeeded. Ready to upload.');
                }}
              >
                <RefreshCw size={13} /> Retry Upload
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setOfflineCheckError(null)}>
                Dismiss
              </button>
            </div>
          </div>
        </Notice>
      )}

      {viewState === 'loading' && (
        <>
          <div className="kpi-grid cols-5">
            {[1, 2, 3, 4, 5].map((i) => <div key={i} className="card"><SkeletonBlock rows={2} /></div>)}
          </div>
          <div className="card"><SkeletonBlock rows={6} /></div>
        </>
      )}

      {viewState === 'empty' && (
        <div className="card">
          <EmptyState
            title="No upload batches recorded in this jurisdiction"
            description="Upload an Excel/CSV batch to start automated row validation and duplicate checks."
            action={<button type="button" className="btn btn-primary" onClick={() => setViewState('normal')}>Restore Demo Batches</button>}
          />
        </div>
      )}

      {viewState === 'error' && (
        <Notice variant="danger">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>Upload pipeline service unreachable (DEMO ERROR STATE).</strong> Request ID: <code>req-upl-demo-500</code>.
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setViewState('normal')}>Retry</button>
          </div>
        </Notice>
      )}

      {viewState === 'normal' && (
        <>
          {/* Click-to-Filter KPIs */}
          <div className="kpi-grid cols-5">
            <KpiCard
              label="Total Batches"
              value={scopedUploads.length}
              meta="In active scope"
              icon={<Layers size={18} />}
              accent={ct.teal}
              active={batchFilter === 'ALL'}
              onClick={() => { setBatchFilter('ALL'); setHistoryPage(1); }}
            />
            <KpiCard
              label="Completed"
              value={totals.completed}
              meta="Clean batches"
              icon={<CheckCircle2 size={18} />}
              accent={ct.emerald}
              active={batchFilter === 'COMPLETED'}
              onClick={() => { setBatchFilter('COMPLETED'); setHistoryPage(1); }}
            />
            <KpiCard
              label="Partial"
              value={totals.partial}
              meta="Needs correction"
              icon={<AlertTriangle size={18} />}
              accent={ct.warning}
              active={batchFilter === 'PARTIAL'}
              onClick={() => { setBatchFilter('PARTIAL'); setHistoryPage(1); }}
            />
            <KpiCard
              label="Failed"
              value={totals.failed}
              meta="Click to filter"
              icon={<XCircle size={18} />}
              accent={ct.danger}
              active={batchFilter === 'FAILED'}
              onClick={() => { setBatchFilter('FAILED'); setHistoryPage(1); }}
            />
            <KpiCard
              label="Duplicate / Rejected"
              value={totals.duplicateRows + totals.rejectedRows}
              meta={`${totals.duplicateRows} dup · ${totals.rejectedRows} rejected`}
              icon={<Copy size={18} />}
              accent={ct.primary}
            />
          </div>

          {/* Analytics Row */}
          <div className="grid-2">
            <ChartCard title="Batch Validation Outcome" subtitle="Click a batch bar to open its validation drawer">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={batchChart}
                  onClick={(state) => {
                    if (state && state.activePayload && state.activePayload[0]) {
                      const id = (state.activePayload[0].payload as { id?: string }).id;
                      if (id) inspectBatch(id);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="ref" tick={{ fill: ct.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="success" stackId="a" name="Success" fill={ct.emerald} isAnimationActive />
                  <Bar dataKey="rejected" stackId="a" name="Rejected" fill={ct.warning} isAnimationActive />
                  <Bar dataKey="duplicate" stackId="a" name="Duplicates" fill={ct.primary} isAnimationActive />
                  <Bar dataKey="failed" stackId="a" name="Failed" fill={ct.danger} radius={[4, 4, 0, 0]} isAnimationActive />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Overall Row Quality Breakdown" subtitle="Click slice to inspect matching row status">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={breakdownPie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={84}
                    paddingAngle={3}
                    onClick={(d) => {
                      const targetTab = ROW_TAB_BY_PIE[d.name];
                      if (targetTab) {
                        setRowFilter(targetTab);
                        setRowPage(1);
                        if (selected) setDrawerOpen(true);
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                    isAnimationActive
                  >
                    {breakdownPie.map((e) => (
                      <Cell key={e.name} fill={e.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Upload History Card */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Upload History ({visibleUploads.length})</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Click Inspect to open row-level validation &amp; HTTP 423 scan-gate drawer
                </div>
              </div>
              <div className="filter-bar">
                <input
                  className="input"
                  placeholder="Search ref, filename, uploader..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setHistoryPage(1); }}
                  style={{ minWidth: 200 }}
                />
                <select
                  className="select"
                  value={batchFilter}
                  onChange={(e) => { setBatchFilter(e.target.value); setHistoryPage(1); }}
                  aria-label="Filter batches by status"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="PARTIAL">Partial</option>
                  <option value="FAILED">Failed</option>
                  <option value="VALIDATING">Validating</option>
                </select>
                <select
                  className="select"
                  value={entityFilter}
                  onChange={(e) => { setEntityFilter(e.target.value); setHistoryPage(1); }}
                  aria-label="Filter batches by entity type"
                >
                  <option value="ALL">All Entity Types</option>
                  {entityTypes.map((et) => <option key={et} value={et}>{et}</option>)}
                </select>
                {(search || batchFilter !== 'ALL' || entityFilter !== 'ALL') && (
                  <button type="button" className="btn btn-sm" onClick={resetBatchFilters}>Clear</button>
                )}
              </div>
            </div>

            {pagedUploads.length === 0 ? (
              <EmptyState
                title="No upload batches match your filters"
                description="Reset search, status, or entity type filters."
                action={<button type="button" className="btn btn-sm" onClick={resetBatchFilters}>Clear Filters</button>}
              />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Ref" sortKey="ref" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <SortableTh label="File Name" sortKey="fileName" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <th>Entity</th>
                        <SortableTh label="Jurisdiction" sortKey="jurisdiction" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <SortableTh label="Total" sortKey="totalRows" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <SortableTh label="Imported" sortKey="successRows" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <SortableTh label="Rejected" sortKey="rejectedRows" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <SortableTh label="Dup" sortKey="duplicateRows" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <SortableTh label="Status" sortKey="status" activeKey={batchSortKey} sortDir={batchSortDir} onSort={handleBatchSort} />
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedUploads.map((u) => (
                        <tr key={u.id}>
                          <td><strong>{u.ref}</strong></td>
                          <td>{u.fileName}</td>
                          <td>{u.entityType}</td>
                          <td>{u.jurisdiction}</td>
                          <td>{u.totalRows}</td>
                          <td>{u.successRows}</td>
                          <td>{u.rejectedRows}</td>
                          <td>{u.duplicateRows}</td>
                          <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                          <td>
                            <button
                              type="button"
                              className={`btn btn-sm ${selected?.id === u.id && drawerOpen ? 'btn-primary' : ''}`}
                              onClick={() => inspectBatch(u.id)}
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-cards">
                  {pagedUploads.map((u) => (
                    <div className="mobile-data-card" key={u.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <strong>{u.ref}</strong>
                        <Badge variant={statusVariant(u.status)}>{u.status}</Badge>
                      </div>
                      <div>{u.fileName}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {u.entityType} · {u.jurisdiction}
                      </div>
                      <div style={{ fontSize: 12 }}>
                        Total {u.totalRows} · OK {u.successRows} · Rej {u.rejectedRows} · Dup {u.duplicateRows}
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => inspectBatch(u.id)}
                      >
                        Inspect Batch
                      </button>
                    </div>
                  ))}
                </div>

                <PaginationBar page={historyPage} pageSize={historyPageSize} total={visibleUploads.length} onPageChange={setHistoryPage} />
              </>
            )}
          </div>

          {/* Inline Row-Level Validation Inspector Summary */}
          {selected && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Row-Level Validation Inspector — {selected.ref}</h3>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                    {selected.fileName} · Uploaded by {selected.uploadedBy} ({selected.uploadedAt})
                  </div>
                </div>
                <div className="quick-actions">
                  <button type="button" className="btn btn-sm" onClick={() => setDrawerOpen(true)}>
                    Open Batch Drawer
                  </button>
                  <button type="button" className="btn btn-sm" onClick={handleExportCsv}>
                    <Download size={13} /> Export Rejected CSV
                  </button>
                  {hasPerm('uploads:reupload') && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setReuploadErrors({});
                        setReuploadOpen(true);
                      }}
                    >
                      <RotateCcw size={13} /> Re-upload Corrected
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                <div className="tabs" style={{ marginBottom: 0 }}>
                  {['ALL', 'IMPORTED', 'REJECTED', 'DUPLICATE', 'FAILED', 'VALID'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`tab-btn ${rowFilter === st ? 'active' : ''}`}
                      onClick={() => { setRowFilter(st); setRowPage(1); }}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <input
                  className="input"
                  placeholder="Search row #, entity ref, error..."
                  value={rowSearch}
                  onChange={(e) => { setRowSearch(e.target.value); setRowPage(1); }}
                  style={{ minWidth: 200 }}
                />
              </div>

              {pagedRows.length === 0 ? (
                <EmptyState title="No validation rows match this tab/search" />
              ) : (
                <>
                  <div className="desktop-table-wrap table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <SortableTh label="Row #" sortKey="rowNumber" activeKey={rowSortKey} sortDir={rowSortDir} onSort={handleRowSort} />
                          <SortableTh label="Entity Ref" sortKey="entityRef" activeKey={rowSortKey} sortDir={rowSortDir} onSort={handleRowSort} />
                          <SortableTh label="District" sortKey="district" activeKey={rowSortKey} sortDir={rowSortDir} onSort={handleRowSort} />
                          <SortableTh label="Status" sortKey="status" activeKey={rowSortKey} sortDir={rowSortDir} onSort={handleRowSort} />
                          <th>Validation Errors</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedRows.map((r) => (
                          <tr key={r.rowNumber}>
                            <td>{r.rowNumber}</td>
                            <td><strong>{r.entityRef}</strong></td>
                            <td>{r.district}</td>
                            <td><Badge variant={statusVariant(r.status)}>{r.status}</Badge></td>
                            <td>{r.errors.length ? r.errors.join('; ') : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mobile-cards">
                    {pagedRows.map((r) => (
                      <div className="mobile-data-card" key={r.rowNumber}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                          <strong>Row #{r.rowNumber} · {r.entityRef}</strong>
                          <Badge variant={statusVariant(r.status)}>{r.status}</Badge>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.district}</div>
                        {r.errors.length > 0 && <div className="field-error">{r.errors.join('; ')}</div>}
                      </div>
                    ))}
                  </div>

                  <PaginationBar page={rowPage} pageSize={rowPageSize} total={filteredRows.length} onPageChange={setRowPage} />
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* Batch Detail & 423 Scan-Pending Slide-Over Drawer */}
      <DetailDrawer
        open={drawerOpen && Boolean(selected)}
        onClose={closeDrawer}
        wide
        title={selected ? `${selected.ref} — Batch Inspector` : ''}
        subtitle={selected ? `${selected.fileName} · ${selected.jurisdiction}` : undefined}
        badge={selected ? <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge> : undefined}
        footer={
          selected ? (
            <>
              <DemoDataBanner label="423 SCAN GATE ENABLED" />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm" onClick={handleExportCsv}>
                  <Download size={13} /> Export Rejected CSV
                </button>
                {hasPerm('uploads:reupload') && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      setReuploadErrors({});
                      setReuploadOpen(true);
                    }}
                  >
                    <RotateCcw size={13} /> Re-upload Corrected
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={closeDrawer}>Close</button>
              </div>
            </>
          ) : undefined
        }
      >
        {selected && (
          <>
            <div className="form-grid">
              <div><div className="form-label">Entity Template</div><div>{selected.entityType}</div></div>
              <div><div className="form-label">Uploaded By</div><div>{selected.uploadedBy} · {selected.uploadedAt}</div></div>
              <div><div className="form-label">Total / Imported</div><div>{selected.totalRows} total · <strong>{selected.successRows}</strong> imported</div></div>
              <div><div className="form-label">Rejected / Dup / Failed</div><div>{selected.rejectedRows} rej · {selected.duplicateRows} dup · {selected.failedRows} failed</div></div>
            </div>

            {selected.attachments && selected.attachments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-soft)' }}>
                  Attachments &amp; Antivirus Scan Gate (HTTP 423)
                </div>
                {selected.attachments.map((att) => (
                  <div
                    key={att.id}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: '10px 12px',
                      background: 'var(--surface-alt)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{att.fileName}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {att.sizeLabel} · Scan: <Badge variant={statusVariant(att.scanStatus)}>{att.scanStatus}</Badge>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleAttachmentAction(att)}
                    >
                      {att.scanStatus === 'CLEAN' ? <FileCheck2 size={13} /> : <ShieldAlert size={13} />}
                      {att.scanStatus === 'CLEAN' ? 'Download' : 'Check / Download (423)'}
                    </button>
                  </div>
                ))}

                {lockedPreviewErr && (
                  <Notice variant="warning">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
                      <div>
                        <strong>HTTP 423 · LOCKED / SCAN PENDING ({lockedPreviewErr.details?.scanStatus}):</strong>{' '}
                        <code>{lockedPreviewErr.details?.recordRef}</code> is queued for routine antivirus inspection. Downloads stay locked until <code>scanStatus</code> reaches <code>CLEAN</code>.
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => handleCycleScanStatus(String(lockedPreviewErr.details?.recordRef || ''))}
                        >
                          <RefreshCw size={13} /> Check Scan Status / Retry
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setActiveError(lockedPreviewErr);
                            navigate('/locked');
                          }}
                        >
                          Open Full 423 View
                        </button>
                      </div>
                    </div>
                  </Notice>
                )}
              </div>
            )}

            <div>
              <h4 style={{ margin: '6px 0 8px' }}>Row Validation Snapshot ({filteredRows.length} rows)</h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Row</th><th>Entity</th><th>Status</th><th>Errors</th></tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td>#{r.rowNumber}</td>
                        <td><strong>{r.entityRef}</strong></td>
                        <td><Badge variant={statusVariant(r.status)}>{r.status}</Badge></td>
                        <td>{r.errors.length ? r.errors.join('; ') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </DetailDrawer>

      {/* Upload Dropzone Modal with On-Submit FieldError Validation */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="New Excel / CSV Upload (Demo — UI-UPL-01)"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setUploadOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setUploadOpen(false);
                handleSimulateOfflineUpload();
              }}
            >
              <WifiOff size={14} /> Simulate Offline (0)
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSimulateUpload}>
              Simulate Upload
            </button>
          </>
        }
      >
        <div className="form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="up-entity">Entity Type *</label>
            <select
              id="up-entity"
              className={`select ${uploadErrors.entityType ? 'input-invalid' : ''}`}
              value={uploadForm.entityType}
              onChange={(e) => {
                setUploadForm({ ...uploadForm, entityType: e.target.value });
                if (uploadErrors.entityType) setUploadErrors((p) => ({ ...p, entityType: '' }));
              }}
            >
              <option value="PACS Activity Data [Template UQ-06]">PACS Activity Data [Template UQ-06]</option>
              <option value="Bank Status Import [Fallback UQ-08]">Bank Status Import [Fallback UQ-08]</option>
              <option value="Asset Register [Template UQ-06]">Asset Register [Template UQ-06]</option>
            </select>
            <FieldError error={uploadErrors.entityType} />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="up-dist">Jurisdiction District *</label>
            <select
              id="up-dist"
              className={`select ${uploadErrors.jurisdiction ? 'input-invalid' : ''}`}
              value={uploadForm.jurisdiction}
              onChange={(e) => {
                setUploadForm({ ...uploadForm, jurisdiction: e.target.value });
                if (uploadErrors.jurisdiction) setUploadErrors((p) => ({ ...p, jurisdiction: '' }));
              }}
            >
              {scopedJurisdictionOptions.map((j) => (
                <option key={j} value={j}>{j}</option>
              ))}
            </select>
            <FieldError error={uploadErrors.jurisdiction} />
          </div>

          <div className="form-field full">
            <label className="form-label" htmlFor="up-filename">Sample File Name (.xlsx / .xls / .csv) *</label>
            <input
              id="up-filename"
              className={`input ${uploadErrors.fileName ? 'input-invalid' : ''}`}
              placeholder="e.g. eastport_pacs_jan_demo.xlsx"
              value={uploadForm.fileName}
              onChange={(e) => {
                setUploadForm({ ...uploadForm, fileName: e.target.value });
                if (uploadErrors.fileName) setUploadErrors((p) => ({ ...p, fileName: '' }));
              }}
              aria-invalid={Boolean(uploadErrors.fileName)}
            />
            <FieldError error={uploadErrors.fileName} />
          </div>
        </div>

        <div
          style={{
            border: '2px dashed var(--border-strong)',
            borderRadius: 8,
            padding: 22,
            textAlign: 'center',
            color: 'var(--text-muted)',
            background: 'var(--surface-alt)',
          }}
        >
          <Upload size={24} />
          <div style={{ marginTop: 6, fontWeight: 600 }}>Demo Dropzone (.xlsx / .xls / .csv)</div>
          <div style={{ fontSize: 12 }}>
            Real file parsing &amp; storage are disabled in this review-only prototype.
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ marginTop: 10 }}
            onClick={() => {
              setUploadForm({ ...uploadForm, fileName: `${uploadForm.jurisdiction.toLowerCase()}_sample_batch.xlsx` });
              setUploadErrors((p) => ({ ...p, fileName: '' }));
            }}
          >
            Use Sample File
          </button>
        </div>
      </Modal>

      {/* Re-upload Correction Modal with On-Submit FieldError */}
      <Modal
        open={reuploadOpen}
        onClose={() => setReuploadOpen(false)}
        title={selected ? `Re-upload Corrected Rows — ${selected.ref} (UI-UPL-03)` : 'Re-upload Correction'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setReuploadOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleReuploadSubmit}>Submit Correction (Demo)</button>
          </>
        }
      >
        <Notice variant="info">
          Correct rejected or duplicate rows from <strong>{selected?.ref}</strong> without duplicating previously imported records.
        </Notice>
        <div className="form-field">
          <label className="form-label" htmlFor="ru-file">Corrected File Name *</label>
          <input
            id="ru-file"
            className={`input ${reuploadErrors.fileName ? 'input-invalid' : ''}`}
            placeholder="e.g. eastport_pacs_corrected.csv"
            value={reuploadForm.fileName}
            onChange={(e) => {
              setReuploadForm({ ...reuploadForm, fileName: e.target.value });
              if (reuploadErrors.fileName) setReuploadErrors((p) => ({ ...p, fileName: '' }));
            }}
          />
          <FieldError error={reuploadErrors.fileName} />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="ru-notes">Correction Summary *</label>
          <textarea
            id="ru-notes"
            className={`textarea ${reuploadErrors.notes ? 'input-invalid' : ''}`}
            placeholder="Describe fixed validation errors or duplicate key deduplication..."
            value={reuploadForm.notes}
            onChange={(e) => {
              setReuploadForm({ ...reuploadForm, notes: e.target.value });
              if (reuploadErrors.notes) setReuploadErrors((p) => ({ ...p, notes: '' }));
            }}
          />
          <FieldError error={reuploadErrors.notes} />
        </div>
      </Modal>
    </>
  );
};
