import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  Download,
  BarChart3,
  FileCheck,
  Clock,
  MapPin,
  Filter,
  X,
  FileSpreadsheet,
  MessageSquareWarning,
  Upload,
  CalendarCheck,
  GitCompareArrows,
  Package,
  FolderKanban,
  History,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import {
  CHART_COMPLAINT_TREND,
  CHART_DISTRICT_DATA,
  DEMO_ATTENDANCE,
  DEMO_PACS,
  DEMO_SOCIETIES,
} from '../../data/demoData';
import { ScopedResource } from '../../types';
import { filterRecordsByScope, isScopeEmpty, normalizeOrgName } from '../../utils/rbac';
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
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';

const REPORT_CATEGORIES = [
  'Complaints',
  'Uploads',
  'Attendance',
  'PACS-Bank',
  'Assets',
  'Files',
] as const;

type ReportCategory = (typeof REPORT_CATEGORIES)[number];

interface ExportJob {
  id: string;
  title: string;
  type: ReportCategory;
  format: 'EXCEL' | 'PDF';
  scope: string;
  district?: string;
  society?: string;
  pacs?: string;
  rowCount: number;
  requestedAt: string;
  status: 'COMPLETED' | 'PROCESSING' | 'QUEUED';
}

interface ReportTableRow {
  id: string;
  code: string;
  label: string;
  district: string;
  metricA: string;
  metricB: string;
  status: string;
}

const PAGE_SIZE = 6;

