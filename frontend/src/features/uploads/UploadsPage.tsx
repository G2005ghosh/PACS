import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FilterX,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { formatScopeBadge } from '../../constants/roles';
import {
  Badge,
  EmptyState,
  KpiCard,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
} from '../../components/UI';

const UPLOAD_ENTITY_TYPES = [
  'PACS Activity Data',
  'Society Master Data',
  'District User Directory',
  'Daily Attendance Sheet',
  'Bank Account Mapping',
  'Asset Inventory Register',
];

const ACCEPTED_EXTENSIONS = ['.xlsx', '.xls', '.csv'];
const MAX_PREVIEW_SIZE_MB = 25;

export const UploadsPage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [entityType, setEntityType] = useState<string>(UPLOAD_ENTITY_TYPES[0]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [batchFilter, setBatchFilter] = useState<'ALL' | 'COMPLETED' | 'PARTIAL' | 'FAILED'>('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [historyPage, setHistoryPage] = useState(1);

  const [rowTab, setRowTab] = useState<'ALL' | 'REJECTED' | 'DUPLICATE' | 'FAILED'>('ALL');
  const [rowSearch, setRowSearch] = useState('');

  const handleSelectedFile = (file: File | null) => {
    setFileError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    const validExt = ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!validExt) {
      setSelectedFile(null);
      setFileError(`Unsupported file type. Allowed formats: ${ACCEPTED_EXTENSIONS.join(', ')}.`);
      return;
    }
    if (file.size > MAX_PREVIEW_SIZE_MB * 1024 * 1024) {
      setSelectedFile(null);
      setFileError(`File exceeds the ${MAX_PREVIEW_SIZE_MB} MB upload policy limit.`);
      return;
    }
    setSelectedFile(file);
  };

  const resetFilters = () => {
    setBatchFilter('ALL');
    setEntityFilter('ALL');
    setSearch('');
    setHistoryPage(1);
  };

  return (
    <div>
      <PageHeader
        title="Batch Pipeline & Validation Workbench"
        subtitle={`FR-001–FR-008 · Excel/CSV validation, duplicate detection, malware scan locks & row-level correction · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="info">
          <strong>Backend Upload API Pending (Phase 5):</strong> The upload workbench UI is restored for review. No upload API is connected yet (<code>POST /api/v1/uploads</code>), so files selected below are validated locally for extension/size only and are <strong>not</strong> uploaded, saved, or reported as successful.
        </Notice>
      </div>

      {/* Click-to-filter KPI cards */}
      <div className="kpi-grid cols-5" style={{ marginBottom: 18 }}>
        <KpiCard
          label="Total Batches"
          value="API Pending"
          meta="All jurisdictions in scope"
          icon={<FileSpreadsheet size={18} />}
          active={batchFilter === 'ALL'}
          onClick={() => setBatchFilter('ALL')}
        />
        <KpiCard
          label="Completed"
          value="API Pending"
          meta="Clean validated batches"
          icon={<CheckCircle2 size={18} />}
          active={batchFilter === 'COMPLETED'}
          onClick={() => setBatchFilter('COMPLETED')}
        />
        <KpiCard
          label="Partial"
          value="API Pending"
          meta="Requires row correction"
          icon={<Clock size={18} />}
          active={batchFilter === 'PARTIAL'}
          onClick={() => setBatchFilter('PARTIAL')}
        />
        <KpiCard
          label="Failed"
          value="API Pending"
          meta="Rejected or scan-blocked"
          icon={<AlertTriangle size={18} />}
          active={batchFilter === 'FAILED'}
          onClick={() => setBatchFilter('FAILED')}
        />
        <KpiCard
          label="Duplicate / Rejected"
          value="API Pending"
          meta="Awaiting correction upload"
          icon={<ShieldCheck size={18} />}
        />
      </div>

      {/* File Upload Dropzone & Format Guidance */}
      <div className="grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">New Data Upload Batch</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Select entity template and spreadsheet file (submission gated until Phase 5)
              </div>
            </div>
            <Badge variant="warning">SUBMISSION PENDING</Badge>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>Upload Type / Entity Template</span>
              <select
                className="select"
                value={entityType}
                onChange={(e) => setEntityType(e.target.value)}
              >
                {UPLOAD_ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleSelectedFile(e.dataTransfer.files?.[0] ?? null);
              }}
              style={{
                border: `2px dashed ${isDragging ? 'var(--primary)' : 'var(--border)'}`,
                borderRadius: 10,
                padding: '28px 18px',
                textAlign: 'center',
                cursor: 'pointer',
                background: isDragging ? 'var(--surface-alt)' : 'transparent',
                transition: 'border-color 150ms ease, background 150ms ease',
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: 'none' }}
                onChange={(e) => handleSelectedFile(e.target.files?.[0] ?? null)}
              />
              <Upload size={28} style={{ color: 'var(--primary)', marginBottom: 8 }} />
              <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>
                Drag &amp; drop Excel or CSV file here, or click to browse
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 4 }}>
                Accepted formats: <code>.xlsx</code>, <code>.xls</code>, <code>.csv</code> · Max size: {MAX_PREVIEW_SIZE_MB} MB
              </div>
            </div>

            {fileError && <Notice variant="danger">{fileError}</Notice>}

            {selectedFile && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-alt)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {selectedFile.name}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>
                    {(selectedFile.size / 1024).toFixed(1)} KB · Local format check passed (NOT uploaded)
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove selected file"
                  onClick={() => handleSelectedFile(null)}
                >
                  <X size={15} />
                </button>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" className="btn btn-primary btn-sm" disabled>
                <Upload size={14} /> Submit Batch (Phase 5 API Pending)
              </button>
              <button type="button" className="btn btn-sm" disabled>
                <FileSpreadsheet size={14} /> Download Template (API Pending)
              </button>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Format Rules &amp; Validation Pipeline</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Target server-side checks enforced upon Phase 5 rollout
              </div>
            </div>
            <Badge variant="info">POLICY</Badge>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
            <div><strong>1. File Security:</strong> MIME-type verification, size limit ({MAX_PREVIEW_SIZE_MB} MB), ZIP-bomb decompression ratio cap, and HTTP 423 scan-pending lock before parsing.</div>
            <div><strong>2. Schema Validation:</strong> Mandatory columns, date/numeric typing, jurisdiction scope ownership matching, and foreign-key reference lookup.</div>
            <div><strong>3. Duplicate Detection:</strong> Within-file duplicate check plus idempotent comparison against existing MongoDB Atlas records.</div>
            <div><strong>4. Partial Commit &amp; Rework:</strong> Valid rows commit with a batch reference ID while rejected/duplicate rows remain downloadable for correction and re-upload.</div>
            <div><strong>5. Auditability:</strong> Every upload batch, scan verdict, rejection export, and correction re-upload records an append-only audit event.</div>
          </div>
        </div>
      </div>

      {/* Rejected-Row Correction Section */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-header">
          <div>
            <h3 className="card-title">Rejected &amp; Duplicate Row Correction Queue</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Inspect validation errors and prepare corrected re-uploads
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['ALL', 'REJECTED', 'DUPLICATE', 'FAILED'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={`btn btn-sm ${rowTab === tab ? 'btn-primary' : ''}`}
                onClick={() => setRowTab(tab)}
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
              placeholder="Search batch ref, row number, or validation error..."
              value={rowSearch}
              onChange={(e) => setRowSearch(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-sm" disabled>
            Export Rejected Rows (API Pending)
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Batch Ref</th>
                <th>Row #</th>
                <th>Entity Type</th>
                <th>Key Identifier</th>
                <th>Status</th>
                <th>Validation Message</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    title="No validation rows loaded"
                    description="Rejected, duplicate, and failed upload rows will appear here once GET /api/v1/uploads/:id/rows is implemented."
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Upload History Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Upload History</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Scoped batch logs, scan status, and counts
            </div>
          </div>
          <ModuleStatusBadge status="API PENDING" />
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search by batch ref, filename, or uploader..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="select"
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            aria-label="Filter by entity type"
          >
            <option value="ALL">All Entity Types</option>
            {UPLOAD_ENTITY_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select
            className="select"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value as typeof batchFilter)}
            aria-label="Filter by batch status"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PARTIAL">Partial</option>
            <option value="FAILED">Failed</option>
          </select>
          <button type="button" className="btn btn-sm" onClick={resetFilters}>
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Batch Ref</th>
                <th>File Name</th>
                <th>Entity Type</th>
                <th>Jurisdiction</th>
                <th>Total</th>
                <th>Valid</th>
                <th>Rejected</th>
                <th>Duplicate</th>
                <th>Scan</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={10}>
                  <EmptyState
                    title="No upload batches available"
                    description="Historical upload batches will load here once GET /api/v1/uploads is implemented."
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar page={historyPage} pageSize={10} total={0} onPageChange={setHistoryPage} />
      </div>
    </div>
  );
};
