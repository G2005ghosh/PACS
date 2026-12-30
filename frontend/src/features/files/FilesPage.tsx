import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  Send,
  Check,
  CornerUpLeft,
  FolderKanban,
  Inbox,
  Clock,
  CheckCircle2,
  AlertOctagon,
  Search,
  FilterX,
  UserCheck,
  Building2,
  MapPin,
  Paperclip,
  ShieldAlert,
  FileCheck2,
  RefreshCw,
  Download,
  Lock,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { AppError, DemoFileRecord, ScopedResource } from '../../types';
import { DEMO_DEPARTMENTS, DEMO_PACS } from '../../data/demoData';
import {
  Badge,
  ChartCard,
  DemoDataBanner,
  DetailDrawer,
  EmptyState,
  FieldError,
  KpiCard,
  Notice,
  PageHeader,
  PaginationBar,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import { ForbiddenPage, NotFoundPage } from '../system/SystemStatePages';
import { createLockedScanError } from '../../utils/errorHandler';
import { evaluateDataScope, filterRecordsByScope, normalizeOrgName } from '../../utils/rbac';

function mapFileToResource(f: DemoFileRecord): ScopedResource {
  const normOriginPacs = normalizeOrgName(f.originPacs);
  const pacsMaster = DEMO_PACS.find(
    (p) => normalizeOrgName(p.name) === normOriginPacs || normalizeOrgName(p.code) === normOriginPacs,
  );
  return {
    module: 'files',
    district: f.originDistrict,
    originDistrict: f.originDistrict,
    originPacs: f.originPacs,
    pacs: f.originPacs,
    society: pacsMaster?.society,
    currentHolder: f.currentHolder,
    currentDepartment: f.currentDepartment,
    movements: f.movements,
  };
}

const PAGE_SIZE = 5;

type AttachmentScanStatus = 'PENDING' | 'SCANNING' | 'CLEAN';

interface FileAttachmentState {
  fileName: string;
  sizeLabel: string;
  scanStatus: AttachmentScanStatus;
}

const INITIAL_ATTACHMENTS: Record<string, FileAttachmentState> = {
  f1: { fileName: 'FIL-2026-000089_reconciliation_dossier.pdf', sizeLabel: '640 KB', scanStatus: 'PENDING' },
  f2: { fileName: 'FIL-2026-000090_asset_transfer_note.pdf', sizeLabel: '290 KB', scanStatus: 'CLEAN' },
  f3: { fileName: 'FIL-2026-000087_compliance_signoff.pdf', sizeLabel: '512 KB', scanStatus: 'CLEAN' },
};

export const FilesPage: React.FC = () => {
  const {
    files,
    setFiles,
    hasPerm,
    notify,
    session,
    recordAuditDemo,
    effectiveScope,
    roleKey,
    role,
    canAccessRecord,
  } = useApp();
  const chart = useChartTheme();
  const [searchParams] = useSearchParams();
  const recordParam = searchParams.get('record')?.trim() || '';
  const loggedBlockedRef = useRef<string>('');

  const [tab, setTab] = useState<'all' | 'origin' | 'held' | 'inbox' | 'outbox' | 'overdue' | 'closed'>('all');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<string>('fileNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState<number>(1);

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  // PRM-01: Dual-scope filtering (origin OR currentHolder / currentDepartment / participant)
  const scopedFiles = useMemo(
    () => filterRecordsByScope(scopeSubject, files, mapFileToResource),
    [files, scopeSubject],
  );

  const [selected, setSelected] = useState<DemoFileRecord | null>(null);
  const [actionMode, setActionMode] = useState<'acknowledge' | 'forward' | 'return' | 'approve' | 'close'>('acknowledge');
  const [targetOfficer, setTargetOfficer] = useState<string>('');
  const [targetDepartment, setTargetDepartment] = useState<string>(DEMO_DEPARTMENTS[0]?.name || 'District Monitoring Cell');
  const [targetLocation, setTargetLocation] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});

  // Simulated 423 Scan Pending state for attachments per file ID
  const [attachments, setAttachments] = useState<Record<string, FileAttachmentState>>(INITIAL_ATTACHMENTS);
  const [scanLockNotice, setScanLockNotice] = useState<AppError | null>(null);

  const matchedRecord = useMemo(() => {
    if (!recordParam) return undefined;
    return files.find(
      (f) => f.id.toLowerCase() === recordParam.toLowerCase() || f.fileNumber.toLowerCase() === recordParam.toLowerCase(),
    );
  }, [files, recordParam]);

  const isRecordAuthorized = useMemo(() => {
    if (!matchedRecord) return true;
    return canAccessRecord(mapFileToResource(matchedRecord));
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
          module: 'File Movement',
          action: 'DEMO_UNAUTHORIZED_RECORD',
          recordRef: matchedRecord.fileNumber,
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
      setSelected(matchedRecord);
      setScanLockNotice(null);
    } else if (recordParam && !isRecordAuthorized) {
      setSelected(null);
    }
  }, [isRecordAuthorized, matchedRecord, recordParam]);

  useEffect(() => {
    setPage(1);
  }, [tab, deptFilter, search]);

  const fileScopeRoleMap = useMemo(() => {
    const map = new Map<string, { originInScope: boolean; heldByScope: boolean }>();
    scopedFiles.forEach((f) => {
      const res = mapFileToResource(f);
      const originAllowed =
        effectiveScope.type === 'ALL' ||
        evaluateDataScope(scopeSubject, {
          module: 'files',
          district: res.district,
          originDistrict: res.originDistrict,
          originPacs: res.originPacs,
          pacs: res.pacs,
          society: res.society,
        }).allowed;
      const holderMatch = Boolean(
        effectiveScope.userFullName &&
          normalizeOrgName(effectiveScope.userFullName) === normalizeOrgName(f.currentHolder),
      );
      const deptMatch = Boolean(
        effectiveScope.department &&
          normalizeOrgName(effectiveScope.department) === normalizeOrgName(f.currentDepartment),
      );
      map.set(f.id, {
        originInScope: originAllowed,
        heldByScope:
          effectiveScope.type === 'ALL'
            ? f.status === 'FORWARDED' || f.status === 'IN_PROCESS'
            : holderMatch || deptMatch,
      });
    });
    return map;
  }, [effectiveScope.department, effectiveScope.type, effectiveScope.userFullName, scopeSubject, scopedFiles]);

  const originCount = useMemo(
    () => scopedFiles.filter((f) => fileScopeRoleMap.get(f.id)?.originInScope).length,
    [fileScopeRoleMap, scopedFiles],
  );
  const heldCount = useMemo(
    () => scopedFiles.filter((f) => fileScopeRoleMap.get(f.id)?.heldByScope).length,
    [fileScopeRoleMap, scopedFiles],
  );
  const inboxCount = useMemo(() => scopedFiles.filter((f) => f.status === 'FORWARDED').length, [scopedFiles]);
  const outboxCount = useMemo(
    () =>
      scopedFiles.filter(
        (f) =>
          f.movements.some((m) => m.action === 'FORWARDED' || m.action === 'RETURNED') &&
          f.status !== 'CLOSED',
      ).length,
    [scopedFiles],
  );
  const inProcessCount = useMemo(
    () => scopedFiles.filter((f) => f.status === 'IN_PROCESS' || f.status === 'RECEIVED' || f.status === 'APPROVED').length,
    [scopedFiles],
  );
  const overdueCount = useMemo(
    () => scopedFiles.filter((f) => f.overdue && f.status !== 'CLOSED').length,
    [scopedFiles],
  );
  const closedCount = useMemo(() => scopedFiles.filter((f) => f.status === 'CLOSED').length, [scopedFiles]);

  const departments = useMemo(() => {
    const masterDepts = DEMO_DEPARTMENTS.map((d) => d.name);
    const fileDepts = scopedFiles.map((f) => f.currentDepartment);
    return Array.from(new Set([...masterDepts, ...fileDepts]));
  }, [scopedFiles]);

  const byDept = useMemo(() => {
    const map: Record<string, { fullDept: string; dept: string; count: number }> = {};
    scopedFiles.forEach((f) => {
      if (!map[f.currentDepartment]) {
        map[f.currentDepartment] = {
          fullDept: f.currentDepartment,
          dept: f.currentDepartment.replace(' Cell', '').replace(' Wing', '').replace(' Desk', ''),
          count: 0,
        };
      }
      map[f.currentDepartment].count += 1;
    });
    return Object.values(map);
  }, [scopedFiles]);

  const pieData = useMemo(
    () =>
      [
        { name: 'Pending / Active', value: scopedFiles.length - closedCount, color: chart.warning },
        { name: 'Closed', value: closedCount, color: chart.emerald },
      ].filter((d) => d.value > 0),
    [scopedFiles.length, closedCount, chart],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedFiles.filter((f) => {
      const scopeRole = fileScopeRoleMap.get(f.id);
      const tabOk =
        tab === 'all' ||
        (tab === 'origin' && Boolean(scopeRole?.originInScope)) ||
        (tab === 'held' && Boolean(scopeRole?.heldByScope)) ||
        (tab === 'inbox' && f.status === 'FORWARDED') ||
        (tab === 'outbox' &&
          f.movements.some((m) => m.action === 'FORWARDED' || m.action === 'RETURNED') &&
          f.status !== 'CLOSED') ||
        (tab === 'overdue' && f.overdue && f.status !== 'CLOSED') ||
        (tab === 'closed' && f.status === 'CLOSED');
      const deptOk = deptFilter === 'ALL' || f.currentDepartment === deptFilter;
      const txtOk =
        !q ||
        `${f.fileNumber} ${f.subject} ${f.category} ${f.originDistrict} ${f.originPacs} ${f.currentHolder} ${f.currentDepartment} ${f.currentLocation}`
          .toLowerCase()
          .includes(q);
      return tabOk && deptOk && txtOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      const va = String(a[sortKey as keyof DemoFileRecord] ?? '').toLowerCase();
      const vb = String(b[sortKey as keyof DemoFileRecord] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedFiles, fileScopeRoleMap, tab, deptFilter, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );

  if (recordParam && !matchedRecord) {
    return <NotFoundPage recordRef={recordParam} moduleLabel="File Movement" moduleListPath="/files" />;
  }
  if (recordParam && matchedRecord && !isRecordAuthorized) {
    return <ForbiddenPage />;
  }

  const handleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const openFileDrawer = (file: DemoFileRecord) => {
    setSelected(file);
    setRemarks('');
    setTargetOfficer('');
    setTargetDepartment(file.currentDepartment);
    setTargetLocation('');
    setActionErrors({});
    setScanLockNotice(null);
    if (file.status === 'FORWARDED' && hasPerm('files:acknowledge')) {
      setActionMode('acknowledge');
    } else if (hasPerm('files:forward')) {
      setActionMode('forward');
    } else if (hasPerm('files:return')) {
      setActionMode('return');
    } else if (hasPerm('files:approve')) {
      setActionMode('approve');
    } else {
      setActionMode('close');
    }
  };

  const handleAttachmentAccess = (file: DemoFileRecord) => {
    const att = attachments[file.id] || {
      fileName: `${file.fileNumber}_attachment.pdf`,
      sizeLabel: '210 KB',
      scanStatus: 'CLEAN' as AttachmentScanStatus,
    };
    if (att.scanStatus !== 'CLEAN') {
      setScanLockNotice(createLockedScanError(att.fileName, att.scanStatus));
      return;
    }
    setScanLockNotice(null);
    notify(`Simulated safe download started for ${att.fileName} (scanStatus: CLEAN).`);
  };

  const cycleAttachmentScan = (fileId: string) => {
    const current = attachments[fileId];
    if (!current) return;
    const nextStatus: AttachmentScanStatus = current.scanStatus === 'PENDING' ? 'SCANNING' : 'CLEAN';
    const nextAtt: FileAttachmentState = { ...current, scanStatus: nextStatus };
    setAttachments((prev) => ({ ...prev, [fileId]: nextAtt }));
    if (nextStatus === 'CLEAN') {
      setScanLockNotice(null);
      notify(`Security scan finished: ${current.fileName} is CLEAN and ready for download.`);
    } else {
      setScanLockNotice(createLockedScanError(current.fileName, 'SCANNING'));
      notify(`Security scan running for ${current.fileName}...`);
    }
  };

  const handleActionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;

    const errs: Record<string, string> = {};
    if (actionMode === 'forward') {
      if (!targetOfficer.trim()) errs.targetOfficer = 'Target responsible officer is required to forward the file.';
      if (!targetDepartment.trim()) errs.targetDepartment = 'Destination department is required.';
      if (!remarks.trim()) errs.remarks = 'Forwarding instructions / remarks are required.';
    } else if (actionMode === 'return') {
      if (!remarks.trim()) errs.remarks = 'Mandatory return reason is required when returning a file.';
    } else if (actionMode === 'approve') {
      if (!remarks.trim()) errs.remarks = 'Approval note is required before marking APPROVED.';
    } else if (actionMode === 'close') {
      if (!remarks.trim()) errs.remarks = 'Closure summary is required before archiving the file.';
    }

    setActionErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const actor = session?.fullName || selected.currentHolder;
    const now = new Date().toISOString().replace('T', ' ').slice(0, 16);

    const statusMap: Record<typeof actionMode, DemoFileRecord['status']> = {
      acknowledge: 'RECEIVED',
      forward: 'FORWARDED',
      return: 'RETURNED',
      approve: 'APPROVED',
      close: 'CLOSED',
    };
    const actionLabelMap: Record<typeof actionMode, string> = {
      acknowledge: 'RECEIVED_ACK',
      forward: 'FORWARDED',
      return: 'RETURNED',
      approve: 'APPROVED',
      close: 'CLOSED',
    };

    const nextStatus = statusMap[actionMode];
    const actionCode = actionLabelMap[actionMode];

    const updatedFile: DemoFileRecord = {
      ...selected,
      status: nextStatus,
      overdue: nextStatus === 'CLOSED' ? false : selected.overdue,
      currentHolder: actionMode === 'forward' ? targetOfficer.trim() : selected.currentHolder,
      currentDepartment: actionMode === 'forward' ? targetDepartment.trim() : selected.currentDepartment,
      currentLocation:
        actionMode === 'forward' && targetLocation.trim()
          ? targetLocation.trim()
          : actionMode === 'close'
            ? 'Central Archive'
            : selected.currentLocation,
      movements: [
        ...selected.movements,
        {
          at: now,
          action: actionCode,
          from: selected.currentHolder,
          to:
            actionMode === 'forward'
              ? `${targetOfficer.trim()} (${targetDepartment.trim()})`
              : actionMode === 'close'
                ? 'Archive'
                : selected.currentDepartment,
          remarks: remarks.trim() || `Receipt acknowledged by ${actor}.`,
        },
      ],
    };

    setFiles((prev) => prev.map((f) => (f.id === selected.id ? updatedFile : f)));
    recordAuditDemo({
      actor,
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'File Movement',
      action: `FILE_${actionCode}`,
      recordRef: selected.fileNumber,
      outcome: 'SUCCESS',
      previousValue: `${selected.status} (${selected.currentHolder})`,
      updatedValue: `${nextStatus} (${updatedFile.currentHolder})`,
    });

    setSelected(updatedFile);
    setRemarks('');
    setTargetOfficer('');
    setTargetLocation('');
    setActionErrors({});
    notify(`Simulated: ${selected.fileNumber} ${actionCode} (${nextStatus}). Dual-scope visibility preserved.`);
  };

  const clearFilters = () => {
    setTab('all');
    setDeptFilter('ALL');
    setSearch('');
  };

  const hasActiveFilters = tab !== 'all' || deptFilter !== 'ALL' || search.trim() !== '';
  const selectedAttachment = selected
    ? attachments[selected.id] || {
        fileName: `${selected.fileNumber}_dossier.pdf`,
        sizeLabel: '240 KB',
        scanStatus: 'CLEAN' as AttachmentScanStatus,
      }
    : null;

  return (
    <>
      <PageHeader
        title="File Movement & Dual-Scope Inbox"
        subtitle="FR-065–FR-074 · Origin & receiver custody tracking (PRM-01)"
        actions={<DemoDataBanner />}
      />

      <Notice variant="info">
        <strong>Dual-Scope Access (PRM-01):</strong> Files remain visible to both origin jurisdictions and receiving officers/departments across district boundaries until formal closure.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard
          label="All Scoped"
          value={scopedFiles.length}
          meta="Dual-scope authorized"
          icon={<FolderKanban size={18} />}
          accent={chart.teal}
          active={tab === 'all'}
          onClick={() => setTab('all')}
        />
        <KpiCard
          label="Inbox (Pending Ack)"
          value={inboxCount}
          meta="Awaiting receipt ack"
          icon={<Inbox size={18} />}
          accent={chart.info}
          active={tab === 'inbox'}
          onClick={() => setTab(tab === 'inbox' ? 'all' : 'inbox')}
        />
        <KpiCard
          label="In Process"
          value={inProcessCount}
          meta="Active desk handling"
          icon={<Clock size={18} />}
          accent={chart.warning}
        />
        <KpiCard
          label="Overdue"
          value={overdueCount}
          meta="Past demo SLA threshold"
          icon={<AlertOctagon size={18} />}
          accent={chart.danger}
          active={tab === 'overdue'}
          onClick={() => setTab(tab === 'overdue' ? 'all' : 'overdue')}
        />
        <KpiCard
          label="Closed"
          value={closedCount}
          meta="Approved & archived"
          icon={<CheckCircle2 size={18} />}
          accent={chart.emerald}
          active={tab === 'closed'}
          onClick={() => setTab(tab === 'closed' ? 'all' : 'closed')}
        />
      </div>

      {/* Two-Column Analytical Strip */}
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <ChartCard title="Files by Receiving Department" subtitle="Click bar to filter register by department" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byDept}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="dept" tick={{ fill: chart.axisText, fontSize: 11.5 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11.5 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Bar
                dataKey="count"
                name="Files"
                fill={chart.primary}
                radius={[5, 5, 0, 0]}
                style={{ cursor: 'pointer' }}
                onClick={(d) => {
                  const fullDept = d?.fullDept as string | undefined;
                  if (fullDept) setDeptFilter((prev) => (prev === fullDept ? 'ALL' : fullDept));
                }}
                isAnimationActive
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Pending vs. Closed Files" subtitle="Click slice to switch active queue" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="48%"
                innerRadius={48}
                outerRadius={76}
                paddingAngle={3}
                style={{ cursor: 'pointer' }}
                onClick={(d) => {
                  if (d?.name === 'Closed') setTab((prev) => (prev === 'closed' ? 'all' : 'closed'));
                  else setTab('all');
                }}
                isAnimationActive
              >
                {pieData.map((e) => (
                  <Cell key={e.name} fill={e.color} />
                ))}
              </Pie>
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Tabbed File Movement Register */}
      <div className="card">
        <div className="tabs">
          <button type="button" className={`tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
            All Scoped ({scopedFiles.length})
          </button>
          <button type="button" className={`tab-btn ${tab === 'origin' ? 'active' : ''}`} onClick={() => setTab('origin')}>
            Origin ({originCount})
          </button>
          <button type="button" className={`tab-btn ${tab === 'held' ? 'active' : ''}`} onClick={() => setTab('held')}>
            Held by Me ({heldCount})
          </button>
          <button type="button" className={`tab-btn ${tab === 'inbox' ? 'active' : ''}`} onClick={() => setTab('inbox')}>
            Inbox ({inboxCount})
          </button>
          <button type="button" className={`tab-btn ${tab === 'outbox' ? 'active' : ''}`} onClick={() => setTab('outbox')}>
            Outbox ({outboxCount})
          </button>
          <button type="button" className={`tab-btn ${tab === 'overdue' ? 'active' : ''}`} onClick={() => setTab('overdue')}>
            Overdue ({overdueCount})
          </button>
          <button type="button" className={`tab-btn ${tab === 'closed' ? 'active' : ''}`} onClick={() => setTab('closed')}>
            Closed ({closedCount})
          </button>
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 340 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }}
              aria-hidden="true"
            />
            <input
              className="input"
              style={{ paddingLeft: 30, width: '100%' }}
              placeholder="Search file no., subject, holder, dept..."
              aria-label="Search files"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
          >
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          {hasActiveFilters && (
            <button type="button" className="btn btn-sm" onClick={clearFilters}>
              <FilterX size={13} /> Clear Filters
            </button>
          )}
        </div>

        {paginated.length === 0 ? (
          <EmptyState
            title="No files match this queue or filter"
            description="Try switching tabs or clearing your department and search filters."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={clearFilters}>
                Show All Authorized Files
              </button>
            }
          />
        ) : (
          <>
            <div className="desktop-table-wrap table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label="File No." sortKey="fileNumber" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Subject & Category" sortKey="subject" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Origin" sortKey="originDistrict" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Current Holder & Receiving Dept" sortKey="currentHolder" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Current Location" sortKey="currentLocation" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Status & Scope" sortKey="status" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <strong><code>{f.fileNumber}</code></strong>
                        <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Due {f.dueDate}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{f.subject}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{f.category}</div>
                      </td>
                      <td>
                        <div>{f.originDistrict}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{f.originPacs}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--primary)' }}>
                          <UserCheck size={13} aria-hidden="true" />
                          <span>{f.currentHolder}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                          <Building2 size={12} aria-hidden="true" />
                          <span>{f.currentDepartment}</span>
                        </div>
                      </td>
                      <td>{f.currentLocation}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <Badge variant={statusVariant(f.status)}>{f.status}</Badge>
                          {f.overdue && f.status !== 'CLOSED' && <Badge variant="danger">OVERDUE</Badge>}
                          {fileScopeRoleMap.get(f.id)?.originInScope && (
                            <Badge variant="neutral">Origin</Badge>
                          )}
                          {fileScopeRoleMap.get(f.id)?.heldByScope && (
                            <Badge variant="info">Held / Desk</Badge>
                          )}
                        </div>
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm" onClick={() => openFileDrawer(f)}>
                          Timeline &amp; Act
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {paginated.map((f) => (
                <div className="mobile-data-card" key={f.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong><code>{f.fileNumber}</code></strong>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <Badge variant={statusVariant(f.status)}>{f.status}</Badge>
                      {f.overdue && f.status !== 'CLOSED' && <Badge variant="danger">OVERDUE</Badge>}
                      {fileScopeRoleMap.get(f.id)?.originInScope && <Badge variant="neutral">Origin</Badge>}
                      {fileScopeRoleMap.get(f.id)?.heldByScope && <Badge variant="info">Held</Badge>}
                    </div>
                  </div>
                  <div style={{ fontWeight: 600 }}>{f.subject}</div>
                  <div style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 600 }}>
                    Holder: {f.currentHolder} · {f.currentDepartment}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                    Location: {f.currentLocation} · Origin: {f.originDistrict}
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => openFileDrawer(f)}>
                    Open Movement Timeline
                  </button>
                </div>
              ))}
            </div>

            <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* File Movement Timeline, Custody Summary, 423 Attachment Scan & Actions Slide-Over DetailDrawer */}
      <DetailDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        wide
        title={selected ? `${selected.fileNumber} — Movement Timeline` : ''}
        subtitle={selected ? `${selected.subject} · Origin: ${selected.originDistrict} (${selected.originPacs})` : undefined}
        badge={
          selected ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge>
              {selected.overdue && selected.status !== 'CLOSED' && (
                <Badge variant="danger">OVERDUE (Due {selected.dueDate})</Badge>
              )}
            </div>
          ) : undefined
        }
        footer={
          <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>
            Close
          </button>
        }
      >
        {selected && (
          <>
            {/* Clear Custody Trio */}
            <div className="grid-3">
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <UserCheck size={12} /> Current Holder
                </div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{selected.currentHolder}</div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Building2 size={12} /> Receiving Department
                </div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{selected.currentDepartment}</div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <MapPin size={12} /> Current Location
                </div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{selected.currentLocation}</div>
              </div>
            </div>

            {/* Attachment Security & HTTP 423 Scan Pending Check */}
            {selectedAttachment && (
              <div className="scan-status-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Paperclip size={14} />
                    <strong>{selectedAttachment.fileName}</strong>
                    <span style={{ fontSize: 12, color: 'var(--text-soft)' }}>({selectedAttachment.sizeLabel})</span>
                    <Badge variant={statusVariant(selectedAttachment.scanStatus)}>
                      {selectedAttachment.scanStatus === 'CLEAN'
                        ? 'Scan: CLEAN'
                        : `423 Scan Pending (${selectedAttachment.scanStatus})`}
                    </Badge>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm" onClick={() => handleAttachmentAccess(selected)}>
                      {selectedAttachment.scanStatus === 'CLEAN' ? (
                        <><Download size={13} /> Download Dossier</>
                      ) : (
                        <><Lock size={13} /> Preview / Download</>
                      )}
                    </button>
                    {selectedAttachment.scanStatus !== 'CLEAN' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => cycleAttachmentScan(selected.id)}
                      >
                        <RefreshCw size={13} /> Check Scan Status
                      </button>
                    )}
                  </div>
                </div>

                {scanLockNotice && (
                  <Notice variant="warning">
                    <div>
                      <strong>HTTP 423 · Attachment Temporarily Locked (Scan Pending):</strong>{' '}
                      <code>{scanLockNotice.details?.recordRef}</code> is currently in{' '}
                      <code>{selectedAttachment.scanStatus}</code> state for routine antivirus scanning. Pending files are <strong>not</strong> classified as malicious — retry scan status shortly.
                    </div>
                  </Notice>
                )}

                {selectedAttachment.scanStatus === 'CLEAN' && (
                  <div style={{ fontSize: 12, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <FileCheck2 size={13} /> Antivirus inspection verified CLEAN. Attachment download permitted.
                  </div>
                )}
              </div>
            )}

            {/* Permission-gated Workflow Action Bar */}
            {selected.status !== 'CLOSED' && (
              <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 14, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)', marginBottom: 8 }}>
                  Authorized File Action (Permission-Gated)
                </div>

                <div className="quick-actions" style={{ marginBottom: 12 }}>
                  {hasPerm('files:acknowledge') && (
                    <button
                      type="button"
                      className={`btn btn-sm ${actionMode === 'acknowledge' ? 'btn-primary' : ''}`}
                      onClick={() => { setActionMode('acknowledge'); setActionErrors({}); }}
                    >
                      <Check size={13} /> Acknowledge
                    </button>
                  )}
                  {hasPerm('files:forward') && (
                    <button
                      type="button"
                      className={`btn btn-sm ${actionMode === 'forward' ? 'btn-primary' : ''}`}
                      onClick={() => { setActionMode('forward'); setActionErrors({}); }}
                    >
                      <Send size={13} /> Forward
                    </button>
                  )}
                  {hasPerm('files:return') && (
                    <button
                      type="button"
                      className={`btn btn-sm ${actionMode === 'return' ? 'btn-primary' : ''}`}
                      onClick={() => { setActionMode('return'); setActionErrors({}); }}
                    >
                      <CornerUpLeft size={13} /> Return
                    </button>
                  )}
                  {hasPerm('files:approve') && (
                    <button
                      type="button"
                      className={`btn btn-sm ${actionMode === 'approve' ? 'btn-primary' : ''}`}
                      onClick={() => { setActionMode('approve'); setActionErrors({}); }}
                    >
                      Approve [UQ-01]
                    </button>
                  )}
                  {hasPerm('files:close') && (
                    <button
                      type="button"
                      className={`btn btn-sm ${actionMode === 'close' ? 'btn-primary' : ''}`}
                      onClick={() => { setActionMode('close'); setActionErrors({}); }}
                    >
                      Close [UQ-01]
                    </button>
                  )}
                </div>

                {!(
                  hasPerm('files:acknowledge') ||
                  hasPerm('files:forward') ||
                  hasPerm('files:return') ||
                  hasPerm('files:approve') ||
                  hasPerm('files:close')
                ) ? (
                  <Notice variant="warning">
                    <ShieldAlert size={14} /> Read-only view: your current role has no file transition permissions on this record.
                  </Notice>
                ) : (
                  <form onSubmit={handleActionSubmit} className="form-grid" noValidate>
                    {actionMode === 'forward' && (
                      <>
                        <div className="form-field">
                          <label className="form-label" htmlFor="file-target-officer">Target Responsible Officer *</label>
                          <input
                            id="file-target-officer"
                            className={`input ${actionErrors.targetOfficer ? 'input-invalid' : ''}`}
                            value={targetOfficer}
                            onChange={(e) => {
                              setTargetOfficer(e.target.value);
                              setActionErrors((prev) => ({ ...prev, targetOfficer: '' }));
                            }}
                            placeholder="e.g., Ramesh Nair (Demo)"
                          />
                          <FieldError error={actionErrors.targetOfficer} />
                        </div>
                        <div className="form-field">
                          <label className="form-label" htmlFor="file-target-dept">Receiving Department *</label>
                          <select
                            id="file-target-dept"
                            className={`select ${actionErrors.targetDepartment ? 'input-invalid' : ''}`}
                            value={targetDepartment}
                            onChange={(e) => {
                              setTargetDepartment(e.target.value);
                              setActionErrors((prev) => ({ ...prev, targetDepartment: '' }));
                            }}
                          >
                            {departments.map((d) => (
                              <option key={d} value={d}>{d}</option>
                            ))}
                          </select>
                          <FieldError error={actionErrors.targetDepartment} />
                        </div>
                        <div className="form-field full">
                          <label className="form-label" htmlFor="file-target-loc">Destination Location (optional)</label>
                          <input
                            id="file-target-loc"
                            className="input"
                            value={targetLocation}
                            onChange={(e) => setTargetLocation(e.target.value)}
                            placeholder="e.g., HQ Audit Room 2"
                          />
                        </div>
                      </>
                    )}

                    <div className="form-field full">
                      <label className="form-label" htmlFor="file-action-remarks">
                        {actionMode === 'acknowledge' ? 'Acknowledgment Remarks (optional)' : `Mandatory ${actionMode.toUpperCase()} Remarks *`}
                      </label>
                      <textarea
                        id="file-action-remarks"
                        className={`textarea ${actionErrors.remarks ? 'input-invalid' : ''}`}
                        style={{ minHeight: 68 }}
                        value={remarks}
                        onChange={(e) => {
                          setRemarks(e.target.value);
                          setActionErrors((prev) => ({ ...prev, remarks: '' }));
                        }}
                        placeholder={
                          actionMode === 'acknowledge'
                            ? 'Optional receipt note...'
                            : `Enter mandatory remarks for ${actionMode}...`
                        }
                      />
                      <FieldError error={actionErrors.remarks} />
                    </div>

                    <div className="form-field full">
                      <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                        Execute {actionMode.toUpperCase()}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            <div>
              <h4 style={{ margin: '4px 0 10px' }}>Visual Movement Timeline ({selected.movements.length})</h4>
              <div className="timeline">
                {selected.movements.map((m, i) => (
                  <div className="timeline-item" key={i}>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                      {m.action} · {m.from} → {m.to}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {m.at} — {m.remarks}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </DetailDrawer>
    </>
  );
};