export const ReportsPage: React.FC = () => {
  const {
    pacsBank,
    assets,
    uploads,
    complaints,
    files,
    hasPerm,
    notify,
    recordAuditDemo,
    session,
    effectiveScope,
    roleKey,
    role,
    reportingPeriod,
  } = useApp();
  const chart = useChartTheme();

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const [reportType, setReportType] = useState<ReportCategory>('Complaints');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [pacsFilter, setPacsFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('2026-12-01');
  const [endDate, setEndDate] = useState('2026-12-31');
  const [dateError, setDateError] = useState('');
  const [tableSearch, setTableSearch] = useState('');
  const [sortKey, setSortKey] = useState<string>('code');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'EXCEL' | 'PDF'>('EXCEL');
  const [exportTitle, setExportTitle] = useState('');
  const [exportNotes, setExportNotes] = useState('');
  const [exportErrors, setExportErrors] = useState<Record<string, string>>({});

  const [jobs, setJobs] = useState<ExportJob[]>([
    {
      id: 'RJ-2026-011',
      title: 'Q4 Eastport Complaints SLA Summary',
      type: 'Complaints',
      format: 'EXCEL',
      scope: 'Eastport · North Valley Coop',
      district: 'Eastport',
      society: 'North Valley Coop',
      pacs: 'Greenfield PACS-101',
      rowCount: 2,
      requestedAt: '2026-12-27 15:20',
      status: 'COMPLETED',
    },
    {
      id: 'RJ-2026-010',
      title: 'Westridge Bank Status Reconciliation Audit',
      type: 'PACS-Bank',
      format: 'PDF',
      scope: 'Westridge · Sunhill Farmers Society',
      district: 'Westridge',
      society: 'Sunhill Farmers Society',
      pacs: 'Hilltop PACS-204',
      rowCount: 1,
      requestedAt: '2026-12-26 10:05',
      status: 'COMPLETED',
    },
  ]);

  const scopedJobs = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, jobs, (j) => ({
        module: 'reports',
        district: j.district,
        society: j.society,
        pacs: j.pacs,
      })),
    [jobs, scopeSubject],
  );

  const scopedMasterPacs = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_PACS, (p) => ({
        module: 'reports',
        district: p.district,
        society: p.society,
        pacs: p.name,
        pacsCode: p.code,
      })),
    [scopeSubject],
  );

  const scopedDistrictOptions = useMemo(() => {
    const allowedDistricts = new Set(scopedMasterPacs.map((p) => p.district));
    return CHART_DISTRICT_DATA.filter((d) => allowedDistricts.has(d.district));
  }, [scopedMasterPacs]);

  const pacsOptions = useMemo(
    () =>
      scopedMasterPacs.filter(
        (p) => districtFilter === 'ALL' || p.district.toLowerCase() === districtFilter.toLowerCase(),
      ),
    [districtFilter, scopedMasterPacs],
  );

  const selectedPacsName = useMemo(
    () => scopedMasterPacs.find((p) => p.code === pacsFilter)?.name,
    [pacsFilter, scopedMasterPacs],
  );

  const scopedComplaints = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, complaints, (c) => ({
        module: 'complaints',
        district: c.district,
        society: c.society,
        pacs: c.pacs,
      })).filter(
        (c) =>
          (districtFilter === 'ALL' || c.district === districtFilter) &&
          (!selectedPacsName || c.pacs === selectedPacsName) &&
          (!startDate || c.createdAt >= startDate) &&
          (!endDate || c.createdAt <= endDate),
      ),
    [complaints, districtFilter, endDate, scopeSubject, selectedPacsName, startDate],
  );

  const scopedUploads = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, uploads, (u): ScopedResource => {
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
        return { module: 'uploads', district: u.jurisdiction, jurisdiction: u.jurisdiction };
      }).filter((u) => {
        const dOk =
          districtFilter === 'ALL' ||
          u.jurisdiction.toLowerCase().includes(districtFilter.toLowerCase()) ||
          (selectedPacsName && u.jurisdiction.toLowerCase() === selectedPacsName.toLowerCase());
        const pOk =
          !selectedPacsName ||
          u.jurisdiction.toLowerCase() === selectedPacsName.toLowerCase() ||
          u.jurisdiction.toLowerCase() === districtFilter.toLowerCase();
        const uDate = u.uploadedAt.slice(0, 10);
        const dateOk = (!startDate || uDate >= startDate) && (!endDate || uDate <= endDate);
        return dOk && pOk && dateOk;
      }),
    [districtFilter, endDate, scopeSubject, selectedPacsName, startDate, uploads],
  );

  const scopedAttendance = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_ATTENDANCE, (a) => ({
        module: 'attendance',
        district: a.district,
        society: a.society,
        pacs: a.pacs,
      })).filter(
        (a) =>
          (districtFilter === 'ALL' || a.district === districtFilter) &&
          (!selectedPacsName || a.pacs === selectedPacsName) &&
          (!startDate || a.date >= startDate) &&
          (!endDate || a.date <= endDate),
      ),
    [districtFilter, endDate, scopeSubject, selectedPacsName, startDate],
  );

  const scopedPacsBank = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, pacsBank, (p) => ({
        module: 'pacs_bank_status',
        district: p.district,
        society: p.society,
        pacs: p.pacsName,
        pacsCode: p.pacsCode,
      })).filter(
        (p) =>
          (districtFilter === 'ALL' || p.district === districtFilter) &&
          (pacsFilter === 'ALL' || p.pacsCode === pacsFilter),
      ),
    [pacsBank, districtFilter, pacsFilter, scopeSubject],
  );

  const scopedAssets = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, assets, (a) => ({
        module: 'assets',
        district: a.district,
        society: a.society,
        pacs: a.pacs,
      })).filter(
        (a) =>
          (districtFilter === 'ALL' || a.district === districtFilter) &&
          (!selectedPacsName || a.pacs === selectedPacsName),
      ),
    [assets, districtFilter, selectedPacsName, scopeSubject],
  );

  const scopedFiles = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, files, (f) => {
        const normPacs = normalizeOrgName(f.originPacs);
        const pacsMaster = DEMO_PACS.find(
          (p) => normalizeOrgName(p.name) === normPacs || normalizeOrgName(p.code) === normPacs,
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
      }).filter(
        (f) =>
          (districtFilter === 'ALL' || f.originDistrict === districtFilter) &&
          (!selectedPacsName || f.originPacs === selectedPacsName),
      ),
    [districtFilter, files, scopeSubject, selectedPacsName],
  );

  const categoryCards = useMemo(
    () => [
      {
        key: 'Complaints' as ReportCategory,
        label: 'Complaints',
        count: scopedComplaints.length,
        sub: `${scopedComplaints.filter((c) => c.overdue).length} overdue`,
        icon: <MessageSquareWarning size={17} />,
        accent: chart.danger,
      },
      {
        key: 'Uploads' as ReportCategory,
        label: 'Uploads',
        count: scopedUploads.length,
        sub: `${scopedUploads.reduce((s, u) => s + u.successRows, 0)} valid rows`,
        icon: <Upload size={17} />,
        accent: chart.primary,
      },
      {
        key: 'Attendance' as ReportCategory,
        label: 'Attendance',
        count: scopedAttendance.length,
        sub: `${scopedAttendance.filter((a) => a.present !== null).length} reported · ${scopedAttendance.filter((a) => a.present === null).length} N/A`,
        icon: <CalendarCheck size={17} />,
        accent: chart.emerald,
      },
      {
        key: 'PACS-Bank' as ReportCategory,
        label: 'PACS-Bank',
        count: scopedPacsBank.length,
        sub: `${scopedPacsBank.filter((p) => p.result !== 'MATCHED').length} exceptions`,
        icon: <GitCompareArrows size={17} />,
        accent: chart.warning,
      },
      {
        key: 'Assets' as ReportCategory,
        label: 'Assets',
        count: scopedAssets.length,
        sub: `${scopedAssets.reduce((s, a) => s + a.quantity, 0)} units`,
        icon: <Package size={17} />,
        accent: chart.info,
      },
      {
        key: 'Files' as ReportCategory,
        label: 'Files',
        count: scopedFiles.length,
        sub: `${scopedFiles.filter((f) => f.overdue && f.status !== 'CLOSED').length} overdue`,
        icon: <FolderKanban size={17} />,
        accent: chart.teal,
      },
    ],
    [chart, scopedAssets, scopedAttendance, scopedComplaints, scopedFiles, scopedPacsBank, scopedUploads],
  );

  const scopedComplaintTrend = useMemo(() => {
    if (roleKey === 'ECOURSE_USER' || isScopeEmpty(effectiveScope)) return [];
    if (scopedComplaints.length === 0) return [];
    if (effectiveScope.type === 'ALL' && districtFilter === 'ALL' && pacsFilter === 'ALL') {
      return CHART_COMPLAINT_TREND;
    }
    const scale = scopedComplaints.length / Math.max(1, complaints.length);
    return CHART_COMPLAINT_TREND.map((pt) => ({
      period: pt.period,
      opened: Math.max(1, Math.round(pt.opened * scale)),
      resolved: Math.max(0, Math.round(pt.resolved * scale)),
    }));
  }, [complaints.length, districtFilter, effectiveScope, pacsFilter, roleKey, scopedComplaints.length]);

  const attendanceChartData = useMemo(
    () =>
      scopedAttendance
        .filter((a) => a.present !== null && a.absent !== null)
        .map((a) => ({
          pacs: a.pacs,
          present: a.present,
          absent: a.absent,
        })),
    [scopedAttendance],
  );

  const bankPie = useMemo(
    () =>
      [
        { name: 'Matched', value: scopedPacsBank.filter((p) => p.result === 'MATCHED').length, color: chart.emerald },
        { name: 'Mismatch', value: scopedPacsBank.filter((p) => p.result === 'MISMATCH').length, color: chart.danger },
        { name: 'Missing Bank', value: scopedPacsBank.filter((p) => p.result === 'MISSING_BANK_RECORD').length, color: chart.warning },
      ].filter((x) => x.value > 0),
    [scopedPacsBank, chart],
  );

  const assetPie = useMemo(
    () =>
      [
        { name: 'Active', value: scopedAssets.filter((a) => a.status === 'ACTIVE').length, color: chart.emerald },
        { name: 'Allocated', value: scopedAssets.filter((a) => a.status === 'ALLOCATED').length, color: chart.primary },
        { name: 'Transferred', value: scopedAssets.filter((a) => a.status === 'TRANSFERRED').length, color: chart.info },
        { name: 'Damaged', value: scopedAssets.filter((a) => a.status === 'DAMAGED').length, color: chart.warning },
        { name: 'Disposed', value: scopedAssets.filter((a) => a.status === 'DISPOSED').length, color: chart.danger },
      ].filter((x) => x.value > 0),
    [scopedAssets, chart],
  );

  const fileChartData = useMemo(() => {
    const map: Record<string, number> = {};
    scopedFiles.forEach((f) => {
      map[f.status] = (map[f.status] || 0) + 1;
    });
    return Object.entries(map).map(([status, count]) => ({ status, count }));
  }, [scopedFiles]);

  const detailedRows = useMemo<ReportTableRow[]>(() => {
    switch (reportType) {
      case 'Complaints':
        return scopedComplaints.map((c) => ({
          id: c.id,
          code: c.ref,
          label: `${c.title} (${c.pacs})`,
          district: c.district,
          metricA: c.priority,
          metricB: c.dueDate,
          status: c.overdue ? 'ESCALATED' : c.status,
        }));
      case 'Uploads':
        return scopedUploads.map((u) => ({
          id: u.id,
          code: u.ref,
          label: u.fileName,
          district: u.jurisdiction,
          metricA: `${u.successRows}/${u.totalRows} OK`,
          metricB: `${u.rejectedRows} rej · ${u.duplicateRows} dup`,
          status: u.status,
        }));
      case 'Attendance':
        return scopedAttendance.map((a) => ({
          id: a.id,
          code: a.date,
          label: `${a.pacs} (${a.society})`,
          district: a.district,
          metricA: a.present === null ? 'API N/A' : `${a.present} present`,
          metricB: a.absent === null ? 'Awaiting Attendance Data' : `${a.absent} absent`,
          status: a.status,
        }));
      case 'PACS-Bank':
        return scopedPacsBank.map((p) => ({
          id: p.id,
          code: p.pacsCode,
          label: `${p.pacsName} · ${p.accountMasked}`,
          district: p.district,
          metricA: `PACS: ${p.pacsStatus}`,
          metricB: `Bank: ${p.bankStatus}`,
          status: p.result,
        }));
      case 'Assets':
        return scopedAssets.map((a) => ({
          id: a.id,
          code: a.assetId,
          label: `${a.name} (${a.pacs})`,
          district: a.district,
          metricA: a.category,
          metricB: `Qty: ${a.quantity}`,
          status: a.status,
        }));
      case 'Files':
        return scopedFiles.map((f) => ({
          id: f.id,
          code: f.fileNumber,
          label: `${f.subject} (${f.currentHolder})`,
          district: f.originDistrict,
          metricA: f.currentDepartment,
          metricB: `Due ${f.dueDate}`,
          status: f.overdue && f.status !== 'CLOSED' ? 'ESCALATED' : f.status,
        }));
    }
  }, [reportType, scopedAssets, scopedAttendance, scopedComplaints, scopedFiles, scopedPacsBank, scopedUploads]);

  const filteredTable = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const list = !q
      ? detailedRows
      : detailedRows.filter((r) =>
          `${r.code} ${r.label} ${r.district} ${r.metricA} ${r.metricB} ${r.status}`.toLowerCase().includes(q),
        );
    const sorted = [...list];
    sorted.sort((a, b) => {
      const va = String(a[sortKey as keyof ReportTableRow] ?? '').toLowerCase();
      const vb = String(b[sortKey as keyof ReportTableRow] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [detailedRows, sortDir, sortKey, tableSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredTable.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredTable.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleDateChange = (which: 'start' | 'end', val: string) => {
    const nextStart = which === 'start' ? val : startDate;
    const nextEnd = which === 'end' ? val : endDate;
    if (which === 'start') setStartDate(val);
    else setEndDate(val);
    if (nextStart && nextEnd && nextEnd < nextStart) {
      setDateError('End date must be on or after the start date.');
    } else {
      setDateError('');
    }
    setPage(1);
  };

  const openExportModal = (fmt: 'EXCEL' | 'PDF') => {
    if (dateError) {
      notify('Please resolve the date range error before exporting.');
      return;
    }
    setExportFormat(fmt);
    setExportTitle(`${reportType} Report — ${districtFilter === 'ALL' ? 'All Authorized Districts' : districtFilter}`);
    setExportNotes('');
    setExportErrors({});
    setExportModalOpen(true);
  };

  const submitExportJob = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!exportTitle.trim() || exportTitle.trim().length < 4) {
      errs.title = 'Enter a report export title (at least 4 characters).';
    }
    if (!exportNotes.trim() || exportNotes.trim().length < 5) {
      errs.notes = 'Enter a brief purpose/audit note for this export.';
    }
    if (Object.keys(errs).length > 0) {
      setExportErrors(errs);
      return;
    }

    const id = `RJ-2026-0${12 + jobs.length}`;
    const scope =
      pacsFilter !== 'ALL'
        ? `${districtFilter} / ${pacsFilter}`
        : districtFilter === 'ALL'
          ? effectiveScope.pacs || effectiveScope.society || effectiveScope.district || 'All Districts'
          : districtFilter;
    setJobs((prev) => [
      {
        id,
        title: exportTitle.trim(),
        type: reportType,
        format: exportFormat,
        scope,
        district: districtFilter === 'ALL' ? effectiveScope.district : districtFilter,
        society: effectiveScope.society,
        pacs: selectedPacsName ?? effectiveScope.pacs,
        rowCount: filteredTable.length,
        requestedAt: 'Just now (demo)',
        status: 'QUEUED',
      },
      ...prev,
    ]);
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Reports',
        action: 'EXPORT_REPORT',
        recordRef: id,
        outcome: 'SUCCESS',
        previousValue: 'none',
        updatedValue: `${exportFormat} ${reportType} (${filteredTable.length} scoped rows · ${scope})`,
      });
    }
    setExportModalOpen(false);
    setHistoryDrawerOpen(true);
    notify(`Simulated: Async ${exportFormat} export ${id} queued (${filteredTable.length} scoped rows, formula-safe).`);
  };

  const columnHeaders = useMemo(() => {
    switch (reportType) {
      case 'Complaints':
        return { code: 'Reference', label: 'Complaint & PACS', district: 'District', metricA: 'Priority', metricB: 'Due Date', status: 'Status' };
      case 'Uploads':
        return { code: 'Batch Ref', label: 'File Name', district: 'Jurisdiction', metricA: 'Valid Rows', metricB: 'Exceptions', status: 'Status' };
      case 'Attendance':
        return { code: 'Date', label: 'PACS & Society', district: 'District', metricA: 'Present', metricB: 'Absent', status: 'Sync Status' };
      case 'PACS-Bank':
        return { code: 'PACS Code', label: 'PACS & Masked Account', district: 'District', metricA: 'PACS Status', metricB: 'Bank Status', status: 'Result' };
      case 'Assets':
        return { code: 'Asset ID', label: 'Asset & PACS', district: 'District', metricA: 'Category', metricB: 'Quantity', status: 'Status' };
      case 'Files':
        return { code: 'File No.', label: 'Subject & Holder', district: 'Origin District', metricA: 'Department', metricB: 'Due Date', status: 'Status' };
    }
  }, [reportType]);

  return (
    <>
      <PageHeader
        title="Reports & Scoped Analytics Builder"
        subtitle={`FR-029–FR-034, FR-079, FR-084 · Period: ${reportingPeriod}`}
        actions={
          <>
            <DemoDataBanner />
            <button type="button" className="btn btn-sm" onClick={() => setHistoryDrawerOpen(true)}>
              <History size={14} /> Export History ({scopedJobs.length})
            </button>
            {hasPerm('reports:export') && (
              <>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => openExportModal('EXCEL')}>
                  <FileSpreadsheet size={14} /> Export Excel
                </button>
                <button type="button" className="btn btn-sm" onClick={() => openExportModal('PDF')}>
                  <Download size={14} /> Export PDF
                </button>
              </>
            )}
          </>
        }
      />

      <Notice variant="info">
        Official PDF branding, report templates &amp; financial year rules are provisional <PendingTag label="PENDING APPROVAL — UQ-13" />. All exports sanitize formulas and redact sensitive bank fields (<code>SEC-04</code>). Totals match your active organizational scope.
      </Notice>

      <div className="kpi-grid">
        <KpiCard
          label="Active Category"
          value={reportType}
          meta={`${filteredTable.length} scoped preview rows`}
          icon={<BarChart3 size={18} />}
          accent={chart.teal}
        />
        <KpiCard
          label="Completed Exports"
          value={scopedJobs.filter((j) => j.status === 'COMPLETED').length}
          meta="Ready in history drawer"
          icon={<FileCheck size={18} />}
          accent={chart.emerald}
          onClick={() => setHistoryDrawerOpen(true)}
        />
        <KpiCard
          label="Queued Exports"
          value={scopedJobs.filter((j) => j.status !== 'COMPLETED').length}
          meta="Async job queue"
          icon={<Clock size={18} />}
          accent={chart.warning}
          onClick={() => setHistoryDrawerOpen(true)}
        />
        <KpiCard
          label="Scoped PACS"
          value={`${scopedMasterPacs.length} / ${DEMO_PACS.length}`}
          meta="Authorized jurisdiction"
          icon={<MapPin size={18} />}
          accent={chart.info}
        />
      </div>

      {/* 6 Domain Category Cards */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <h3 className="card-title">1. Select Report Domain Category (6 Modules)</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
              Counts reflect live scoped records matching current District / PACS / Date filters
            </div>
          </div>
          <Badge variant="info">{reportType} Selected</Badge>
        </div>
        <div className="kpi-grid cols-3" style={{ marginBottom: 0 }}>
          {categoryCards.map((cat) => (
            <KpiCard
              key={cat.key}
              label={cat.label}
              value={cat.count}
              meta={cat.sub}
              icon={cat.icon}
              accent={cat.accent}
              active={reportType === cat.key}
              onClick={() => {
                setReportType(cat.key);
                setPage(1);
              }}
            />
          ))}
        </div>
      </div>

      {/* Filters + Preview Chart + Sortable Table */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <h3 className="card-title">2. Scope Filters &amp; Live Preview — {reportType}</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
              Showing {filteredTable.length} matching records · {startDate} to {endDate}
            </div>
          </div>
          {(districtFilter !== 'ALL' || pacsFilter !== 'ALL' || tableSearch) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setDistrictFilter('ALL');
                setPacsFilter('ALL');
                setTableSearch('');
                setPage(1);
              }}
            >
              <X size={13} /> Reset Filters
            </button>
          )}
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <select
            className="select"
            value={districtFilter}
            onChange={(e) => {
              setDistrictFilter(e.target.value);
              setPacsFilter('ALL');
              setPage(1);
            }}
            aria-label="Filter by district"
          >
            <option value="ALL">All Authorized Districts ({scopedDistrictOptions.length})</option>
            {scopedDistrictOptions.map((d) => (
              <option key={d.district} value={d.district}>{d.district}</option>
            ))}
          </select>
          <select
            className="select"
            value={pacsFilter}
            onChange={(e) => { setPacsFilter(e.target.value); setPage(1); }}
            aria-label="Filter by PACS"
          >
            <option value="ALL">All PACS ({pacsOptions.length})</option>
            {pacsOptions.map((p) => (
              <option key={p.id} value={p.code}>{p.name}</option>
            ))}
          </select>
          <input
            className={`input ${dateError ? 'input-invalid' : ''}`}
            type="date"
            value={startDate}
            onChange={(e) => handleDateChange('start', e.target.value)}
            aria-label="Report start date"
          />
          <input
            className={`input ${dateError ? 'input-invalid' : ''}`}
            type="date"
            value={endDate}
            onChange={(e) => handleDateChange('end', e.target.value)}
            aria-label="Report end date"
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 200px', maxWidth: 280 }}>
            <Filter size={14} style={{ color: 'var(--text-soft)', flexShrink: 0 }} />
            <input
              className="input"
              style={{ width: '100%' }}
              placeholder="Filter preview rows..."
              value={tableSearch}
              onChange={(e) => { setTableSearch(e.target.value); setPage(1); }}
              aria-label="Filter preview rows"
            />
          </div>
        </div>
        {dateError && <div style={{ marginBottom: 12 }}><FieldError error={dateError} /></div>}

        <div style={{ marginBottom: 18 }}>
          <ChartCard
            title={`Interactive Chart Preview — ${reportType}`}
            subtitle={
              reportType === 'Attendance'
                ? 'Reported units only (MISSING & API_UNAVAILABLE excluded from sums per FR-039)'
                : `${filteredTable.length} scoped records included`
            }
            height={250}
          >
            <ResponsiveContainer width="100%" height="100%">
              {reportType === 'Complaints' ? (
                <LineChart data={scopedComplaintTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="period" tick={{ fill: chart.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
                  <Line type="monotone" dataKey="opened" name="Opened" stroke={chart.primary} strokeWidth={2.5} />
                  <Line type="monotone" dataKey="resolved" name="Resolved" stroke={chart.emerald} strokeWidth={2.5} />
                </LineChart>
              ) : reportType === 'Uploads' ? (
                <BarChart data={scopedUploads}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="ref" tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
                  <Bar dataKey="successRows" stackId="a" name="Success" fill={chart.emerald} />
                  <Bar dataKey="rejectedRows" stackId="a" name="Rejected" fill={chart.warning} />
                  <Bar dataKey="duplicateRows" stackId="a" name="Duplicates" fill={chart.info} radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : reportType === 'Attendance' ? (
                <BarChart data={attendanceChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="pacs" tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
                  <Bar dataKey="present" stackId="a" name="Present (Reported)" fill={chart.emerald} />
                  <Bar dataKey="absent" stackId="a" name="Absent (Reported)" fill={chart.danger} radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : reportType === 'PACS-Bank' ? (
                <PieChart>
                  <Pie data={bankPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={84} paddingAngle={3}>
                    {bankPie.map((e) => <Cell key={e.name} fill={e.color} />)}
                  </Pie>
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
                </PieChart>
              ) : reportType === 'Assets' ? (
                <PieChart>
                  <Pie data={assetPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={84} paddingAngle={3}>
                    {assetPie.map((e) => <Cell key={e.name} fill={e.color} />)}
                  </Pie>
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
                </PieChart>
              ) : (
                <BarChart data={fileChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="status" tick={{ fill: chart.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Bar dataKey="count" name="Files" fill={chart.primary} radius={[5, 5, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </ChartCard>
        </div>

        {pagedRows.length === 0 ? (
          <EmptyState
            title="No Report Rows Match Current Filters"
            description="Adjust district, PACS, date range, or search terms to view matching scoped records."
          />
        ) : (
          <>
            <div className="desktop-table-wrap table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label={columnHeaders.code} sortKey="code" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label={columnHeaders.label} sortKey="label" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label={columnHeaders.district} sortKey="district" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label={columnHeaders.metricA} sortKey="metricA" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label={columnHeaders.metricB} sortKey="metricB" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label={columnHeaders.status} sortKey="status" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  </tr>
                </thead>
                <tbody>
                  {pagedRows.map((row) => (
                    <tr key={row.id}>
                      <td><code>{row.code}</code></td>
                      <td><strong>{row.label}</strong></td>
                      <td>{row.district}</td>
                      <td>{row.metricA}</td>
                      <td>{row.metricB}</td>
                      <td><Badge variant={statusVariant(row.status)}>{row.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {pagedRows.map((row) => (
                <div className="mobile-data-card" key={row.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <code>{row.code}</code>
                    <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                  </div>
                  <strong>{row.label}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {row.district} · {row.metricA} · {row.metricB}
                  </div>
                </div>
              ))}
            </div>

            <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={filteredTable.length} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Export History Slide-Over DetailDrawer */}
      <DetailDrawer
        open={historyDrawerOpen}
        onClose={() => setHistoryDrawerOpen(false)}
        title="Scoped Export History"
        subtitle={`${scopedJobs.length} export job${scopedJobs.length === 1 ? '' : 's'} in current jurisdiction`}
        wide
        footer={
          <>
            {hasPerm('reports:export') && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setHistoryDrawerOpen(false);
                  openExportModal('EXCEL');
                }}
              >
                <FileSpreadsheet size={14} /> New Export Job
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => setHistoryDrawerOpen(false)}>
              Close
            </button>
          </>
        }
      >
        <Notice variant="info">
          Exports are strictly scoped to your active role &amp; organizational boundary. Sensitive bank fields remain masked and formula prefixes sanitized.
        </Notice>
        {scopedJobs.length === 0 ? (
          <EmptyState
            title="No Export Jobs in Active Scope"
            description="No historical export jobs exist within your current organizational jurisdiction."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {scopedJobs.map((j) => (
              <div
                key={j.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: 13,
                  background: 'var(--surface-alt)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <code>{j.id}</code>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Badge variant="neutral">{j.format}</Badge>
                    <Badge variant={j.status === 'COMPLETED' ? 'success' : 'warning'}>{j.status}</Badge>
                  </div>
                </div>
                <strong>{j.title}</strong>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Domain: <strong>{j.type}</strong> · Scope: {j.scope} · {j.rowCount} rows
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Requested: {j.requestedAt}</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => notify(`Simulated ${j.format} download notice for ${j.id}: redacted & formula-safe (no real file written).`)}
                  >
                    <Download size={13} /> Download Notice
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </DetailDrawer>

      <Modal
        open={exportModalOpen}
        onClose={() => { setExportModalOpen(false); setExportErrors({}); }}
        title={`Queue Async ${exportFormat} Export (EXPORT_REPORT)`}
        footer={
          <>
            <button type="button" className="btn" onClick={() => { setExportModalOpen(false); setExportErrors({}); }}>
              Cancel
            </button>
            <button type="submit" form="export-report-form" className="btn btn-primary">
              Queue {exportFormat} Export
            </button>
          </>
        }
      >
        <Notice variant="info">
          Exports run asynchronously in production. Formula injection prefixes (<code>=</code>, <code>+</code>, <code>-</code>, <code>@</code>) are neutralized and sensitive bank numbers remain masked.
        </Notice>
        <form id="export-report-form" className="form-grid" onSubmit={submitExportJob} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="export-format">Format</label>
            <select
              id="export-format"
              className="select"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as 'EXCEL' | 'PDF')}
            >
              <option value="EXCEL">EXCEL (.xlsx)</option>
              <option value="PDF">PDF (.pdf)</option>
            </select>
          </div>
          <div className="form-field">
            <label className="form-label">Selected Category &amp; Scoped Rows</label>
            <input className="input" value={`${reportType} (${filteredTable.length} rows)`} readOnly />
          </div>
          <div className="form-field full">
            <label className="form-label" htmlFor="export-title">Export Title *</label>
            <input
              id="export-title"
              className={`input ${exportErrors.title ? 'input-invalid' : ''}`}
              value={exportTitle}
              onChange={(e) => {
                setExportTitle(e.target.value);
                if (exportErrors.title) setExportErrors((p) => ({ ...p, title: '' }));
              }}
              placeholder="Enter descriptive report title..."
            />
            <FieldError error={exportErrors.title} />
          </div>
          <div className="form-field full">
            <label className="form-label" htmlFor="export-notes">Purpose / Audit Remark *</label>
            <textarea
              id="export-notes"
              className={`textarea ${exportErrors.notes ? 'input-invalid' : ''}`}
              value={exportNotes}
              onChange={(e) => {
                setExportNotes(e.target.value);
                if (exportErrors.notes) setExportErrors((p) => ({ ...p, notes: '' }));
              }}
              placeholder="State department review or reporting purpose..."
            />
            <FieldError error={exportErrors.notes} />
          </div>
        </form>
      </Modal>
    </>
  );
};
