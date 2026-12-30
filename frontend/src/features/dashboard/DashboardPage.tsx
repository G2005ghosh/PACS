import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  Building2,
  Users,
  Upload,
  MessageSquareWarning,
  CalendarCheck,
  GitCompareArrows,
  Package,
  FolderKanban,
  ShieldAlert,
  Plus,
  FileSpreadsheet,
  BookOpen,
  ShieldCheck,
  Calendar,
  ArrowRight,
  ArrowLeft,
  ScrollText,
  AlertTriangle,
  KeyRound,
  RefreshCw,
  CheckCircle2,
  Bell,
  Lock,
  FileText,
  Clock,
  Settings,
  CheckSquare,
  Landmark,
  Flame,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import {
  CHART_COMPLAINT_TREND,
  CHART_DISTRICT_DATA,
  DEMO_ATTENDANCE,
  DEMO_BANK_ACCOUNTS,
  DEMO_DISTRICTS,
  DEMO_PACS,
  DEMO_SOCIETIES,
  DEMO_UPLOAD_ROWS,
} from '../../data/demoData';
import { DemoUpload, NavKey, ScopedResource } from '../../types';
import {
  Badge,
  DemoDataBanner,
  EmptyState,
  KpiCard,
  LiveStatusBadge,
  Modal,
  Notice,
  PaginationBar,
  PendingTag,
  SkeletonBlock,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import {
  canAccessNav,
  canVerifySolution,
  evaluateDataScope,
  filterRecordsByScope,
  isScopeEmpty,
  normalizeOrgName,
} from '../../utils/rbac';
import { formatAuditTimestampDisplay, type TimestampStatus } from '../../utils/dateTime';

const DEMO_REFERENCE_DATE = '2026-12-28';

const NOTIFICATION_MODULE_TO_NAV: Record<string, NavKey> = {
  Complaints: 'complaints',
  'Data Upload': 'uploads',
  Solutions: 'solutions',
  'File Movement': 'files',
  Attendance: 'attendance',
  'PACS & Bank': 'pacs-bank-status',
  'Loans & Banks': 'loans-banks',
  'Bank Accounts': 'loans-banks',
  Assets: 'assets',
  Users: 'users',
};

type UrgencyState = 'OVERDUE' | 'APPROACHING_DEADLINE' | 'NORMAL';
type PendingWorkType = 'Complaint' | 'File Movement' | 'Upload Correction';
type WorkSortField = 'dueDate' | 'type' | 'status';
type OperatorReportId =
  | 'pending_work'
  | 'complaints_aging'
  | 'upload_rejections'
  | 'pacs_bank_reconciliation';

interface PendingWorkRow {
  id: string;
  type: PendingWorkType;
  title: string;
  jurisdiction: string;
  district: string;
  status: string;
  overdue: boolean;
  dueDate: string;
  urgency: UrgencyState;
  to: string;
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(`${fromIso}T00:00:00Z`);
  const toMs = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return 999;
  return Math.round((toMs - fromMs) / 86_400_000);
}

function classifyUrgency(dueDate: string, overdue: boolean, status: string): UrgencyState {
  if (status === 'CLOSED' || status === 'COMPLETED') return 'NORMAL';
  if (overdue) return 'OVERDUE';
  const diffDays = daysBetweenIso(DEMO_REFERENCE_DATE, dueDate);
  if (diffDays < 0) return 'OVERDUE';
  if (diffDays <= 3) return 'APPROACHING_DEADLINE';
  return 'NORMAL';
}

function resolveUploadScopeResource(u: DemoUpload): ScopedResource {
  const normJurisdiction = normalizeOrgName(u.jurisdiction);
  const matchedPacs = DEMO_PACS.find(
    (p) =>
      normalizeOrgName(p.name) === normJurisdiction ||
      normalizeOrgName(p.code) === normJurisdiction,
  );
  if (matchedPacs) {
    return {
      module: 'uploads',
      district: matchedPacs.district,
      society: matchedPacs.society,
      pacs: matchedPacs.name,
      pacsCode: matchedPacs.code,
      jurisdiction: u.jurisdiction,
    };
  }
  const matchedSociety = DEMO_SOCIETIES.find(
    (s) =>
      normalizeOrgName(s.name) === normJurisdiction ||
      normalizeOrgName(s.code) === normJurisdiction,
  );
  if (matchedSociety) {
    return {
      module: 'uploads',
      district: matchedSociety.district,
      society: matchedSociety.name,
      jurisdiction: u.jurisdiction,
    };
  }
  return {
    module: 'uploads',
    district: u.jurisdiction,
    jurisdiction: u.jurisdiction,
  };
}

function timestampBadgeVariant(
  status: TimestampStatus,
): 'success' | 'neutral' | 'warning' | 'danger' {
  switch (status) {
    case 'CANONICAL':
      return 'success';
    case 'LEGACY_LOCAL':
      return 'neutral';
    case 'MISSING':
      return 'warning';
    case 'INVALID':
      return 'danger';
  }
}

export const DashboardPage: React.FC = () => {
  const {
    session,
    isCentralAdmin,
    isPreviewingOtherRole,
    setPreviewRole,
    roleKey,
    role,
    effectiveScope,
    hasPerm,
    canAccessRecord,
    users,
    complaints,
    uploads,
    setUploads,
    files,
    assets,
    pacsBank,
    notifications,
    setNotifications,
    solutions,
    auditLogs,
    auditStreamStatus,
    notify,
    recordAuditDemo,
  } = useApp();
  const navigate = useNavigate();
  const ct = useChartTheme();

  const [viewState, setViewState] = useState<'normal' | 'loading' | 'empty' | 'error'>('normal');
  const [workSearch, setWorkSearch] = useState('');
  const [workTypeFilter, setWorkTypeFilter] = useState<'ALL' | PendingWorkType>('ALL');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | 'OVERDUE' | 'APPROACHING_DEADLINE'>('ALL');
  const [sortField, setSortField] = useState<WorkSortField>('dueDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [districtHighlight, setDistrictHighlight] = useState<string>('ALL');
  const [workPage, setWorkPage] = useState(1);
  const [activeKpiSection, setActiveKpiSection] = useState<string | null>(null);

  // Operator H: Correction & Re-upload Demo Modal State
  const [reuploadModalOpen, setReuploadModalOpen] = useState(false);
  const [reuploadBatchRef, setReuploadBatchRef] = useState('UPL-2026-0041');
  const [reuploadFileName, setReuploadFileName] = useState('eastport_pacs_q4_corrected_demo.xlsx');
  const [reuploadNote, setReuploadNote] = useState('Fixed missing contact email on row 12 and removed duplicate PACS-101 row 19.');

  // Operator M: Simulated Scope-Aware Reports State
  const [selectedReport, setSelectedReport] = useState<OperatorReportId>('pending_work');
  const [reportDateRange, setReportDateRange] = useState<'7d' | '30d' | 'q4'>('30d');
  const [reportPreviewOpen, setReportPreviewOpen] = useState(false);

  const workPageSize = 5;

  const subject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const scopeIsEmpty = useMemo(() => isScopeEmpty(effectiveScope), [effectiveScope]);

  // Scoped datasets (strictly derived from effectiveScope via filterRecordsByScope)
  const scopedUsers = useMemo(
    () =>
      filterRecordsByScope(subject, users, (u) => ({
        module: 'users',
        district: u.district,
        society: u.society,
        pacs: u.pacs,
        department: u.department,
        loginId: u.loginId,
      })),
    [subject, users],
  );

  const scopedComplaints = useMemo(
    () =>
      filterRecordsByScope(subject, complaints, (c) => ({
        module: 'complaints',
        district: c.district,
        society: c.society,
        pacs: c.pacs,
      })),
    [subject, complaints],
  );

  const scopedComplaintRefs = useMemo(
    () => new Set(scopedComplaints.map((c) => c.ref)),
    [scopedComplaints],
  );

  const scopedSolutions = useMemo(() => {
    if (scopeIsEmpty) return [];
    if (effectiveScope.type === 'ALL') return solutions;
    return solutions.filter((s) => scopedComplaintRefs.has(s.complaintRef));
  }, [effectiveScope.type, scopeIsEmpty, scopedComplaintRefs, solutions]);

  const scopedUploads = useMemo(
    () => filterRecordsByScope(subject, uploads, resolveUploadScopeResource),
    [subject, uploads],
  );

  const scopedFiles = useMemo(
    () =>
      filterRecordsByScope(subject, files, (f) => {
        const normPacs = normalizeOrgName(f.originPacs);
        const pacsMatch = DEMO_PACS.find(
          (p) => normalizeOrgName(p.name) === normPacs || normalizeOrgName(p.code) === normPacs,
        );
        return {
          module: 'files',
          district: f.originDistrict,
          originDistrict: f.originDistrict,
          originPacs: f.originPacs,
          pacs: f.originPacs,
          society: pacsMatch?.society,
          currentHolder: f.currentHolder,
          currentDepartment: f.currentDepartment,
          movements: f.movements,
        };
      }),
    [subject, files],
  );

  const scopedAssets = useMemo(
    () =>
      filterRecordsByScope(subject, assets, (a) => ({
        module: 'assets',
        district: a.district,
        society: a.society,
        pacs: a.pacs,
      })),
    [subject, assets],
  );

  const scopedPacsBank = useMemo(
    () =>
      filterRecordsByScope(subject, pacsBank, (pb) => ({
        module: 'pacs_bank_status',
        district: pb.district,
        society: pb.society,
        pacs: pb.pacsName,
        pacsCode: pb.pacsCode,
      })),
    [subject, pacsBank],
  );

  const scopedAttendance = useMemo(
    () =>
      filterRecordsByScope(subject, DEMO_ATTENDANCE, (at) => ({
        module: 'attendance',
        district: at.district,
        society: at.society,
        pacs: at.pacs,
      })),
    [subject],
  );

  const scopedBankAccounts = useMemo(
    () =>
      filterRecordsByScope(subject, DEMO_BANK_ACCOUNTS, (ba) => ({
        module: 'bank_accounts',
        ownerType: ba.ownerType,
        ownerName: ba.ownerName,
        district: ba.district,
        society: ba.society,
        pacs: ba.ownerType === 'PACS' ? ba.ownerName : undefined,
      })),
    [subject],
  );

  const scopedPacsMaster = useMemo(
    () =>
      filterRecordsByScope(subject, DEMO_PACS, (p) => ({
        module: 'pacs',
        district: p.district,
        society: p.society,
        pacs: p.name,
        pacsCode: p.code,
      })),
    [subject],
  );

  const scopedSocieties = useMemo(
    () =>
      filterRecordsByScope(subject, DEMO_SOCIETIES, (s) => ({
        module: 'societies',
        district: s.district,
        society: s.name,
      })),
    [subject],
  );

  const scopedDistricts = useMemo(
    () =>
      filterRecordsByScope(subject, DEMO_DISTRICTS, (d) => ({
        module: 'districts',
        district: d.name,
      })),
    [subject],
  );

  const scopedChartDistricts = useMemo(
    () =>
      filterRecordsByScope(subject, CHART_DISTRICT_DATA, (d) => ({
        module: 'dashboard',
        district: d.district,
      })),
    [subject],
  );

  const scopedNotifications = useMemo(() => {
    if (isScopeEmpty(effectiveScope)) return [];

    return notifications.filter((n) => {
      // PRM-06 self-notification check anchored to effectiveScope
      const selfOk = canAccessRecord({
        module: 'notifications',
        loginId: effectiveScope.loginId,
        userId: effectiveScope.userFullName,
      });
      if (!selfOk) return false;

      // e-Course / COURSE_ONLY isolation from operational PACS alerts
      const targetNav = NOTIFICATION_MODULE_TO_NAV[n.module];
      if (roleKey === 'ECOURSE_USER' || effectiveScope.type === 'COURSE_ONLY') {
        if (targetNav) return false;
      } else if (targetNav && !canAccessNav(role, targetNav, effectiveScope)) {
        return false;
      }

      if (effectiveScope.type === 'ALL') return true;

      // Exclude alerts linked to out-of-scope complaints, uploads, files, assets, or PACS-bank rows
      const linkedComplaint = complaints.find((c) => c.ref === n.ref);
      if (linkedComplaint) {
        return canAccessRecord({
          module: 'complaints',
          district: linkedComplaint.district,
          society: linkedComplaint.society,
          pacs: linkedComplaint.pacs,
        });
      }

      const linkedUpload = uploads.find((u) => u.ref === n.ref);
      if (linkedUpload) {
        return canAccessRecord(resolveUploadScopeResource(linkedUpload));
      }

      const linkedFile = files.find((f) => f.fileNumber === n.ref);
      if (linkedFile) {
        const normPacs = normalizeOrgName(linkedFile.originPacs);
        const pacsMatch = DEMO_PACS.find(
          (p) => normalizeOrgName(p.name) === normPacs || normalizeOrgName(p.code) === normPacs,
        );
        return canAccessRecord({
          module: 'files',
          district: linkedFile.originDistrict,
          originDistrict: linkedFile.originDistrict,
          originPacs: linkedFile.originPacs,
          pacs: linkedFile.originPacs,
          society: pacsMatch?.society,
          currentHolder: linkedFile.currentHolder,
          currentDepartment: linkedFile.currentDepartment,
          movements: linkedFile.movements,
        });
      }

      const linkedAsset = assets.find((a) => a.assetId === n.ref);
      if (linkedAsset) {
        return canAccessRecord({
          module: 'assets',
          district: linkedAsset.district,
          society: linkedAsset.society,
          pacs: linkedAsset.pacs,
        });
      }

      const linkedPb = pacsBank.find((p) => p.pacsCode === n.ref || p.id === n.ref);
      if (linkedPb) {
        return canAccessRecord({
          module: 'pacs_bank_status',
          district: linkedPb.district,
          society: linkedPb.society,
          pacs: linkedPb.pacsName,
          pacsCode: linkedPb.pacsCode,
        });
      }

      return true;
    });
  }, [
    assets,
    canAccessRecord,
    complaints,
    effectiveScope,
    files,
    notifications,
    pacsBank,
    role,
    roleKey,
    uploads,
  ]);

  // Derived scoped metrics
  const activeUsersCount = scopedUsers.filter((u) => u.status === 'ACTIVE').length;
  const lockedUsersCount = scopedUsers.filter((u) => u.status === 'LOCKED').length;
  const pendingComplaints = scopedComplaints.filter((c) => c.status !== 'CLOSED');
  const overdueComplaints = scopedComplaints.filter((c) => c.overdue && c.status !== 'CLOSED');
  const escalatedComplaints = scopedComplaints.filter((c) => c.status === 'ESCALATED');
  const resolvedComplaints = scopedComplaints.filter((c) => c.status === 'CLOSED');
  const pendingFiles = scopedFiles.filter((f) => f.status !== 'CLOSED');
  const overdueFiles = scopedFiles.filter((f) => f.overdue && f.status !== 'CLOSED');
  const mismatchedBank = scopedPacsBank.filter((p) => p.result !== 'MATCHED');
  const matchedBank = scopedPacsBank.filter((p) => p.result === 'MATCHED');
  const uploadCorrectionBatches = scopedUploads.filter(
    (u) => u.rejectedRows > 0 || u.duplicateRows > 0 || u.status === 'FAILED' || u.status === 'PARTIAL',
  );
  const rejectedUploads = scopedUploads.reduce((sum, u) => sum + u.rejectedRows, 0);
  const duplicateUploads = scopedUploads.reduce((sum, u) => sum + u.duplicateRows, 0);
  const completedUploads = scopedUploads.filter((u) => u.status === 'COMPLETED').length;
  const damagedAssets = scopedAssets.filter((a) => a.status === 'DAMAGED').length;
  const allocatedAssets = scopedAssets.filter((a) => a.status === 'ALLOCATED').length;
  const pendingSolutions = scopedSolutions.filter((s) => s.verificationStatus === 'PENDING');
  const activeActorName = effectiveScope.userFullName ?? session?.fullName;

  // PRM-01 File Dual-Scope Breakdown (Originating in Scope vs Held/Forwarded to Desk/Dept)
  const fileDualScopeStats = useMemo(() => {
    let originatingCount = 0;
    let heldByDeskOrDeptCount = 0;

    scopedFiles.forEach((f) => {
      const normPacs = normalizeOrgName(f.originPacs);
      const pacsMatch = DEMO_PACS.find(
        (p) => normalizeOrgName(p.name) === normPacs || normalizeOrgName(p.code) === normPacs,
      );
      const originAllowed = evaluateDataScope(subject, {
        module: 'files_origin',
        district: f.originDistrict,
        originDistrict: f.originDistrict,
        originPacs: f.originPacs,
        pacs: f.originPacs,
        society: pacsMatch?.society,
      }).allowed;
      const holderMatch = Boolean(
        (effectiveScope.userFullName &&
          normalizeOrgName(effectiveScope.userFullName) === normalizeOrgName(f.currentHolder)) ||
          (effectiveScope.department &&
            normalizeOrgName(effectiveScope.department) === normalizeOrgName(f.currentDepartment)),
      );
      if (originAllowed) originatingCount += 1;
      if (holderMatch) heldByDeskOrDeptCount += 1;
    });

    return {
      originatingCount,
      heldByDeskOrDeptCount,
      pendingAck: scopedFiles.filter((f) => f.status === 'FORWARDED').length,
      inProcess: scopedFiles.filter((f) => f.status === 'IN_PROCESS').length,
      overdue: overdueFiles.length,
      closed: scopedFiles.filter((f) => f.status === 'CLOSED').length,
    };
  }, [effectiveScope.department, effectiveScope.userFullName, overdueFiles.length, scopedFiles, subject]);

  const pieColors = [ct.danger, ct.warning, ct.primary, ct.emerald];

  const complaintPie = useMemo(() => {
    return [
      { name: 'Escalated', value: escalatedComplaints.length, filterStatus: 'ESCALATED' },
      { name: 'In Process', value: scopedComplaints.filter((c) => ['UNDER_PROCESS', 'ASSIGNED', 'REGISTERED'].includes(c.status)).length, filterStatus: 'UNDER_PROCESS' },
      { name: 'Solution Sub.', value: scopedComplaints.filter((c) => c.status === 'SOLUTION_SUBMITTED').length, filterStatus: 'SOLUTION_SUBMITTED' },
      { name: 'Closed', value: resolvedComplaints.length, filterStatus: 'CLOSED' },
    ].filter((d) => d.value > 0);
  }, [escalatedComplaints.length, scopedComplaints, resolvedComplaints.length]);

  const uploadChartData = useMemo(
    () =>
      scopedUploads.map((u) => ({
        ref: u.ref.replace('UPL-2026-', '#'),
        imported: u.successRows,
        rejected: u.rejectedRows,
        duplicate: u.duplicateRows,
      })),
    [scopedUploads],
  );

  const pacsBreakdownChartData = useMemo(() => {
    return scopedPacsMaster.map((p) => {
      const pacsComplaints = scopedComplaints.filter((c) => normalizeOrgName(c.pacs) === normalizeOrgName(p.name));
      return {
        pacs: p.code,
        fullName: p.name,
        open: pacsComplaints.filter((c) => c.status !== 'CLOSED').length,
        overdue: pacsComplaints.filter((c) => c.overdue && c.status !== 'CLOSED').length,
        closed: pacsComplaints.filter((c) => c.status === 'CLOSED').length,
      };
    });
  }, [scopedComplaints, scopedPacsMaster]);

  const allPendingWorkRows: PendingWorkRow[] = useMemo(() => {
    const rows: PendingWorkRow[] = [
      ...pendingComplaints.map((c) => ({
        id: c.ref,
        type: 'Complaint' as const,
        title: c.title,
        jurisdiction: `${c.district} · ${c.pacs}`,
        district: c.district,
        status: c.status,
        overdue: c.overdue,
        dueDate: c.dueDate,
        urgency: classifyUrgency(c.dueDate, c.overdue, c.status),
        to: `/complaints?record=${encodeURIComponent(c.ref)}`,
      })),
      ...pendingFiles.map((f) => ({
        id: f.fileNumber,
        type: 'File Movement' as const,
        title: f.subject,
        jurisdiction: `${f.originDistrict} · ${f.currentDepartment}`,
        district: f.originDistrict,
        status: f.status,
        overdue: f.overdue,
        dueDate: f.dueDate,
        urgency: classifyUrgency(f.dueDate, f.overdue, f.status),
        to: `/files?record=${encodeURIComponent(f.fileNumber)}`,
      })),
      ...uploadCorrectionBatches.map((u) => {
        const uploadDue = '2026-12-29';
        return {
          id: u.ref,
          type: 'Upload Correction' as const,
          title: `${u.fileName} (${u.rejectedRows} rej, ${u.duplicateRows} dup)`,
          jurisdiction: u.jurisdiction,
          district: u.jurisdiction,
          status: u.status,
          overdue: false,
          dueDate: uploadDue,
          urgency: classifyUrgency(uploadDue, false, u.status),
          to: '/uploads',
        };
      }),
    ];
    return rows;
  }, [pendingComplaints, pendingFiles, uploadCorrectionBatches]);

  const filteredSortedWorkRows = useMemo(() => {
    const filtered = allPendingWorkRows.filter((r) => {
      const q = workSearch.trim().toLowerCase();
      const matchText =
        !q || `${r.id} ${r.type} ${r.title} ${r.jurisdiction} ${r.status}`.toLowerCase().includes(q);
      const matchType = workTypeFilter === 'ALL' || r.type === workTypeFilter;
      const matchUrgency = urgencyFilter === 'ALL' || r.urgency === urgencyFilter;
      const matchDistrict =
        districtHighlight === 'ALL' ||
        r.district.toLowerCase().includes(districtHighlight.toLowerCase()) ||
        r.jurisdiction.toLowerCase().includes(districtHighlight.toLowerCase());
      return matchText && matchType && matchUrgency && matchDistrict;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'dueDate') {
        cmp = a.dueDate.localeCompare(b.dueDate);
      } else if (sortField === 'type') {
        cmp = a.type.localeCompare(b.type);
      } else if (sortField === 'status') {
        cmp = a.status.localeCompare(b.status);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [allPendingWorkRows, districtHighlight, sortDir, sortField, urgencyFilter, workSearch, workTypeFilter]);

  const pagedWorkRows = filteredSortedWorkRows.slice(
    (workPage - 1) * workPageSize,
    workPage * workPageSize,
  );

  const importantAlerts = useMemo(() => {
    const items: { id: string; label: string; detail: string; severity: 'danger' | 'warning'; to: string }[] = [];
    overdueComplaints.forEach((c) => {
      items.push({
        id: c.id,
        label: `Overdue Complaint · ${c.ref}`,
        detail: `${c.title} (${c.district}, due ${c.dueDate})`,
        severity: 'danger',
        to: `/complaints?record=${encodeURIComponent(c.ref)}`,
      });
    });
    overdueFiles.forEach((f) => {
      items.push({
        id: f.id,
        label: `Overdue File · ${f.fileNumber}`,
        detail: `${f.subject} held by ${f.currentHolder}`,
        severity: 'warning',
        to: `/files?record=${encodeURIComponent(f.fileNumber)}`,
      });
    });
    mismatchedBank.forEach((pb) => {
      items.push({
        id: pb.id,
        label: `PACS / Bank ${pb.result} · ${pb.pacsCode}`,
        detail: `${pb.pacsName}: PACS ${pb.pacsStatus} vs Bank ${pb.bankStatus}`,
        severity: 'warning',
        to: `/pacs-bank-status?record=${encodeURIComponent(pb.pacsCode)}`,
      });
    });
    return items;
  }, [overdueComplaints, overdueFiles, mismatchedBank]);

  const toggleSort = (field: string) => {
    const typed = field as WorkSortField;
    if (sortField === typed) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(typed);
      setSortDir('asc');
    }
    setWorkPage(1);
  };

  const scrollToSection = (sectionId: string) => {
    setActiveKpiSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const toggleNotificationRead = (notifId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, read: !n.read } : n)),
    );
  };

  const handleSimulatedReupload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPerm('uploads:reupload')) return;
    if (!reuploadFileName.trim()) {
      notify('Enter a demo corrected filename before simulating re-upload.');
      return;
    }
    const nextRef = `UPL-2026-CORR-${Math.floor(100 + Math.random() * 900)}`;
    const newBatch: DemoUpload = {
      id: `up-corr-${Date.now()}`,
      ref: nextRef,
      fileName: reuploadFileName.trim(),
      entityType: `Correction Re-upload for ${reuploadBatchRef} [Demo]`,
      uploadedBy: session?.fullName ?? 'Operator Preview (Demo)',
      jurisdiction: effectiveScope.district ?? 'Eastport',
      uploadedAt: '2026-12-28 10:15',
      status: 'VALIDATING',
      totalRows: 16,
      successRows: 0,
      rejectedRows: 0,
      duplicateRows: 0,
      failedRows: 0,
      attachments: [
        {
          id: `att-corr-${Date.now()}`,
          fileName: reuploadFileName.trim(),
          sizeLabel: '112 KB',
          scanStatus: 'PENDING',
        },
      ],
    };
    setUploads((prev) => [newBatch, ...prev]);
    recordAuditDemo({
      actor: session?.fullName ?? 'Operator Preview (Demo)',
      role: roleKey,
      module: 'Data Upload',
      action: 'DEMO_CORRECTION_REUPLOAD_QUEUED',
      recordRef: nextRef,
      outcome: 'SUCCESS',
      previousValue: reuploadBatchRef,
      updatedValue: `${reuploadFileName.trim()} (scanStatus=PENDING)`,
    });
    setReuploadModalOpen(false);
    notify(`Simulated correction batch ${nextRef} queued in scan-pending state (no real file uploaded).`);
  };

  const operatorReportConfig = useMemo(() => {
    const rangeMultiplier = reportDateRange === '7d' ? 0.6 : 1;
    switch (selectedReport) {
      case 'pending_work': {
        const rows = filteredSortedWorkRows.slice(0, Math.max(1, Math.round(filteredSortedWorkRows.length * rangeMultiplier)));
        return {
          title: 'Pending Work Summary (Scoped)',
          count: rows.length,
          summary: `${overdueComplaints.length + overdueFiles.length} overdue · ${rows.filter((r) => r.urgency === 'APPROACHING_DEADLINE').length} approaching deadline`,
          rows: rows.map((r) => ({ col1: r.id, col2: r.type, col3: r.title, col4: r.urgency })),
          headers: ['Reference', 'Category', 'Item', 'Urgency'],
        };
      }
      case 'complaints_aging': {
        const rows = scopedComplaints;
        return {
          title: 'Scoped Complaints & SLA Aging',
          count: rows.length,
          summary: `${pendingComplaints.length} open · ${overdueComplaints.length} overdue · ${pendingSolutions.length} solutions awaiting verification`,
          rows: rows.map((c) => ({ col1: c.ref, col2: c.pacs, col3: c.status, col4: `Due ${c.dueDate}` })),
          headers: ['Complaint Ref', 'PACS', 'Status', 'Due Date'],
        };
      }
      case 'upload_rejections': {
        const rows = uploadCorrectionBatches;
        return {
          title: 'Upload Rejection & Duplicate Summary',
          count: rows.length,
          summary: `${rejectedUploads} rejected rows · ${duplicateUploads} duplicate rows across scoped batches`,
          rows: rows.map((u) => ({ col1: u.ref, col2: u.fileName, col3: `${u.rejectedRows} rej / ${u.duplicateRows} dup`, col4: u.status })),
          headers: ['Batch Ref', 'File Name', 'Counts', 'Status'],
        };
      }
      case 'pacs_bank_reconciliation':
      default: {
        const rows = scopedPacsBank;
        return {
          title: 'PACS & Bank Reconciliation (Read-Only)',
          count: rows.length,
          summary: `${matchedBank.length} matched · ${mismatchedBank.length} mismatch/missing (zero auto-mutation)`,
          rows: rows.map((pb) => ({ col1: pb.pacsCode, col2: pb.accountMasked, col3: `${pb.pacsStatus} vs ${pb.bankStatus}`, col4: pb.result })),
          headers: ['PACS Code', 'Masked Account', 'PACS vs Bank', 'Comparison'],
        };
      }
    }
  }, [
    duplicateUploads,
    filteredSortedWorkRows,
    matchedBank.length,
    mismatchedBank.length,
    overdueComplaints.length,
    overdueFiles.length,
    pendingComplaints.length,
    pendingSolutions.length,
    rejectedUploads,
    reportDateRange,
    scopedComplaints,
    scopedPacsBank,
    selectedReport,
    uploadCorrectionBatches,
  ]);

  const renderHero = (subtitleOverride?: string, titleOverride?: string) => (
    <section className="hero-banner">
      <div style={{ zIndex: 1 }}>
        <h1 className="hero-title">{titleOverride ?? role.label}</h1>
        <p className="hero-subtitle">{subtitleOverride ?? role.description}</p>
        <div className="hero-meta-row">
          <span className="hero-pill"><ShieldCheck size={13} /> {role.scopeBadge}</span>
          <span className="hero-pill"><Calendar size={13} /> Snapshot: Dec 28, 2026</span>
          <DemoDataBanner />
          {role.isProvisional && <span className="hero-pill">PROVISIONAL / PENDING APPROVAL</span>}
        </div>
      </div>
      <div className="hero-state-bar" role="group" aria-label="Dashboard demo view state">
        {(['normal', 'loading', 'empty', 'error'] as const).map((st) => (
          <button
            key={st}
            type="button"
            className={`hero-state-btn ${viewState === st ? 'active' : ''}`}
            onClick={() => setViewState(st)}
          >
            {st.charAt(0).toUpperCase() + st.slice(1)}
          </button>
        ))}
      </div>
    </section>
  );

  if (viewState === 'loading') {
    return (
      <>
        {renderHero('Simulated loading skeleton state')}
        <div className="kpi-grid cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="card"><SkeletonBlock rows={2} /></div>
          ))}
        </div>
        <div className="grid-2">
          <div className="card"><SkeletonBlock rows={5} /></div>
          <div className="card"><SkeletonBlock rows={5} /></div>
        </div>
        <div className="card"><SkeletonBlock rows={5} /></div>
      </>
    );
  }

  if (viewState === 'empty') {
    return (
      <>
        {renderHero('Simulated empty-data state — dashboards never fabricate zeros')}
        <div className="card">
          <EmptyState
            title="No records available for this jurisdiction"
            description="When no live records exist or an external API is not configured, dashboards display an explicit empty state rather than fabricated zeros."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setViewState('normal')}>
                Return to Demo Data
              </button>
            }
          />
        </div>
      </>
    );
  }

  if (viewState === 'error') {
    return (
      <>
        {renderHero('Simulated API error state')}
        <Notice variant="danger">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>Unable to load live dashboard metrics (DEMO ERROR STATE).</strong> Request ID: <code>req-demo-err-500</code>.
              No fabricated fallback figures are shown.
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setViewState('normal')}>
              Retry
            </button>
          </div>
        </Notice>
      </>
    );
  }

  const renderPendingWorkCard = (title = 'My Pending Work') => (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{title} ({filteredSortedWorkRows.length} scoped items)</h3>
          {districtHighlight !== 'ALL' && (
            <div style={{ fontSize: 12, color: 'var(--primary)', marginTop: 2 }}>
              Filtered by selection: <strong>{districtHighlight}</strong>{' '}
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: 22, padding: '1px 7px', marginLeft: 6 }}
                onClick={() => { setDistrictHighlight('ALL'); setWorkPage(1); }}
              >
                Reset
              </button>
            </div>
          )}
        </div>
        <div className="filter-bar">
          <input
            className="input"
            placeholder="Search ref, type, title..."
            value={workSearch}
            onChange={(e) => { setWorkSearch(e.target.value); setWorkPage(1); }}
            style={{ minWidth: 190 }}
          />
          <select
            className="select"
            value={workTypeFilter}
            onChange={(e) => { setWorkTypeFilter(e.target.value as typeof workTypeFilter); setWorkPage(1); }}
            aria-label="Filter pending work by type"
          >
            <option value="ALL">All Work Types</option>
            <option value="Complaint">Complaints</option>
            <option value="File Movement">File Movement</option>
            <option value="Upload Correction">Upload Corrections</option>
          </select>
        </div>
      </div>

      {pagedWorkRows.length === 0 ? (
        <EmptyState
          title="No pending work matches your filter"
          description="Adjust the search query, type filter, or chart selection."
          action={
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => { setWorkSearch(''); setWorkTypeFilter('ALL'); setDistrictHighlight('ALL'); setWorkPage(1); }}
            >
              Clear Filters
            </button>
          }
        />
      ) : (
        <>
          <div className="desktop-table-wrap table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <SortableTh label="Type" sortKey="type" activeKey={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <th>Title</th>
                  <th>Jurisdiction</th>
                  <SortableTh label="Due" sortKey="dueDate" activeKey={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh label="Status" sortKey="status" activeKey={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pagedWorkRows.map((row) => (
                  <tr key={`${row.type}-${row.id}`}>
                    <td><strong>{row.id}</strong></td>
                    <td><Badge variant="info">{row.type}</Badge></td>
                    <td>{row.title}</td>
                    <td>{row.jurisdiction}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{row.dueDate}</td>
                    <td>
                      <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                      {row.urgency === 'OVERDUE' && <> <Badge variant="danger">OVERDUE</Badge></>}
                      {row.urgency === 'APPROACHING_DEADLINE' && <> <Badge variant="warning">APPROACHING DEADLINE</Badge></>}
                    </td>
                    <td>
                      <button type="button" className="btn btn-sm" onClick={() => navigate(row.to)}>
                        Open <ArrowRight size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mobile-cards">
            {pagedWorkRows.map((row) => (
              <div className="mobile-data-card" key={`${row.type}-${row.id}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                  <strong>{row.id}</strong>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                    {row.urgency === 'OVERDUE' && <Badge variant="danger">OVERDUE</Badge>}
                    {row.urgency === 'APPROACHING_DEADLINE' && <Badge variant="warning">APPROACHING DEADLINE</Badge>}
                  </div>
                </div>
                <div>{row.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.type} · {row.jurisdiction} · Due {row.dueDate}</div>
                <button type="button" className="btn btn-sm" onClick={() => navigate(row.to)}>Open</button>
              </div>
            ))}
          </div>

          <PaginationBar page={workPage} pageSize={workPageSize} total={filteredSortedWorkRows.length} onPageChange={setWorkPage} />
        </>
      )}
    </div>
  );

  const renderAttendanceCard = (title = 'Attendance Status') => (
    <div className="card">
      <div className="card-header">
        <h3 className="card-title">{title} <PendingTag label="UQ-07" /></h3>
        <button type="button" className="btn btn-sm" onClick={() => navigate('/attendance')}>Attendance</button>
      </div>
      <Notice variant="warning">
        External Attendance API is not yet configured. Missing or unavailable units display <strong>Awaiting Attendance Data (API N/A)</strong> — never <strong>0</strong>.
      </Notice>
      <div className="desktop-table-wrap table-wrap" style={{ marginTop: 10 }}>
        <table className="data-table">
          <thead><tr><th>PACS</th><th>Present / Absent</th><th>Status</th></tr></thead>
          <tbody>
            {scopedAttendance.map((a) => (
              <tr key={a.id}>
                <td><strong>{a.pacs}</strong></td>
                <td>{a.present === null || a.status === 'MISSING' || a.status === 'API_UNAVAILABLE' ? 'Awaiting Attendance Data (API N/A)' : `${a.present} / ${a.absent}`}</td>
                <td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mobile-cards" style={{ marginTop: 10 }}>
        {scopedAttendance.map((a) => (
          <div className="mobile-data-card" key={a.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
              <strong>{a.pacs}</strong>
              <Badge variant={statusVariant(a.status)}>{a.status}</Badge>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Present / Absent: {a.present === null || a.status === 'MISSING' || a.status === 'API_UNAVAILABLE' ? 'Awaiting Attendance Data (API N/A)' : `${a.present} / ${a.absent}`}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // =========================================================================
  // ROLE 6: ECOURSE_USER (COURSE_ONLY [PENDING UQ-02]) — Course-Only Isolated
  // =========================================================================
  if (roleKey === 'ECOURSE_USER') {
    const courses = effectiveScope.assignedCourseIds ?? [];
    if (scopeIsEmpty || courses.length === 0) {
      return (
        <>
          {renderHero('Course-Only fail-closed guard active', 'e-Course Learning Portal')}
          <Notice variant="danger">
            <strong>Access Denied (SCOPE_EMPTY_DENIED):</strong> No assigned courses configured for this <code>COURSE_ONLY</code> account. Operational modules remain isolated and inaccessible.
          </Notice>
        </>
      );
    }

    return (
      <>
        {renderHero('Course-Only Isolated Shell · Zero operational PACS, bank, complaint, asset, or file access', 'e-Course Learning Portal')}
        <Notice variant="info">
          <strong>e-Course Module Placeholder</strong> <PendingTag label="PENDING APPROVAL — UQ-02" /> — Strictly isolated to assigned training courses and <code>SELF</code>-scoped notifications.
        </Notice>
        <div className="kpi-grid cols-3">
          <KpiCard label="Assigned Courses" value={courses.length} meta={courses.join(', ')} icon={<BookOpen size={18} />} accent={ct.primary} />
          <KpiCard label="Course Progress" value="—" meta="Pending UQ-02 syllabus API" icon={<Clock size={18} />} accent={ct.teal} />
          <KpiCard
            label="Unread Notifications"
            value={scopedNotifications.filter((n) => !n.read).length}
            meta="Self-scoped alerts only"
            icon={<Bell size={18} />}
            accent={ct.warning}
            onClick={() => navigate('/notifications')}
          />
        </div>
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Assigned Courses <PendingTag label="UQ-02" /></h3>
              <Badge variant="info">{courses.length} Assigned</Badge>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {courses.map((courseId) => (
                <div
                  key={courseId}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--surface-alt)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{courseId} — Cooperative Banking &amp; PACS Compliance</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      Module outline &amp; LMS completion tracking awaiting UQ-02 specification
                    </div>
                  </div>
                  <Badge variant="pending">PENDING UQ-02</Badge>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Self-Scoped Notifications ({scopedNotifications.length})</h3>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/notifications')}>Open Inbox</button>
            </div>
            {scopedNotifications.length === 0 ? (
              <EmptyState title="No personal notifications" description="Course reminders will appear here when issued." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {scopedNotifications.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: '10px 12px',
                      border: '1px solid var(--border)',
                      borderRadius: 7,
                      background: n.read ? 'var(--surface)' : 'var(--surface-alt)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ fontSize: 13 }}>{n.title}</strong>
                      <Badge variant={n.read ? 'neutral' : 'pending'}>{n.read ? 'READ' : 'UNREAD'}</Badge>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{n.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </>
    );
  }

  // =========================================================================
  // ROLE 7: OTHER_USER (CUSTOM) — Dynamic Permission-Driven Workspace
  // =========================================================================
  if (roleKey === 'OTHER_USER') {
    if (scopeIsEmpty || role.permissions.length === 0) {
      return (
        <>
          {renderHero('Custom scope fail-closed guard active')}
          <Notice variant="danger">
            <strong>Access Denied (SCOPE_EMPTY_DENIED):</strong> No organizational allow-list or permissions are configured for this <code>CUSTOM</code> account. Operational widgets are hidden.
          </Notice>
        </>
      );
    }

    const canAssets = canAccessNav(role, 'assets', effectiveScope) && (hasPerm('assets:update') || hasPerm('assets:forward'));
    const canFiles = canAccessNav(role, 'files', effectiveScope) && (hasPerm('files:forward') || hasPerm('files:acknowledge'));

    return (
      <>
        {renderHero('Dynamic Permission-Driven Workspace · Renders widgets strictly from granted permissions & CUSTOM scope')}
        <Notice variant="info">
          Custom Scope Active: <strong>{effectiveScope.districtIds?.join(', ') ?? effectiveScope.district ?? 'Scoped'}</strong> ·{' '}
          <strong>{effectiveScope.department ?? 'Assigned Desk'}</strong> — Assets &amp; File Movement only (fail-closed for ungranted modules).
        </Notice>
        <div className="kpi-grid cols-3">
          {canAssets && (
            <KpiCard
              label="Assigned Assets"
              value={scopedAssets.length}
              meta={`${allocatedAssets} allocated · ${damagedAssets} damaged`}
              icon={<Package size={18} />}
              accent={ct.emerald}
              onClick={() => navigate('/assets')}
            />
          )}
          {canFiles && (
            <KpiCard
              label="File Movement (Inbox / In-Process)"
              value={pendingFiles.length}
              meta={`${fileDualScopeStats.heldByDeskOrDeptCount} held by desk · ${overdueFiles.length} overdue`}
              icon={<FolderKanban size={18} />}
              accent={ct.primary}
              onClick={() => navigate('/files')}
            />
          )}
          <KpiCard
            label="Self Notifications"
            value={scopedNotifications.filter((n) => !n.read).length}
            meta="Scoped alerts only"
            icon={<ShieldAlert size={18} />}
            accent={ct.warning}
            onClick={() => navigate('/notifications')}
          />
        </div>

        <div className="grid-2">
          {canAssets && (
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Scoped Asset Overview ({scopedAssets.length})</h3>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/assets')}>Open Assets</button>
              </div>
              {scopedAssets.length === 0 ? (
                <EmptyState title="No assets in custom scope" />
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Asset ID</th><th>Name</th><th>District</th><th>Status</th></tr></thead>
                    <tbody>
                      {scopedAssets.slice(0, 5).map((a) => (
                        <tr key={a.id}>
                          <td><strong>{a.assetId}</strong></td>
                          <td>{a.name}</td>
                          <td>{a.district}</td>
                          <td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {canFiles && (
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">File Movement Inbox / In-Process (PRM-01)</h3>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>Open Files</button>
              </div>
              {pendingFiles.length === 0 ? (
                <EmptyState title="No pending files in custom scope" />
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>File No.</th><th>Subject</th><th>Department</th><th>Status</th></tr></thead>
                    <tbody>
                      {pendingFiles.map((f) => (
                        <tr key={f.id}>
                          <td><strong>{f.fileNumber}</strong></td>
                          <td>{f.subject}</td>
                          <td>{f.currentDepartment}</td>
                          <td><Badge variant={statusVariant(f.status)}>{f.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </>
    );
  }

  // =========================================================================
  // PROVISIONAL: OPERATOR_PREVIEW (Phase 4 A–M Task-Focused Workspace)
  // =========================================================================
  if (roleKey === 'OPERATOR_PREVIEW') {
    const approachingCount = allPendingWorkRows.filter((r) => r.urgency === 'APPROACHING_DEADLINE').length;
    const overdueWorkCount = allPendingWorkRows.filter((r) => r.urgency === 'OVERDUE').length;
    const scopedUnreadNotifications = scopedNotifications.filter((n) => !n.read).length;

    return (
      <>
        <section className="hero-banner">
          <div style={{ zIndex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className="hero-pill" style={{ background: 'rgba(214, 170, 98, 0.24)', borderColor: 'rgba(214, 170, 98, 0.7)' }}>
                BFMS PACS · Operator Workspace
              </span>
              <PendingTag label="PROVISIONAL / PENDING APPROVAL" />
              <DemoDataBanner />
            </div>
            <h1 className="hero-title">Operator Preview (Demo) — Provisional Operational Dashboard</h1>
            <p className="hero-subtitle">
              Provisional Phase 4 operator view for review only (NOT A PERMANENT ROLE; never bypasses RBAC or organizational scope).
              {session ? ` Previewing as: ${session.fullName}.` : ''}
            </p>
            <div className="hero-meta-row">
              <span className="hero-pill"><ShieldCheck size={13} /> District: {effectiveScope.district ?? 'Eastport'}</span>
              <span className="hero-pill"><Building2 size={13} /> Society: {effectiveScope.society ?? 'North Valley Coop'}</span>
              <span className="hero-pill"><Building2 size={13} /> PACS: {effectiveScope.pacs ?? 'Greenfield PACS-101'}</span>
              <span className="hero-pill"><FolderKanban size={13} /> Dept: {effectiveScope.department ?? 'District Monitoring Cell'}</span>
              <span className="hero-pill"><Calendar size={13} /> Ref Date: {DEMO_REFERENCE_DATE}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, zIndex: 1 }}>
            <div className="hero-state-bar" role="group" aria-label="Dashboard demo view state">
              {(['normal', 'loading', 'empty', 'error'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`hero-state-btn ${viewState === st ? 'active' : ''}`}
                  onClick={() => setViewState(st)}
                >
                  {st.charAt(0).toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => navigate('/profile/security#change-password')}
              >
                <KeyRound size={13} /> Profile &amp; Change Password Preview
              </button>
              {isCentralAdmin && isPreviewingOtherRole && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    setPreviewRole('CENTRAL_ADMIN');
                    notify('Exited Operator Preview and returned to Central Administrator dashboard.');
                  }}
                >
                  <ArrowLeft size={13} /> Exit Preview → Central Admin
                </button>
              )}
            </div>
          </div>
        </section>

        <Notice variant="warning">
          <strong>Provisional Prototype Notice [PROVISIONAL / PENDING APPROVAL]:</strong>{' '}
          <code>OPERATOR_PREVIEW</code> is a review-only layout preview and is <strong>NOT A PERMANENT ROLE</strong>. Central Governance, Users, Settings, Audit Logs, and Loans/Banks remain hidden.
        </Notice>

        <div className="kpi-grid cols-3" role="region" aria-label="Operator scoped KPI cards">
          <KpiCard
            label="Pending Work Items"
            value={allPendingWorkRows.length}
            meta={`${overdueWorkCount} overdue · ${approachingCount} approaching deadline`}
            icon={<Clock size={18} />}
            accent={ct.primary}
            active={activeKpiSection === 'op-pending-work' && workTypeFilter === 'ALL'}
            onClick={() => {
              setWorkTypeFilter('ALL');
              setUrgencyFilter('ALL');
              setWorkPage(1);
              scrollToSection('op-pending-work');
            }}
          />
          <KpiCard
            label="Scoped Complaints"
            value={pendingComplaints.length}
            meta={`${overdueComplaints.length} overdue · ${resolvedComplaints.length} closed`}
            icon={<MessageSquareWarning size={18} />}
            accent={ct.danger}
            active={activeKpiSection === 'op-pending-work' && workTypeFilter === 'Complaint'}
            onClick={() => {
              setWorkTypeFilter('Complaint');
              setUrgencyFilter('ALL');
              setWorkPage(1);
              scrollToSection('op-pending-work');
            }}
          />
          <KpiCard
            label="Pending Files"
            value={pendingFiles.length}
            meta={`${overdueFiles.length} overdue · PRM-01 dual-scope`}
            icon={<FolderKanban size={18} />}
            accent={ct.teal}
            active={activeKpiSection === 'op-pending-work' && workTypeFilter === 'File Movement'}
            onClick={() => {
              setWorkTypeFilter('File Movement');
              setUrgencyFilter('ALL');
              setWorkPage(1);
              scrollToSection('op-pending-work');
            }}
          />
          <KpiCard
            label="Upload Batches (Fix)"
            value={uploadCorrectionBatches.length}
            meta={`${rejectedUploads} rejected · ${duplicateUploads} dup rows`}
            icon={<Upload size={18} />}
            accent={ct.warning}
            active={activeKpiSection === 'op-pending-work' && workTypeFilter === 'Upload Correction'}
            onClick={() => {
              setWorkTypeFilter('Upload Correction');
              setUrgencyFilter('ALL');
              setWorkPage(1);
              scrollToSection('op-pending-work');
            }}
          />
          <KpiCard
            label="Daily Attendance"
            value="API N/A"
            meta="Awaiting Attendance Data [UQ-07] — never 0"
            icon={<CalendarCheck size={18} />}
            accent={ct.neutral}
            active={activeKpiSection === 'op-attendance-summary'}
            onClick={() => scrollToSection('op-attendance-summary')}
          />
          <KpiCard
            label="PACS & Bank Mismatches"
            value={mismatchedBank.length}
            meta={`${matchedBank.length} matched · Zero auto-mutation`}
            icon={<GitCompareArrows size={18} />}
            accent={ct.danger}
            active={activeKpiSection === 'op-pacs-bank-summary'}
            onClick={() => scrollToSection('op-pacs-bank-summary')}
          />
        </div>

        <div className="card" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-soft)' }}>
                Permission-Gated Quick Actions
              </span>
              <div style={{ fontSize: 11.5, color: 'var(--text-soft)', marginTop: 2 }}>
                Rendered via <code>hasPerm(...)</code> — admin, disposal, status-change &amp; bank-reveal actions are omitted.
              </div>
            </div>
            <div className="quick-actions">
              {hasPerm('uploads:upload') && (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/uploads')}>
                  <Upload size={14} /> Upload Data
                </button>
              )}
              {hasPerm('uploads:reupload') && (
                <button type="button" className="btn btn-sm" onClick={() => setReuploadModalOpen(true)}>
                  <RefreshCw size={14} /> Re-upload Corrections
                </button>
              )}
              {hasPerm('complaints:assign') && (
                <button type="button" className="btn btn-sm" onClick={() => navigate('/complaints')}>
                  <MessageSquareWarning size={14} /> Track / Assign Complaint
                </button>
              )}
              {(hasPerm('files:acknowledge') || hasPerm('files:forward')) && (
                <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>
                  <FolderKanban size={14} /> Acknowledge / Forward File
                </button>
              )}
              {hasPerm('assets:update') && (
                <button type="button" className="btn btn-sm" onClick={() => navigate('/assets')}>
                  <Package size={14} /> Update Asset
                </button>
              )}
            </div>
          </div>
        </div>

        <div id="op-pending-work" className={`card ${activeKpiSection === 'op-pending-work' ? 'section-target-highlight' : ''}`}>
          <div className="card-header">
            <div>
              <h3 className="card-title">
                My Pending Work ({filteredSortedWorkRows.length} scoped items) <Badge variant="neutral">DEMO DATA</Badge>
              </h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Unified queue (Complaints + PRM-01 Files + Upload Corrections) · Ref Date: {DEMO_REFERENCE_DATE}
              </div>
            </div>
            <div className="filter-bar">
              <input
                className="input"
                placeholder="Search ref, title, PACS..."
                value={workSearch}
                onChange={(e) => { setWorkSearch(e.target.value); setWorkPage(1); }}
                style={{ minWidth: 190 }}
                aria-label="Search pending work"
              />
              <select
                className="select"
                value={workTypeFilter}
                onChange={(e) => { setWorkTypeFilter(e.target.value as typeof workTypeFilter); setWorkPage(1); }}
                aria-label="Filter pending work by type"
              >
                <option value="ALL">All Types</option>
                <option value="Complaint">Complaint</option>
                <option value="File Movement">File Movement</option>
                <option value="Upload Correction">Upload Correction</option>
              </select>
              <select
                className="select"
                value={urgencyFilter}
                onChange={(e) => { setUrgencyFilter(e.target.value as typeof urgencyFilter); setWorkPage(1); }}
                aria-label="Filter pending work by deadline urgency"
              >
                <option value="ALL">All Urgency</option>
                <option value="OVERDUE">Overdue Only</option>
                <option value="APPROACHING_DEADLINE">Approaching Deadline (≤3d)</option>
              </select>
            </div>
          </div>

          {pagedWorkRows.length === 0 ? (
            <EmptyState
              title="No scoped pending work matches your filters"
              description="Clear search or urgency filters to inspect all items in your assigned jurisdiction."
              action={
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => { setWorkSearch(''); setWorkTypeFilter('ALL'); setUrgencyFilter('ALL'); setWorkPage(1); }}
                >
                  Reset Filters
                </button>
              }
            />
          ) : (
            <>
              <div className="desktop-table-wrap table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <SortableTh label="Type" sortKey="type" activeKey={sortField} sortDir={sortDir} onSort={toggleSort} />
                      <th>Title</th>
                      <th>Jurisdiction</th>
                      <SortableTh label="Due Date" sortKey="dueDate" activeKey={sortField} sortDir={sortDir} onSort={toggleSort} />
                      <SortableTh label="Status / Deadline" sortKey="status" activeKey={sortField} sortDir={sortDir} onSort={toggleSort} />
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedWorkRows.map((row) => (
                      <tr key={`${row.type}-${row.id}`}>
                        <td><strong>{row.id}</strong></td>
                        <td><Badge variant="info">{row.type}</Badge></td>
                        <td>{row.title}</td>
                        <td>{row.jurisdiction}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{row.dueDate}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                            {row.urgency === 'OVERDUE' && <Badge variant="danger">OVERDUE</Badge>}
                            {row.urgency === 'APPROACHING_DEADLINE' && <Badge variant="warning">APPROACHING DEADLINE</Badge>}
                          </div>
                        </td>
                        <td>
                          <button type="button" className="btn btn-sm" onClick={() => navigate(row.to)}>
                            Open <ArrowRight size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mobile-cards">
                {pagedWorkRows.map((row) => (
                  <div className="mobile-data-card" key={`${row.type}-${row.id}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                      <strong>{row.id}</strong>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                        {row.urgency === 'OVERDUE' && <Badge variant="danger">OVERDUE</Badge>}
                        {row.urgency === 'APPROACHING_DEADLINE' && <Badge variant="warning">APPROACHING DEADLINE</Badge>}
                      </div>
                    </div>
                    <div>{row.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {row.type} · {row.jurisdiction} · Due {row.dueDate}
                    </div>
                    <button type="button" className="btn btn-sm" onClick={() => navigate(row.to)}>
                      Open <ArrowRight size={13} />
                    </button>
                  </div>
                ))}
              </div>

              <PaginationBar page={workPage} pageSize={workPageSize} total={filteredSortedWorkRows.length} onPageChange={setWorkPage} />
            </>
          )}
        </div>

        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Complaint &amp; Verification Summary <Badge variant="neutral">DEMO DATA</Badge></h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Scoped to {effectiveScope.district ?? 'Assigned Jurisdiction'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/complaints')}>Complaints</button>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/solutions')}>Solutions</button>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 12 }}>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Open / Overdue Complaints</div>
                <strong style={{ fontSize: 18 }}>{pendingComplaints.length} open · {overdueComplaints.length} overdue</strong>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Pending Solution Verification</div>
                <strong style={{ fontSize: 18 }}>{pendingSolutions.length} awaiting review</strong>
              </div>
            </div>
            <Notice variant="info">
              <div>
                <strong>Separation of Duties (Verifier != Submitter):</strong> Solutions cannot be verified by the submitting officer.
              </div>
            </Notice>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">File Movement Summary (PRM-01 Dual-Scope) <Badge variant="neutral">DEMO DATA</Badge></h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Originating in Scope vs. Forwarded / Held by My Desk or Department
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>Open Files</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 12 }}>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Originating in Scope</div>
                <strong style={{ fontSize: 18 }}>{fileDualScopeStats.originatingCount} files</strong>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Held by My Desk / Dept</div>
                <strong style={{ fontSize: 18 }}>{fileDualScopeStats.heldByDeskOrDeptCount} files</strong>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Pending Ack (Forwarded)</span><strong>{fileDualScopeStats.pendingAck}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>In Process</span><strong>{fileDualScopeStats.inProcess}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Overdue</span><strong style={{ color: 'var(--danger)' }}>{fileDualScopeStats.overdue}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Closed</span><strong>{fileDualScopeStats.closed}</strong></div>
            </div>
          </div>
        </div>

        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Upload &amp; Correction Summary <Badge variant="neutral">DEMO DATA</Badge></h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Scoped batch history ({completedUploads} completed · {uploadCorrectionBatches.length} needing correction)
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {hasPerm('uploads:reupload') && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => setReuploadModalOpen(true)}>
                    <RefreshCw size={13} /> Correction Demo
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => navigate('/uploads')}>Open Uploads</button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Batch / File</th><th>Uploaded By</th><th>Rej / Dup</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedUploads.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.ref}</strong><div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{u.fileName}</div></td>
                      <td>{u.uploadedBy}</td>
                      <td>{u.rejectedRows} rej / {u.duplicateRows} dup</td>
                      <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div id="op-attendance-summary" className={`card ${activeKpiSection === 'op-attendance-summary' ? 'section-target-highlight' : ''}`}>
            {renderAttendanceCard('Attendance Summary')}
          </div>
        </div>

        <div className="grid-2">
          <div id="op-pacs-bank-summary" className={`card ${activeKpiSection === 'op-pacs-bank-summary' ? 'section-target-highlight' : ''}`}>
            <div className="card-header">
              <div>
                <h3 className="card-title">PACS &amp; Bank Summary (Masked) <Badge variant="neutral">DEMO DATA</Badge></h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Account reveal disabled (<code>bank_accounts:reveal_sensitive</code> gated by UQ-10)
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/pacs-bank-status')}>Open Comparison</button>
            </div>
            <Notice variant="info">
              <strong>Non-Mutation Policy:</strong> Comparison never mutates PACS or Bank account status. Account identifiers remain masked (<code>XXXX-XXXX-NNNN</code>).
            </Notice>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead><tr><th>PACS</th><th>Account (Masked)</th><th>PACS / Bank</th><th>Result</th></tr></thead>
                <tbody>
                  {scopedPacsBank.map((pb) => (
                    <tr key={pb.id}>
                      <td><strong>{pb.pacsCode}</strong> · {pb.pacsName}</td>
                      <td><code>{pb.accountMasked}</code></td>
                      <td>{pb.pacsStatus} / {pb.bankStatus}</td>
                      <td><Badge variant={statusVariant(pb.result)}>{pb.result}</Badge></td>
                    </tr>
                  ))}
                  {scopedBankAccounts
                    .filter((ba) => ba.ownerType === 'SOCIETY')
                    .map((ba) => (
                      <tr key={ba.id}>
                        <td><strong>{ba.ownerType}</strong> · {ba.ownerName}</td>
                        <td><code>{ba.accountMasked}</code></td>
                        <td>{ba.status} (Account Master)</td>
                        <td><Badge variant={statusVariant(ba.verificationStatus ?? ba.status)}>{ba.verificationStatus ?? ba.status}</Badge></td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Asset Summary <Badge variant="neutral">DEMO DATA</Badge></h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Scoped to {effectiveScope.district ?? 'Assigned Jurisdiction'}
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/assets')}>Open Assets</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 12 }}>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Active / Allocated</div>
                <strong style={{ fontSize: 18 }}>{scopedAssets.filter((a) => a.status === 'ACTIVE').length} active · {allocatedAssets} allocated</strong>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Transferred / Damaged</div>
                <strong style={{ fontSize: 18 }}>
                  {scopedAssets.filter((a) => a.status === 'TRANSFERRED').length} transferred ·{' '}
                  <span style={{ color: 'var(--danger)' }}>{damagedAssets} damaged</span>
                </strong>
              </div>
            </div>
            <Notice variant="warning">
              <strong>Disposal Separated (CNF-04):</strong> <code>assets:dispose</code> is <strong>not granted</strong> to Operator preview (<code>hasPerm(&apos;assets:dispose&apos;) = {String(hasPerm('assets:dispose'))}</code>).
            </Notice>
          </div>
        </div>

        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Scoped Notifications ({scopedUnreadNotifications} unread) <Badge variant="neutral">DEMO DATA</Badge></h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>In-app alerts filtered for your assigned scope</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/notifications')}><Bell size={13} /> All Notifications</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {scopedNotifications.map((n) => (
                <div
                  key={n.id}
                  style={{
                    padding: '10px 12px',
                    border: '1px solid var(--border)',
                    borderLeft: `3px solid ${n.severity === 'danger' ? 'var(--danger)' : n.severity === 'warning' ? 'var(--warning)' : 'var(--primary)'}`,
                    borderRadius: 7,
                    background: n.read ? 'var(--surface)' : 'var(--surface-alt)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13 }}>{n.title}</strong>
                      <Badge variant={n.severity === 'danger' ? 'danger' : n.severity === 'warning' ? 'warning' : 'info'}>{n.module}</Badge>
                      {!n.read && <Badge variant="pending">UNREAD</Badge>}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>{n.message}</div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => toggleNotificationRead(n.id)}>
                    <CheckCircle2 size={13} /> {n.read ? 'Unread' : 'Mark Read'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Operator Reports (Simulated Scope-Aware) <Badge variant="neutral">DEMO DATA</Badge></h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Filtered strictly to {effectiveScope.district ?? 'Assigned Scope'} · Zero backend export
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/reports')}>Reports Module</button>
            </div>
            <div className="form-grid" style={{ marginBottom: 12 }}>
              <div className="form-field">
                <label className="form-label" htmlFor="op-report-type">Report Template</label>
                <select
                  id="op-report-type"
                  className="select"
                  value={selectedReport}
                  onChange={(e) => setSelectedReport(e.target.value as OperatorReportId)}
                >
                  <option value="pending_work">Pending Work Summary</option>
                  <option value="complaints_aging">Scoped Complaints &amp; Aging</option>
                  <option value="upload_rejections">Upload Rejection Summary</option>
                  <option value="pacs_bank_reconciliation">PACS &amp; Bank Reconciliation (Read-Only)</option>
                </select>
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="op-report-range">Date Range</label>
                <select
                  id="op-report-range"
                  className="select"
                  value={reportDateRange}
                  onChange={(e) => setReportDateRange(e.target.value as typeof reportDateRange)}
                >
                  <option value="7d">Last 7 Days (Dec 22–28, 2026)</option>
                  <option value="30d">Last 30 Days (Nov 29–Dec 28, 2026)</option>
                  <option value="q4">Q4 2026 (Oct–Dec 2026)</option>
                </select>
              </div>
            </div>
            <div style={{ padding: '11px 13px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)', marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>{operatorReportConfig.title}</strong>
                <Badge variant="info">{operatorReportConfig.count} scoped records</Badge>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>{operatorReportConfig.summary}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setReportPreviewOpen(true)}>
                <FileText size={14} /> Preview Scoped Report
              </button>
              <span style={{ fontSize: 11.5, color: 'var(--text-soft)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Lock size={12} /> Export gated (requires <code>reports:export</code> permission)
              </span>
            </div>
          </div>
        </div>

        <Modal
          open={reuploadModalOpen}
          onClose={() => setReuploadModalOpen(false)}
          title="Correction & Re-upload Demo (Scan-Pending Simulation)"
          wide
          footer={
            <>
              <button type="button" className="btn" onClick={() => setReuploadModalOpen(false)}>Cancel</button>
              <button type="submit" form="op-reupload-form" className="btn btn-primary">Queue Simulated Re-upload (Scan Pending)</button>
            </>
          }
        >
          <Notice variant="info">
            Review-only simulation: Queued correction batches enter <strong>SCAN PENDING (HTTP 423)</strong>.
          </Notice>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Row</th><th>Entity</th><th>Status</th><th>Validation Errors</th></tr></thead>
              <tbody>
                {DEMO_UPLOAD_ROWS.filter((r) => r.status !== 'IMPORTED' && r.status !== 'VALID').map((r) => (
                  <tr key={r.rowNumber}>
                    <td>#{r.rowNumber}</td>
                    <td><strong>{r.entityRef}</strong> ({r.district})</td>
                    <td><Badge variant={statusVariant(r.status)}>{r.status}</Badge></td>
                    <td>{r.errors.join('; ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <form id="op-reupload-form" onSubmit={handleSimulatedReupload} className="form-grid">
            <div className="form-field">
              <label className="form-label" htmlFor="op-batch-ref">Target Batch</label>
              <select id="op-batch-ref" className="select" value={reuploadBatchRef} onChange={(e) => setReuploadBatchRef(e.target.value)}>
                {uploadCorrectionBatches.map((b) => (
                  <option key={b.id} value={b.ref}>{b.ref} — {b.fileName}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="op-corr-file">Corrected Filename (Demo)</label>
              <input id="op-corr-file" className="input" value={reuploadFileName} onChange={(e) => setReuploadFileName(e.target.value)} />
            </div>
            <div className="form-field full">
              <label className="form-label" htmlFor="op-corr-note">Correction Summary</label>
              <textarea id="op-corr-note" className="textarea" value={reuploadNote} onChange={(e) => setReuploadNote(e.target.value)} />
            </div>
          </form>
        </Modal>

        <Modal
          open={reportPreviewOpen}
          onClose={() => setReportPreviewOpen(false)}
          title={`${operatorReportConfig.title} — Preview`}
          wide
          footer={<button type="button" className="btn btn-primary" onClick={() => setReportPreviewOpen(false)}>Close Preview</button>}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              Scope: <strong>{role.scopeBadge}</strong> · Range: <strong>{reportDateRange.toUpperCase()}</strong>
            </span>
            <DemoDataBanner />
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr>{operatorReportConfig.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {operatorReportConfig.rows.map((r, idx) => (
                  <tr key={`${r.col1}-${idx}`}>
                    <td><strong>{r.col1}</strong></td>
                    <td>{r.col2}</td>
                    <td>{r.col3}</td>
                    <td><Badge variant="info">{r.col4}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      </>
    );
  }

  // =========================================================================
  // ROLE 1: CENTRAL_ADMIN (ALL) — Global Executive Governance
  // =========================================================================
  if (roleKey === 'CENTRAL_ADMIN') {
    return (
      <>
        {renderHero('Global Executive Governance · System-wide oversight, master registries, RBAC & live security stream', 'Central Executive Governance Dashboard')}

        {/* Admin Quick Links + Operational Shortcuts */}
        <div className="card" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-soft)' }}>
              Central Governance &amp; Quick Links
            </span>
            <div className="quick-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/admin')}>
                <ShieldCheck size={14} /> Admin Control Center
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/users')}>
                <Users size={14} /> User Directory
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/audit-logs')}>
                <ScrollText size={14} /> Live Audit Logs
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/settings')}>
                <Settings size={14} /> System Settings
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/reports')}>
                <FileSpreadsheet size={14} /> Global Reports
              </button>
            </div>
          </div>
        </div>

        {/* 5-Col Global Executive KPI Strip (All 9 SRS Metrics) */}
        <div className="kpi-grid cols-5">
          <KpiCard
            label="Total Societies"
            value={scopedSocieties.length}
            meta={`${scopedDistricts.length} districts active`}
            icon={<Building2 size={18} />}
            accent={ct.teal}
            onClick={() => navigate('/settings')}
          />
          <KpiCard
            label="Total PACS"
            value={scopedPacsMaster.length}
            meta={`${scopedPacsMaster.filter((p) => p.status === 'ACTIVE').length} active · PRM-05`}
            icon={<Landmark size={18} />}
            accent={ct.emerald}
            onClick={() => navigate('/pacs-bank-status')}
          />
          <KpiCard
            label="Active Users"
            value={activeUsersCount}
            meta={`${lockedUsersCount} locked · ${scopedUsers.length} total`}
            icon={<Users size={18} />}
            accent={ct.primary}
            progress={(activeUsersCount / Math.max(1, scopedUsers.length)) * 100}
            onClick={() => navigate('/users')}
          />
          <KpiCard
            label="Open / Overdue Complaints"
            value={`${pendingComplaints.length} / ${overdueComplaints.length}`}
            meta={`${resolvedComplaints.length} closed of ${scopedComplaints.length}`}
            icon={<MessageSquareWarning size={18} />}
            accent={ct.danger}
            onClick={() => navigate('/complaints')}
          />
          <KpiCard
            label="PACS / Bank Mismatches"
            value={mismatchedBank.length}
            meta={`${matchedBank.length} matched · Zero auto-mutation`}
            icon={<GitCompareArrows size={18} />}
            accent={ct.warning}
            onClick={() => navigate('/pacs-bank-status')}
          />
          <KpiCard
            label="Data Uploads"
            value={scopedUploads.length}
            meta={`${rejectedUploads} rejected · ${duplicateUploads} dup`}
            icon={<Upload size={18} />}
            accent={ct.emerald}
            onClick={() => navigate('/uploads')}
          />
          <KpiCard
            label="Asset Overview"
            value={scopedAssets.length}
            meta={`${allocatedAssets} allocated · ${damagedAssets} damaged`}
            icon={<Package size={18} />}
            accent={ct.primary}
            onClick={() => navigate('/assets')}
          />
          <KpiCard
            label="Pending Files"
            value={pendingFiles.length}
            meta={`${overdueFiles.length} overdue · ${scopedFiles.length} total`}
            icon={<FolderKanban size={18} />}
            accent={ct.teal}
            onClick={() => navigate('/files')}
          />
          <KpiCard
            label="Daily Attendance"
            value="API N/A"
            meta="Awaiting Attendance Data [UQ-07]"
            icon={<CalendarCheck size={18} />}
            accent={ct.neutral}
            onClick={() => navigate('/attendance')}
          />
          <KpiCard
            label="Solutions Pending"
            value={pendingSolutions.length}
            meta="Verifier != Submitter queue"
            icon={<CheckSquare size={18} />}
            accent={ct.gold}
            onClick={() => navigate('/solutions')}
          />
        </div>

        {/* Interactive District Comparison Bar + Complaint Trend + Status Donut */}
        <div className="grid-3">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">District Comparison</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Click a district bar to drill down into Pending Work
                </div>
              </div>
              <Badge variant="neutral">DEMO DATA</Badge>
            </div>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={scopedChartDistricts}
                  barGap={4}
                  onClick={(state) => {
                    if (state && state.activeLabel) {
                      const label = String(state.activeLabel);
                      setDistrictHighlight((prev) => (prev === label ? 'ALL' : label));
                      setWorkPage(1);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="district" tick={{ fill: ct.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="resolved" name="Resolved" fill={ct.emerald} radius={[4, 4, 0, 0]} isAnimationActive />
                  <Bar dataKey="pending" name="Pending" fill={ct.warning} radius={[4, 4, 0, 0]} isAnimationActive />
                  <Bar dataKey="mismatches" name="Mismatches" fill={ct.danger} radius={[4, 4, 0, 0]} isAnimationActive />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Complaint Trend (6 Months)</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Opened vs. Resolved volume</div>
              </div>
              <Badge variant="neutral">DEMO DATA</Badge>
            </div>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={CHART_COMPLAINT_TREND}>
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="period" tick={{ fill: ct.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="opened" name="Opened" stroke={ct.primary} strokeWidth={2.5} dot={{ r: 3.5 }} isAnimationActive />
                  <Line type="monotone" dataKey="resolved" name="Resolved" stroke={ct.emerald} strokeWidth={2.5} dot={{ r: 3.5 }} isAnimationActive />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Complaint Status Donut</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Click slice to open triage</div>
              </div>
              <Badge variant="neutral">DEMO DATA</Badge>
            </div>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={complaintPie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={3}
                    onClick={() => navigate('/complaints')}
                    style={{ cursor: 'pointer' }}
                    isAnimationActive
                  >
                    {complaintPie.map((entry, idx) => (
                      <Cell key={entry.name} fill={pieColors[idx % pieColors.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Central Alert Triage + Live Auth/Security Stream Snapshot */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Central Alert Triage ({importantAlerts.length})</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Overdue SLAs, stalled files &amp; bank discrepancies</div>
              </div>
              <AlertTriangle size={16} style={{ color: 'var(--warning)' }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {importantAlerts.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No overdue or mismatch alerts across jurisdictions.</div>
              ) : (
                importantAlerts.map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    onClick={() => navigate(al.to)}
                    style={{
                      textAlign: 'left',
                      padding: '9px 12px',
                      borderRadius: 7,
                      border: '1px solid var(--border)',
                      background: 'var(--surface-alt)',
                      color: 'var(--text)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5 }}>{al.label}</strong>
                      <Badge variant={al.severity}>{al.severity.toUpperCase()}</Badge>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>{al.detail}</div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Live Auth &amp; Security Stream</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Redacted browser-local prototype stream ({auditLogs.length} events)
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <LiveStatusBadge status={auditStreamStatus} />
                <button type="button" className="btn btn-sm" onClick={() => navigate('/audit-logs')}>Full Trail</button>
              </div>
            </div>
            {auditLogs.length === 0 ? (
              <EmptyState
                title="No live security events recorded yet"
                description="Sign-ins, failed attempts, lockouts, access denials, and role previews appear here live."
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Timestamp (IST)</th><th>Actor</th><th>Action</th><th>Outcome</th></tr>
                  </thead>
                  <tbody>
                    {auditLogs.slice(0, 5).map((log) => {
                      const display = formatAuditTimestampDisplay(log);
                      return (
                        <tr key={log.id}>
                          <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                            <div>{display.displayDateTime}</div>
                            {!display.isCanonical && display.statusLabel && (
                              <div style={{ marginTop: 2 }}>
                                <Badge variant={timestampBadgeVariant(display.status)}>
                                  {display.statusLabel}
                                </Badge>
                              </div>
                            )}
                          </td>
                          <td>{log.actor}</td>
                          <td><code>{log.action}</code></td>
                          <td><Badge variant={statusVariant(log.outcome)}>{log.outcome}</Badge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {renderPendingWorkCard('Global Pending Work Queue')}
        {renderAttendanceCard('Global Attendance Sync Monitor')}
      </>
    );
  }

  // =========================================================================
  // ROLE 2: SOCIETY_ADMIN (SOCIETY) — Society Operations Workspace
  // =========================================================================
  if (roleKey === 'SOCIETY_ADMIN') {
    return (
      <>
        {renderHero('Society Operations Workspace · Linked PACS compliance, society users, bank mismatches & file movement', 'Society Operations Workspace')}

        <div className="card" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-soft)' }}>
              Society Quick Actions ({effectiveScope.society})
            </span>
            <div className="quick-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/uploads')}><Upload size={14} /> Upload Batch</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/complaints')}><MessageSquareWarning size={14} /> Society Complaints</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/solutions')}><CheckSquare size={14} /> Verify Solutions</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/pacs-bank-status')}><GitCompareArrows size={14} /> Bank Discrepancies</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}><FolderKanban size={14} /> Society Files</button>
            </div>
          </div>
        </div>

        {/* 5-Col Society KPIs */}
        <div className="kpi-grid cols-5">
          <KpiCard label="Linked PACS" value={scopedPacsMaster.length} meta={`${scopedPacsMaster.filter((p) => p.status === 'ACTIVE').length} active in society`} icon={<Building2 size={18} />} accent={ct.teal} onClick={() => navigate('/pacs-bank-status')} />
          <KpiCard label="Approved Society Users" value={activeUsersCount} meta={`${scopedUsers.length} society accounts`} icon={<Users size={18} />} accent={ct.primary} onClick={() => navigate('/users')} />
          <KpiCard label="Society Complaints" value={pendingComplaints.length} meta={`${overdueComplaints.length} overdue · ${resolvedComplaints.length} closed`} icon={<MessageSquareWarning size={18} />} accent={ct.danger} onClick={() => navigate('/complaints')} />
          <KpiCard label="Bank Mismatches" value={mismatchedBank.length} meta={`${matchedBank.length} matched · Non-mutating`} icon={<GitCompareArrows size={18} />} accent={ct.warning} onClick={() => navigate('/pacs-bank-status')} />
          <KpiCard label="Pending Society Files" value={pendingFiles.length} meta={`${fileDualScopeStats.originatingCount} origin · ${fileDualScopeStats.overdue} overdue`} icon={<FolderKanban size={18} />} accent={ct.emerald} onClick={() => navigate('/files')} />
        </div>

        {/* Linked PACS Compliance & Upload Quality */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Society Upload Quality</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Imported vs. Rejected vs. Duplicate rows across society batches</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/uploads')}>Open Uploads</button>
            </div>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={uploadChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="ref" tick={{ fill: ct.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="imported" stackId="s" name="Imported" fill={ct.emerald} isAnimationActive />
                  <Bar dataKey="rejected" stackId="s" name="Rejected" fill={ct.warning} isAnimationActive />
                  <Bar dataKey="duplicate" stackId="s" name="Duplicates" fill={ct.primary} radius={[4, 4, 0, 0]} isAnimationActive />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Linked PACS Compliance ({scopedPacsMaster.length})</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>PACS units mapped to {effectiveScope.society}</div>
              </div>
              <Badge variant="neutral">SOCIETY SCOPE</Badge>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Code</th><th>PACS Name</th><th>Reg. No</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedPacsMaster.map((p) => (
                    <tr key={p.id}>
                      <td><strong>{p.code}</strong></td>
                      <td>{p.name}</td>
                      <td><code>{p.registrationNo}</code></td>
                      <td><Badge variant={statusVariant(p.status)}>{p.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Society Bank Discrepancies & Solutions Verification Queue */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Society Bank Discrepancies (Masked)</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Read-only comparison · Zero automatic status changes</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/pacs-bank-status')}>Reconcile</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>PACS</th><th>Account</th><th>PACS / Bank</th><th>Result</th></tr></thead>
                <tbody>
                  {scopedPacsBank.map((pb) => (
                    <tr key={pb.id}>
                      <td><strong>{pb.pacsCode}</strong> · {pb.pacsName}</td>
                      <td><code>{pb.accountMasked}</code></td>
                      <td>{pb.pacsStatus} / {pb.bankStatus}</td>
                      <td><Badge variant={statusVariant(pb.result)}>{pb.result}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Solutions Verification Queue ({pendingSolutions.length} pending)</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Enforces Verifier != Submitter</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/solutions')}>Review Queue</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Complaint</th><th>Submitter</th><th>Status</th><th>SoD</th></tr></thead>
                <tbody>
                  {scopedSolutions.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.complaintRef}</strong></td>
                      <td>{s.officer}</td>
                      <td><Badge variant={statusVariant(s.verificationStatus)}>{s.verificationStatus}</Badge></td>
                      <td>
                        {canVerifySolution(activeActorName, s.officer) ? (
                          <Badge variant="success">Eligible</Badge>
                        ) : (
                          <Badge variant="warning">Own Submission</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Pending Society Files (PRM-01) & Society Attendance */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Pending Society Files (PRM-01 Dual-Scope)</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  {fileDualScopeStats.originatingCount} originating in society · {fileDualScopeStats.heldByDeskOrDeptCount} held by desk
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>Open Files</button>
            </div>
            {scopedFiles.length === 0 ? (
              <EmptyState title="No society files in active scope" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>File No.</th><th>Subject</th><th>Holder</th><th>Status</th></tr></thead>
                  <tbody>
                    {scopedFiles.map((f) => (
                      <tr key={f.id}>
                        <td><strong>{f.fileNumber}</strong></td>
                        <td>{f.subject}</td>
                        <td>{f.currentHolder}</td>
                        <td><Badge variant={statusVariant(f.status)}>{f.status}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {renderAttendanceCard('Society PACS Attendance')}
        </div>
      </>
    );
  }

  // =========================================================================
  // ROLE 3: CEO_DRC (DISTRICT [PENDING UQ-01]) — Jurisdiction Oversight
  // =========================================================================
  if (roleKey === 'CEO_DRC') {
    return (
      <>
        {renderHero('Jurisdiction Oversight Workspace · Escalated SLAs, solution sign-off & file bottlenecks', 'CEO / DRC Jurisdiction Oversight')}

        <Notice variant="warning">
          <strong>Jurisdiction &amp; Audit Scope Notice <PendingTag label="PENDING APPROVAL — UQ-01" />:</strong>{' '}
          Exact organizational boundaries and Audit Log access for <code>CEO_DRC</code> remain pending <code>UQ-01</code> approval. Audit Logs remain restricted to <code>CENTRAL_ADMIN</code>.
        </Notice>

        <div className="card" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-soft)' }}>
              Oversight Shortcuts
            </span>
            <div className="quick-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/reports')}>
                <FileSpreadsheet size={14} /> Executive Reports
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/complaints')}>
                <Flame size={14} /> Escalated Complaints
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/solutions')}>
                <CheckSquare size={14} /> Solution Verification
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>
                <FolderKanban size={14} /> File Approvals
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/pacs-bank-status')}>
                <GitCompareArrows size={14} /> PACS &amp; Bank
              </button>
            </div>
          </div>
        </div>

        {/* 5-Col CEO_DRC KPIs */}
        <div className="kpi-grid cols-5">
          <KpiCard label="Jurisdiction PACS" value={scopedPacsMaster.length} meta={`${scopedDistricts.length} district(s)`} icon={<Building2 size={18} />} accent={ct.teal} onClick={() => navigate('/pacs-bank-status')} />
          <KpiCard label="Escalated / Overdue" value={`${escalatedComplaints.length} / ${overdueComplaints.length}`} meta={`${pendingComplaints.length} total open`} icon={<Flame size={18} />} accent={ct.danger} onClick={() => navigate('/complaints')} />
          <KpiCard label="Verification Queue" value={pendingSolutions.length} meta="Verifier != Submitter" icon={<CheckSquare size={18} />} accent={ct.warning} onClick={() => navigate('/solutions')} />
          <KpiCard label="Overdue File Bottlenecks" value={overdueFiles.length} meta={`${pendingFiles.length} pending in jurisdiction`} icon={<FolderKanban size={18} />} accent={ct.primary} onClick={() => navigate('/files')} />
          <KpiCard label="Attendance Sync" value="API N/A" meta="Awaiting Attendance Data [UQ-07]" icon={<CalendarCheck size={18} />} accent={ct.neutral} onClick={() => navigate('/attendance')} />
        </div>

        {/* Escalated & Overdue Queue + Solution Verification Queue */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Escalated &amp; Overdue Complaints</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Priority triage across {effectiveScope.district}</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/complaints')}>Open Triage</button>
            </div>
            {pendingComplaints.length === 0 ? (
              <EmptyState title="No escalated or overdue complaints" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Ref</th><th>Title</th><th>Due</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {pendingComplaints.map((c) => (
                      <tr key={c.id}>
                        <td><strong>{c.ref}</strong></td>
                        <td>{c.title}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{c.dueDate}</td>
                        <td>
                          <Badge variant={statusVariant(c.status)}>{c.status}</Badge>
                          {c.overdue && <> <Badge variant="danger">OVERDUE</Badge></>}
                        </td>
                        <td>
                          <button type="button" className="btn btn-sm" onClick={() => navigate(`/complaints?record=${encodeURIComponent(c.ref)}`)}>
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Solution Verification Queue</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Separation of Duties: Verifier != Submitter</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/solutions')}>Verify Queue</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Complaint</th><th>Submitter</th><th>Status</th><th>Eligibility</th></tr></thead>
                <tbody>
                  {scopedSolutions.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.complaintRef}</strong></td>
                      <td>{s.officer}</td>
                      <td><Badge variant={statusVariant(s.verificationStatus)}>{s.verificationStatus}</Badge></td>
                      <td>
                        {canVerifySolution(activeActorName, s.officer) ? (
                          <Badge variant="success">Can Verify</Badge>
                        ) : (
                          <Badge variant="warning">SoD Locked</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Overdue File Movement Bottlenecks + Jurisdiction PACS/Bank & Attendance */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Overdue File Movement Bottlenecks (PRM-01)</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  {fileDualScopeStats.overdue} overdue · {fileDualScopeStats.pendingAck} pending acknowledgment
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>Open Files</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>File No.</th><th>Department</th><th>Due</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedFiles.map((f) => (
                    <tr key={f.id}>
                      <td><strong>{f.fileNumber}</strong></td>
                      <td>{f.currentDepartment}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{f.dueDate}</td>
                      <td>
                        <Badge variant={statusVariant(f.status)}>{f.status}</Badge>
                        {f.overdue && <> <Badge variant="danger">OVERDUE</Badge></>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Jurisdiction PACS / Bank Discrepancies</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Non-mutating comparison (FR-044–FR-049)</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/pacs-bank-status')}>Inspect</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>PACS</th><th>Account</th><th>PACS / Bank</th><th>Result</th></tr></thead>
                <tbody>
                  {scopedPacsBank.map((pb) => (
                    <tr key={pb.id}>
                      <td><strong>{pb.pacsCode}</strong></td>
                      <td><code>{pb.accountMasked}</code></td>
                      <td>{pb.pacsStatus} / {pb.bankStatus}</td>
                      <td><Badge variant={statusVariant(pb.result)}>{pb.result}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {renderAttendanceCard('Jurisdiction Attendance Overview')}
      </>
    );
  }

  // =========================================================================
  // ROLE 4: DISTRICT_USER (DISTRICT) — District Monitoring Workspace
  // =========================================================================
  if (roleKey === 'DISTRICT_USER') {
    return (
      <>
        {renderHero('District Monitoring Workspace · PACS breakdown, upload corrections, verification & district assets/files', 'District Monitoring Workspace')}

        <div className="card" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-soft)' }}>
              District Cell Actions ({effectiveScope.district})
            </span>
            <div className="quick-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/uploads')}><Upload size={14} /> Upload / Correct</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/complaints')}><MessageSquareWarning size={14} /> Assign Complaints</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/solutions')}><CheckSquare size={14} /> Verification Queue</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}><FolderKanban size={14} /> District Files</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/assets')}><Package size={14} /> District Assets</button>
            </div>
          </div>
        </div>

        {/* 5-Col District KPIs */}
        <div className="kpi-grid cols-5">
          <KpiCard label="District PACS" value={scopedPacsMaster.length} meta={`${scopedPacsMaster.filter((p) => p.status === 'ACTIVE').length} active`} icon={<Building2 size={18} />} accent={ct.teal} onClick={() => navigate('/pacs-bank-status')} />
          <KpiCard label="District Uploads" value={scopedUploads.length} meta={`${rejectedUploads} rejected · ${duplicateUploads} dup`} icon={<Upload size={18} />} accent={ct.warning} onClick={() => navigate('/uploads')} />
          <KpiCard label="District Complaints" value={pendingComplaints.length} meta={`${overdueComplaints.length} overdue · ${resolvedComplaints.length} closed`} icon={<MessageSquareWarning size={18} />} accent={ct.danger} onClick={() => navigate('/complaints')} />
          <KpiCard label="Daily Attendance" value="API N/A" meta="Awaiting Attendance Data [UQ-07]" icon={<CalendarCheck size={18} />} accent={ct.neutral} onClick={() => navigate('/attendance')} />
          <KpiCard label="District Files" value={pendingFiles.length} meta={`${fileDualScopeStats.overdue} overdue · PRM-01`} icon={<FolderKanban size={18} />} accent={ct.primary} onClick={() => navigate('/files')} />
        </div>

        {/* PACS-wise District Breakdown & Ageing Chart + Complaint Status */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">PACS-wise District Breakdown &amp; Ageing</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Click a PACS bar to filter Pending Work below</div>
              </div>
              <Badge variant="neutral">EASTPORT PACS</Badge>
            </div>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={pacsBreakdownChartData}
                  onClick={(state) => {
                    if (state && state.activePayload && state.activePayload[0]) {
                      const full = (state.activePayload[0].payload as { fullName?: string }).fullName;
                      if (full) {
                        setDistrictHighlight((prev) => (prev === full ? 'ALL' : full));
                        setWorkPage(1);
                      }
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="pacs" tick={{ fill: ct.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="open" name="Open" fill={ct.primary} radius={[4, 4, 0, 0]} isAnimationActive />
                  <Bar dataKey="overdue" name="Overdue" fill={ct.danger} radius={[4, 4, 0, 0]} isAnimationActive />
                  <Bar dataKey="closed" name="Closed" fill={ct.emerald} radius={[4, 4, 0, 0]} isAnimationActive />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Upload Rejection &amp; Duplicate Correction Queue</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>{uploadCorrectionBatches.length} batch(es) needing correction</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/uploads')}>Correct Rows</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Batch Ref</th><th>File Name</th><th>Rej / Dup</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedUploads.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.ref}</strong></td>
                      <td>{u.fileName}</td>
                      <td>{u.rejectedRows} rej / {u.duplicateRows} dup</td>
                      <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {renderPendingWorkCard('District Pending Work Queue')}

        {/* Verification Queue + District Assets & Files */}
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">District Verification Queue</h3>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/solutions')}>Open Solutions</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Complaint</th><th>Officer</th><th>Status</th><th>SoD</th></tr></thead>
                <tbody>
                  {scopedSolutions.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.complaintRef}</strong></td>
                      <td>{s.officer}</td>
                      <td><Badge variant={statusVariant(s.verificationStatus)}>{s.verificationStatus}</Badge></td>
                      <td>
                        {canVerifySolution(activeActorName, s.officer) ? (
                          <Badge variant="success">Can Verify</Badge>
                        ) : (
                          <Badge variant="warning">Own Submission</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">District Assets &amp; Files</h3>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/assets')}>Assets</button>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>Files</button>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>District Assets</div>
                <strong style={{ fontSize: 18 }}>{scopedAssets.length} units</strong>
                <div style={{ fontSize: 11.5, color: 'var(--danger)' }}>{damagedAssets} damaged</div>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>District Files (PRM-01)</div>
                <strong style={{ fontSize: 18 }}>{pendingFiles.length} pending</strong>
                <div style={{ fontSize: 11.5, color: 'var(--danger)' }}>{overdueFiles.length} overdue</div>
              </div>
            </div>
          </div>
        </div>

        {renderAttendanceCard('District Attendance Monitor')}
      </>
    );
  }

  // =========================================================================
  // ROLE 5: PACS_USER (PACS) — Single-PACS Desk (Strict Isolation)
  // =========================================================================
  const ownPacs = scopedPacsMaster[0];
  return (
    <>
      {renderHero('Single-PACS Operational Desk · Strictly isolated to own PACS records (zero other-PACS or district charts)', 'Single-PACS Desk')}

      {/* Own PACS Profile & Status Summary Card */}
      {ownPacs && (
        <div className="card" style={{ borderLeft: '4px solid var(--primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-soft)' }}>
                Own PACS Profile &amp; Registration
              </div>
              <h3 className="card-title" style={{ marginTop: 2 }}>{ownPacs.name} ({ownPacs.code})</h3>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                Reg. No: <code>{ownPacs.registrationNo}</code> · Society: {ownPacs.society} · District: {ownPacs.district}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Badge variant={statusVariant(ownPacs.status)}>{ownPacs.status}</Badge>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/complaints')}>
                <Plus size={14} /> Register Complaint
              </button>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/uploads')}>
                <Upload size={14} /> Upload Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5-Col Single-PACS KPIs */}
      <div className="kpi-grid cols-5">
        <KpiCard label="Own Complaints" value={scopedComplaints.length} meta={`${pendingComplaints.length} open · ${overdueComplaints.length} overdue`} icon={<MessageSquareWarning size={18} />} accent={ct.danger} onClick={() => navigate('/complaints')} />
        <KpiCard label="Own Upload Batches" value={scopedUploads.length} meta={`${completedUploads} completed`} icon={<Upload size={18} />} accent={ct.emerald} onClick={() => navigate('/uploads')} />
        <KpiCard label="Masked Bank Accts" value={scopedBankAccounts.length} meta="PRM-04 PACS-only masked" icon={<Landmark size={18} />} accent={ct.primary} onClick={() => navigate('/bank-accounts')} />
        <KpiCard label="Own Attendance" value="API N/A" meta="Awaiting Attendance Data [UQ-07]" icon={<CalendarCheck size={18} />} accent={ct.neutral} onClick={() => navigate('/attendance')} />
        <KpiCard label="Own Files & Assets" value={scopedFiles.length + scopedAssets.length} meta={`${pendingFiles.length} files · ${scopedAssets.length} assets`} icon={<Package size={18} />} accent={ct.teal} onClick={() => navigate('/files')} />
      </div>

      {/* Own Complaints & Own Upload Batches */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Own Complaints ({scopedComplaints.length})</h3>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/complaints')}>View All</button>
          </div>
          {scopedComplaints.length === 0 ? (
            <EmptyState title="No complaints for this PACS" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Ref</th><th>Title</th><th>Due</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedComplaints.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.ref}</strong></td>
                      <td>{c.title}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{c.dueDate}</td>
                      <td><Badge variant={statusVariant(c.status)}>{c.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Own Upload Batches ({scopedUploads.length})</h3>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/uploads')}>Open Uploads</button>
          </div>
          {scopedUploads.length === 0 ? (
            <EmptyState title="No upload batches for this PACS" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Batch Ref</th><th>File Name</th><th>Success</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedUploads.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.ref}</strong></td>
                      <td>{u.fileName}</td>
                      <td>{u.successRows}/{u.totalRows}</td>
                      <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Own Masked Bank Accounts (PRM-04) & Own Attendance */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Own Masked Bank Accounts (PRM-04)</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>Strictly PACS-owned accounts · Masked XXXX-XXXX-NNNN</div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/bank-accounts')}>View Accounts</button>
          </div>
          {scopedBankAccounts.length === 0 ? (
            <EmptyState title="No masked bank accounts mapped to this PACS" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Bank</th><th>Account (Masked)</th><th>Loan Type</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedBankAccounts.map((b) => (
                    <tr key={b.id}>
                      <td>{b.bankName}</td>
                      <td><code>{b.accountMasked}</code></td>
                      <td>{b.loanType}</td>
                      <td><Badge variant={statusVariant(b.status)}>{b.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {renderAttendanceCard('Own PACS Attendance')}
      </div>

      {/* Own Files & Own Assets */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Own Files ({scopedFiles.length})</h3>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/files')}>Open Files</button>
          </div>
          {scopedFiles.length === 0 ? (
            <EmptyState title="No files linked to this PACS" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>File No.</th><th>Subject</th><th>Holder</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedFiles.map((f) => (
                    <tr key={f.id}>
                      <td><strong>{f.fileNumber}</strong></td>
                      <td>{f.subject}</td>
                      <td>{f.currentHolder}</td>
                      <td><Badge variant={statusVariant(f.status)}>{f.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Own Assets ({scopedAssets.length})</h3>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/assets')}>Open Assets</button>
          </div>
          {scopedAssets.length === 0 ? (
            <EmptyState title="No assets assigned to this PACS" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Asset ID</th><th>Name</th><th>Qty</th><th>Status</th></tr></thead>
                <tbody>
                  {scopedAssets.map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.assetId}</strong></td>
                      <td>{a.name}</td>
                      <td>{a.quantity}</td>
                      <td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
