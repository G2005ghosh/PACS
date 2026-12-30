import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  ChevronDown,
  ChevronRight,
  MapPin,
  Building2,
  GitBranch,
  Shield,
  Landmark,
  Search,
  FilterX,
  Edit3,
  ShieldAlert,
  RefreshCw,
  GitMerge,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { AppError, DemoPacsMaster } from '../../types';
import {
  DEMO_DEPARTMENTS,
  DEMO_DISTRICTS,
  DEMO_PACS,
  DEMO_SOCIETIES,
} from '../../data/demoData';
import { canEscalateOwnRole, filterRecordsByScope } from '../../utils/rbac';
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
import { createConflictError } from '../../utils/errorHandler';
import { getISTDateKey } from '../../utils/dateTime';

const PAGE_SIZE = 5;

const MATRIX_MODULES: {
  module: string;
  actions: string[];
  centralAdmin: string;
  societyAdmin: string;
  ceoDrc: string;
  districtUser: string;
  pacsUser: string;
  ecourseUser: string;
}[] = [
  {
    module: 'Complaints',
    actions: ['view', 'create', 'assign', 'escalate', 'close'],
    centralAdmin: 'Full',
    societyAdmin: 'Assign (Society)',
    ceoDrc: 'Assign & Escalate',
    districtUser: 'Assign (District)',
    pacsUser: 'Own PACS',
    ecourseUser: 'Denied',
  },
  {
    module: 'Solutions',
    actions: ['view', 'create', 'verify'],
    centralAdmin: 'Full',
    societyAdmin: 'Verify',
    ceoDrc: 'Verify',
    districtUser: 'Verify',
    pacsUser: 'View Own',
    ecourseUser: 'Denied',
  },
  {
    module: 'PACS & Bank Status',
    actions: ['view', 'compare', 'verify', 'export'],
    centralAdmin: 'Full',
    societyAdmin: 'Verify',
    ceoDrc: 'Verify',
    districtUser: 'View',
    pacsUser: 'Own PACS',
    ecourseUser: 'Denied',
  },
  {
    module: 'Assets',
    actions: ['view', 'create', 'update', 'forward', 'dispose'],
    centralAdmin: 'Full (+Dispose)',
    societyAdmin: 'Update / Forward',
    ceoDrc: 'View',
    districtUser: 'Update / Forward',
    pacsUser: 'Update Own',
    ecourseUser: 'Denied',
  },
  {
    module: 'File Movement',
    actions: ['view', 'create', 'forward', 'acknowledge', 'return', 'approve', 'close'],
    centralAdmin: 'Full',
    societyAdmin: 'Ack / Fwd / Ret',
    ceoDrc: 'Full [UQ-01]',
    districtUser: 'Ack / Fwd / Ret',
    pacsUser: 'Ack / Fwd',
    ecourseUser: 'Denied',
  },
  {
    module: 'Settings & Masters',
    actions: ['settings:configure', 'pacs:update_profile', 'pacs:change_status', 'roles:configure'],
    centralAdmin: 'Full',
    societyAdmin: 'Denied',
    ceoDrc: 'Denied',
    districtUser: 'Denied',
    pacsUser: 'Denied',
    ecourseUser: 'Denied',
  },
  {
    module: 'Audit Logs',
    actions: ['view (read-only)', 'export'],
    centralAdmin: 'Read-Only',
    societyAdmin: 'Denied',
    ceoDrc: 'Pending [UQ-01]',
    districtUser: 'Denied',
    pacsUser: 'Denied',
    ecourseUser: 'Denied',
  },
];

export const SettingsPage: React.FC = () => {
  const {
    notify,
    session,
    recordAuditDemo,
    hasPerm,
    effectiveScope,
    roleKey,
    role,
    sessionTimeoutMinutes,
    setSessionTimeoutMinutes,
    reportingPeriod,
    setReportingPeriod,
  } = useApp();
  const chart = useChartTheme();

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const [tab, setTab] = useState<'config' | 'districts' | 'societies' | 'pacs' | 'departments' | 'roles'>('config');
  const [openMod, setOpenMod] = useState<string>('Complaints');

  // System Config state synced with AppContext.sessionTimeoutMinutes & AppContext.reportingPeriod
  const [sessionTimeout, setSessionTimeout] = useState<string>(() => String(sessionTimeoutMinutes));
  const [reportingPeriodInput, setReportingPeriodInput] = useState<string>(() => reportingPeriod);
  const [complaintSla, setComplaintSla] = useState<string>('[Pending]');
  const [fileSla, setFileSla] = useState<string>('[Pending]');
  const [configVersion, setConfigVersion] = useState<number>(3);
  const [configFieldErrors, setConfigFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setSessionTimeout(String(sessionTimeoutMinutes));
  }, [sessionTimeoutMinutes]);

  useEffect(() => {
    setReportingPeriodInput(reportingPeriod);
  }, [reportingPeriod]);

  // Config confirmation modal + 409 test state
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [configReason, setConfigReason] = useState<string>('');
  const [configReasonError, setConfigReasonError] = useState<string>('');
  const [configConflict, setConfigConflict] = useState<AppError | null>(null);

  // Master list filters, sort & pagination
  const [districtSearch, setDistrictSearch] = useState<string>('');
  const [districtStatus, setDistrictStatus] = useState<string>('ALL');
  const [districtSortKey, setDistrictSortKey] = useState<string>('code');
  const [districtSortDir, setDistrictSortDir] = useState<'asc' | 'desc'>('asc');
  const [districtPage, setDistrictPage] = useState<number>(1);

  const [societySearch, setSocietySearch] = useState<string>('');
  const [societyDistrict, setSocietyDistrict] = useState<string>('ALL');
  const [societyStatus, setSocietyStatus] = useState<string>('ALL');
  const [societySortKey, setSocietySortKey] = useState<string>('code');
  const [societySortDir, setSocietySortDir] = useState<'asc' | 'desc'>('asc');
  const [societyPage, setSocietyPage] = useState<number>(1);

  // Stateful DEMO_PACS master list
  const [pacsList, setPacsList] = useState<DemoPacsMaster[]>(DEMO_PACS);
  const [pacsSearch, setPacsSearch] = useState<string>('');
  const [pacsDistrict, setPacsDistrict] = useState<string>('ALL');
  const [pacsStatus, setPacsStatus] = useState<string>('ALL');
  const [pacsSortKey, setPacsSortKey] = useState<string>('code');
  const [pacsSortDir, setPacsSortDir] = useState<'asc' | 'desc'>('asc');
  const [pacsPage, setPacsPage] = useState<number>(1);

  // Separated PACS Profile DetailDrawer (pacs:update_profile — strictly strips status)
  const [profileTarget, setProfileTarget] = useState<DemoPacsMaster | null>(null);
  const [profileName, setProfileName] = useState<string>('');
  const [profileDistrict, setProfileDistrict] = useState<string>('');
  const [profileSociety, setProfileSociety] = useState<string>('');
  const [profileRegNo, setProfileRegNo] = useState<string>('');
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});

  // Separated PACS Privileged Status Modal (pacs:change_status)
  const [statusTarget, setStatusTarget] = useState<DemoPacsMaster | null>(null);
  const [nextPacsStatus, setNextPacsStatus] = useState<DemoPacsMaster['status']>('ACTIVE');
  const [pacsStatusReason, setPacsStatusReason] = useState<string>('');
  const [pacsStatusErrors, setPacsStatusErrors] = useState<Record<string, string>>({});

  // Departments filter, sort & pagination
  const [deptSearch, setDeptSearch] = useState<string>('');
  const [deptLevel, setDeptLevel] = useState<string>('ALL');
  const [deptSortKey, setDeptSortKey] = useState<string>('code');
  const [deptSortDir, setDeptSortDir] = useState<'asc' | 'desc'>('asc');
  const [deptPage, setDeptPage] = useState<number>(1);

  useEffect(() => setDistrictPage(1), [districtSearch, districtStatus]);
  useEffect(() => setSocietyPage(1), [societySearch, societyDistrict, societyStatus]);
  useEffect(() => setPacsPage(1), [pacsSearch, pacsDistrict, pacsStatus]);
  useEffect(() => setDeptPage(1), [deptSearch, deptLevel]);

  const scopedDistricts = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_DISTRICTS, (d) => ({
        module: 'settings',
        district: d.name.replace(' (Demo)', ''),
      })),
    [scopeSubject],
  );

  const scopedSocieties = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_SOCIETIES, (s) => ({
        module: 'settings',
        district: s.district,
        society: s.name,
      })),
    [scopeSubject],
  );

  const scopedPacsMaster = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, pacsList, (p) => ({
        module: 'settings',
        district: p.district,
        society: p.society,
        pacs: p.name,
        pacsCode: p.code,
      })),
    [pacsList, scopeSubject],
  );

  const scopedDepts = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_DEPARTMENTS, (dep) => ({
        module: 'settings',
        district: dep.district,
        department: dep.name,
      })),
    [scopeSubject],
  );

  const filteredDistricts = useMemo(() => {
    const q = districtSearch.trim().toLowerCase();
    const list = scopedDistricts.filter((d) => {
      const sOk = districtStatus === 'ALL' || d.status === districtStatus;
      const tOk = !q || `${d.code} ${d.name} ${d.stateCode}`.toLowerCase().includes(q);
      return sOk && tOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (districtSortKey === 'societies' || districtSortKey === 'pacs') {
        return districtSortDir === 'asc'
          ? a[districtSortKey] - b[districtSortKey]
          : b[districtSortKey] - a[districtSortKey];
      }
      const va = String(a[districtSortKey as keyof (typeof DEMO_DISTRICTS)[number]] ?? '').toLowerCase();
      const vb = String(b[districtSortKey as keyof (typeof DEMO_DISTRICTS)[number]] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return districtSortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [districtSearch, districtSortDir, districtSortKey, districtStatus, scopedDistricts]);

  const filteredSocieties = useMemo(() => {
    const q = societySearch.trim().toLowerCase();
    const list = scopedSocieties.filter((s) => {
      const dOk = societyDistrict === 'ALL' || s.district === societyDistrict;
      const stOk = societyStatus === 'ALL' || s.status === societyStatus;
      const tOk = !q || `${s.code} ${s.name} ${s.district}`.toLowerCase().includes(q);
      return dOk && stOk && tOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (societySortKey === 'pacsCount') {
        return societySortDir === 'asc' ? a.pacsCount - b.pacsCount : b.pacsCount - a.pacsCount;
      }
      const va = String(a[societySortKey as keyof (typeof DEMO_SOCIETIES)[number]] ?? '').toLowerCase();
      const vb = String(b[societySortKey as keyof (typeof DEMO_SOCIETIES)[number]] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return societySortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedSocieties, societySearch, societyDistrict, societySortDir, societySortKey, societyStatus]);

  const filteredPacs = useMemo(() => {
    const q = pacsSearch.trim().toLowerCase();
    const list = scopedPacsMaster.filter((p) => {
      const dOk = pacsDistrict === 'ALL' || p.district === pacsDistrict;
      const stOk = pacsStatus === 'ALL' || p.status === pacsStatus;
      const tOk = !q || `${p.code} ${p.name} ${p.district} ${p.society} ${p.registrationNo}`.toLowerCase().includes(q);
      return dOk && stOk && tOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      const va = String(a[pacsSortKey as keyof DemoPacsMaster] ?? '').toLowerCase();
      const vb = String(b[pacsSortKey as keyof DemoPacsMaster] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return pacsSortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedPacsMaster, pacsSearch, pacsDistrict, pacsSortDir, pacsSortKey, pacsStatus]);

  const filteredDepts = useMemo(() => {
    const q = deptSearch.trim().toLowerCase();
    const list = scopedDepts.filter((dep) => {
      const lOk = deptLevel === 'ALL' || dep.level === deptLevel;
      const tOk = !q || `${dep.code} ${dep.name} ${dep.district}`.toLowerCase().includes(q);
      return lOk && tOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      const va = String(a[deptSortKey as keyof (typeof DEMO_DEPARTMENTS)[number]] ?? '').toLowerCase();
      const vb = String(b[deptSortKey as keyof (typeof DEMO_DEPARTMENTS)[number]] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return deptSortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [deptSearch, deptLevel, deptSortDir, deptSortKey, scopedDepts]);

  const districtSlice = filteredDistricts.slice((districtPage - 1) * PAGE_SIZE, districtPage * PAGE_SIZE);
  const societySlice = filteredSocieties.slice((societyPage - 1) * PAGE_SIZE, societyPage * PAGE_SIZE);
  const pacsSlice = filteredPacs.slice((pacsPage - 1) * PAGE_SIZE, pacsPage * PAGE_SIZE);
  const deptSlice = filteredDepts.slice((deptPage - 1) * PAGE_SIZE, deptPage * PAGE_SIZE);

  const makeSortHandler = (
    activeKey: string,
    setKey: React.Dispatch<React.SetStateAction<string>>,
    setDir: React.Dispatch<React.SetStateAction<'asc' | 'desc'>>,
  ) => (key: string) => {
    if (activeKey === key) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setKey(key);
      setDir('asc');
    }
  };

  const openConfigConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const timeoutNum = Number(sessionTimeout);
    if (!sessionTimeout.trim() || Number.isNaN(timeoutNum) || timeoutNum < 5 || timeoutNum > 240) {
      errs.sessionTimeout = 'Timeout must be between 5 and 240 minutes.';
    }
    if (!reportingPeriodInput.trim()) {
      errs.reportingPeriod = 'Reporting period label is required.';
    }
    setConfigFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setConfigReason('');
    setConfigReasonError('');
    setConfigConflict(null);
    setConfirmOpen(true);
  };

  const confirmConfigSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (configConflict) return;
    if (!configReason.trim() || configReason.trim().length < 5) {
      setConfigReasonError('Mandatory change reason (minimum 5 characters) is required.');
      return;
    }

    const nextTimeout = Math.max(5, Math.min(240, Math.round(Number(sessionTimeout))));
    const nextPeriod = reportingPeriodInput.trim();
    const prevTimeout = sessionTimeoutMinutes;
    const prevPeriod = reportingPeriod;

    setSessionTimeoutMinutes(nextTimeout);
    setReportingPeriod(nextPeriod);

    recordAuditDemo({
      actor: session?.fullName ?? 'Admin',
      role: session?.roleKey ?? 'CENTRAL_ADMIN',
      module: 'Settings',
      action: 'DEMO_CONFIG_UPDATE',
      recordRef: `system_settings@v${configVersion}`,
      outcome: 'SUCCESS',
      previousValue: `v${configVersion}: timeout=${prevTimeout}m, period=${prevPeriod}`,
      updatedValue: `v${configVersion + 1}: timeout=${nextTimeout}m, period=${nextPeriod}; reason=${configReason.trim()}`,
    });
    setConfigVersion((v) => v + 1);
    notify(`Simulated: System config updated (timeout ${nextTimeout}m, period ${nextPeriod}) & logged.`);
    setConfigReason('');
    setConfigReasonError('');
    setConfirmOpen(false);
  };

  const triggerConfig409 = () => {
    setConfigConflict(createConflictError('system_settings', configVersion, configVersion + 1));
    notify('Simulated HTTP 409 conflict: system_settings was modified by another administrator.');
  };

  const reloadLatestConfig = () => {
    setConfigVersion((v) => v + 1);
    setSessionTimeout(String(sessionTimeoutMinutes));
    setReportingPeriodInput(reportingPeriod);
    setConfigConflict(null);
    setConfigReasonError('');
    notify('Reloaded latest system configuration version cleanly. Review values before saving.');
  };

  const openProfileEdit = (pacs: DemoPacsMaster) => {
    setProfileTarget(pacs);
    setProfileName(pacs.name);
    setProfileDistrict(pacs.district);
    setProfileSociety(pacs.society);
    setProfileRegNo(pacs.registrationNo);
    setProfileErrors({});
  };

  const submitProfileEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileTarget) return;
    const errs: Record<string, string> = {};
    if (!profileName.trim()) errs.name = 'PACS name is required.';
    if (!profileDistrict.trim()) errs.district = 'District is required.';
    if (!profileSociety.trim()) errs.society = 'Society is required.';
    if (!profileRegNo.trim()) errs.registrationNo = 'Registration number is required.';
    setProfileErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const today = getISTDateKey(new Date());
    // Explicitly strip status: preserve existing profileTarget.status unchanged (PRM-05)
    setPacsList((prev) =>
      prev.map((p) =>
        p.id === profileTarget.id
          ? {
              ...p,
              name: profileName.trim(),
              district: profileDistrict.trim(),
              society: profileSociety.trim(),
              registrationNo: profileRegNo.trim(),
              updatedAt: today,
            }
          : p,
      ),
    );
    recordAuditDemo({
      actor: session?.fullName ?? 'Admin',
      role: session?.roleKey ?? 'CENTRAL_ADMIN',
      module: 'PACS Master',
      action: 'PACS_PROFILE_UPDATED',
      recordRef: profileTarget.code,
      outcome: 'SUCCESS',
      previousValue: `${profileTarget.name} (${profileTarget.registrationNo})`,
      updatedValue: `${profileName.trim()} (${profileRegNo.trim()}) [status stripped]`,
    });
    notify(`Updated profile for ${profileTarget.code} (pacs:update_profile — status untouched).`);
    setProfileTarget(null);
  };

  const openStatusChange = (pacs: DemoPacsMaster) => {
    setStatusTarget(pacs);
    setNextPacsStatus(pacs.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
    setPacsStatusReason('');
    setPacsStatusErrors({});
  };

  const submitStatusChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusTarget) return;
    const errs: Record<string, string> = {};
    if (nextPacsStatus === statusTarget.status) {
      errs.status = `PACS is already ${statusTarget.status}. Choose a different target status.`;
    }
    if (!pacsStatusReason.trim() || pacsStatusReason.trim().length < 6) {
      errs.reason = 'Mandatory governance reason (minimum 6 characters) is required.';
    }
    setPacsStatusErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const today = getISTDateKey(new Date());
    setPacsList((prev) =>
      prev.map((p) =>
        p.id === statusTarget.id ? { ...p, status: nextPacsStatus, updatedAt: today } : p,
      ),
    );
    recordAuditDemo({
      actor: session?.fullName ?? 'Admin',
      role: session?.roleKey ?? 'CENTRAL_ADMIN',
      module: 'PACS Master',
      action: 'PACS_STATUS_CHANGED_PRIVILEGED',
      recordRef: statusTarget.code,
      outcome: 'SUCCESS',
      previousValue: statusTarget.status,
      updatedValue: `${nextPacsStatus} (${pacsStatusReason.trim()})`,
    });
    notify(`Privileged status change logged for ${statusTarget.code}: ${statusTarget.status} → ${nextPacsStatus}.`);
    setStatusTarget(null);
  };

  return (
    <>
      <PageHeader
        title="Settings, Master Registries & RBAC Matrix"
        subtitle="FR-076, FR-082, FR-084, FR-086 · Live session timeout, reporting period & separated PACS controls"
        actions={<DemoDataBanner />}
      />

      <div className="kpi-grid cols-5">
        <KpiCard
          label="Districts"
          value={scopedDistricts.length}
          meta="Master registry"
          icon={<MapPin size={18} />}
          accent={chart.teal}
          onClick={() => setTab('districts')}
          active={tab === 'districts'}
        />
        <KpiCard
          label="Societies"
          value={scopedSocieties.length}
          meta="Linked to districts"
          icon={<Building2 size={18} />}
          accent={chart.emerald}
          onClick={() => setTab('societies')}
          active={tab === 'societies'}
        />
        <KpiCard
          label="PACS Masters"
          value={scopedPacsMaster.length}
          meta="Separated PRM-05 actions"
          icon={<Landmark size={18} />}
          accent={chart.primary}
          onClick={() => setTab('pacs')}
          active={tab === 'pacs'}
        />
        <KpiCard
          label="Departments"
          value={scopedDepts.length}
          meta="REQ-01 master"
          icon={<GitBranch size={18} />}
          accent={chart.info}
          onClick={() => setTab('departments')}
          active={tab === 'departments'}
        />
        <KpiCard
          label="RBAC Modules"
          value={MATRIX_MODULES.length}
          meta="Permission matrix"
          icon={<Shield size={18} />}
          accent={chart.warning}
          onClick={() => setTab('roles')}
          active={tab === 'roles'}
        />
      </div>

      <ChartCard
        title="Organizational Footprint by District"
        subtitle="Societies & PACS driven from master collections (click bar to inspect PACS)"
        height={220}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={scopedDistricts}>
            <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
            <XAxis dataKey="name" tick={{ fill: chart.axisText, fontSize: 12 }} />
            <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={chart.tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar
              dataKey="societies"
              name="Societies"
              fill={chart.teal}
              radius={[4, 4, 0, 0]}
              style={{ cursor: 'pointer' }}
              onClick={() => setTab('societies')}
              isAnimationActive
            />
            <Bar
              dataKey="pacs"
              name="PACS"
              fill={chart.emerald}
              radius={[4, 4, 0, 0]}
              style={{ cursor: 'pointer' }}
              onClick={() => setTab('pacs')}
              isAnimationActive
            />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <div className="card">
        <div className="tabs">
          <button type="button" className={`tab-btn ${tab === 'config' ? 'active' : ''}`} onClick={() => setTab('config')}>
            System Config
          </button>
          <button type="button" className={`tab-btn ${tab === 'districts' ? 'active' : ''}`} onClick={() => setTab('districts')}>
            Districts ({DEMO_DISTRICTS.length})
          </button>
          <button type="button" className={`tab-btn ${tab === 'societies' ? 'active' : ''}`} onClick={() => setTab('societies')}>
            Societies ({DEMO_SOCIETIES.length})
          </button>
          <button type="button" className={`tab-btn ${tab === 'pacs' ? 'active' : ''}`} onClick={() => setTab('pacs')}>
            PACS ({pacsList.length})
          </button>
          <button type="button" className={`tab-btn ${tab === 'departments' ? 'active' : ''}`} onClick={() => setTab('departments')}>
            Departments (REQ-01)
          </button>
          <button type="button" className={`tab-btn ${tab === 'roles' ? 'active' : ''}`} onClick={() => setTab('roles')}>
            Roles &amp; Permission Matrix
          </button>
        </div>

        {/* 1. System Config Tab */}
        {tab === 'config' && (
          <form onSubmit={openConfigConfirm} style={{ maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                Active Config Version: <code>v{configVersion}</code> · Live Header Session: <code>{sessionTimeoutMinutes}m</code> · Period: <strong>{reportingPeriod}</strong>
              </span>
              <Badge variant="neutral">Confirmation + Audit Reason Required</Badge>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label className="form-label" htmlFor="cfg-timeout">Session Inactivity Timeout (5–240 minutes) *</label>
                <input
                  id="cfg-timeout"
                  type="number"
                  min={5}
                  max={240}
                  className={`input ${configFieldErrors.sessionTimeout ? 'input-invalid' : ''}`}
                  value={sessionTimeout}
                  onChange={(e) => {
                    setSessionTimeout(e.target.value);
                    setConfigFieldErrors((p) => ({ ...p, sessionTimeout: '' }));
                  }}
                />
                <FieldError error={configFieldErrors.sessionTimeout} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="cfg-period">
                  Current Reporting Period * <PendingTag label="UQ-13" />
                </label>
                <input
                  id="cfg-period"
                  className={`input ${configFieldErrors.reportingPeriod ? 'input-invalid' : ''}`}
                  value={reportingPeriodInput}
                  onChange={(e) => {
                    setReportingPeriodInput(e.target.value);
                    setConfigFieldErrors((p) => ({ ...p, reportingPeriod: '' }));
                  }}
                />
                <FieldError error={configFieldErrors.reportingPeriod} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="cfg-cmp-sla">
                  Complaint Overdue SLA (days) <PendingTag label="UQ-04" />
                </label>
                <input id="cfg-cmp-sla" className="input" value={complaintSla} onChange={(e) => setComplaintSla(e.target.value)} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="cfg-file-sla">
                  File Movement SLA (days) <PendingTag label="UQ-04" />
                </label>
                <input id="cfg-file-sla" className="input" value={fileSla} onChange={(e) => setFileSla(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary">
                Save Config (Confirm)
              </button>
            </div>
          </form>
        )}

        {/* 2. Districts Tab */}
        {tab === 'districts' && (
          <>
            <div className="filter-bar" style={{ marginBottom: 12 }}>
              <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 300 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30, width: '100%' }}
                  placeholder="Search district code or name..."
                  value={districtSearch}
                  onChange={(e) => setDistrictSearch(e.target.value)}
                />
              </div>
              <select className="select" value={districtStatus} onChange={(e) => setDistrictStatus(e.target.value)}>
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
              </select>
              {(districtSearch || districtStatus !== 'ALL') && (
                <button type="button" className="btn btn-sm" onClick={() => { setDistrictSearch(''); setDistrictStatus('ALL'); }}>
                  <FilterX size={13} /> Clear
                </button>
              )}
            </div>

            {districtSlice.length === 0 ? (
              <EmptyState title="No districts match your filter" />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Code" sortKey="code" activeKey={districtSortKey} sortDir={districtSortDir} onSort={makeSortHandler(districtSortKey, setDistrictSortKey, setDistrictSortDir)} />
                        <SortableTh label="District Name" sortKey="name" activeKey={districtSortKey} sortDir={districtSortDir} onSort={makeSortHandler(districtSortKey, setDistrictSortKey, setDistrictSortDir)} />
                        <SortableTh label="State Code" sortKey="stateCode" activeKey={districtSortKey} sortDir={districtSortDir} onSort={makeSortHandler(districtSortKey, setDistrictSortKey, setDistrictSortDir)} />
                        <SortableTh label="Societies" sortKey="societies" activeKey={districtSortKey} sortDir={districtSortDir} onSort={makeSortHandler(districtSortKey, setDistrictSortKey, setDistrictSortDir)} />
                        <SortableTh label="PACS" sortKey="pacs" activeKey={districtSortKey} sortDir={districtSortDir} onSort={makeSortHandler(districtSortKey, setDistrictSortKey, setDistrictSortDir)} />
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {districtSlice.map((d) => (
                        <tr key={d.id}>
                          <td><code>{d.code}</code></td>
                          <td><strong>{d.name}</strong></td>
                          <td>{d.stateCode}</td>
                          <td>{d.societies}</td>
                          <td>{d.pacs}</td>
                          <td><Badge variant="success">{d.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mobile-cards">
                  {districtSlice.map((d) => (
                    <div className="mobile-data-card" key={d.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <code>{d.code}</code>
                        <Badge variant="success">{d.status}</Badge>
                      </div>
                      <strong>{d.name}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Societies: {d.societies} · PACS: {d.pacs} · {d.stateCode}
                      </div>
                    </div>
                  ))}
                </div>
                <PaginationBar page={districtPage} pageSize={PAGE_SIZE} total={filteredDistricts.length} onPageChange={setDistrictPage} />
              </>
            )}
          </>
        )}

        {/* 3. Societies Tab */}
        {tab === 'societies' && (
          <>
            <div className="filter-bar" style={{ marginBottom: 12 }}>
              <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 300 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30, width: '100%' }}
                  placeholder="Search society code or name..."
                  value={societySearch}
                  onChange={(e) => setSocietySearch(e.target.value)}
                />
              </div>
              <select className="select" value={societyDistrict} onChange={(e) => setSocietyDistrict(e.target.value)}>
                <option value="ALL">All Districts</option>
                {Array.from(new Set(DEMO_SOCIETIES.map((s) => s.district))).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select className="select" value={societyStatus} onChange={(e) => setSocietyStatus(e.target.value)}>
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
              {(societySearch || societyDistrict !== 'ALL' || societyStatus !== 'ALL') && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => { setSocietySearch(''); setSocietyDistrict('ALL'); setSocietyStatus('ALL'); }}
                >
                  <FilterX size={13} /> Clear
                </button>
              )}
            </div>

            {societySlice.length === 0 ? (
              <EmptyState title="No societies match your filter" />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Code" sortKey="code" activeKey={societySortKey} sortDir={societySortDir} onSort={makeSortHandler(societySortKey, setSocietySortKey, setSocietySortDir)} />
                        <SortableTh label="Society Name" sortKey="name" activeKey={societySortKey} sortDir={societySortDir} onSort={makeSortHandler(societySortKey, setSocietySortKey, setSocietySortDir)} />
                        <SortableTh label="District" sortKey="district" activeKey={societySortKey} sortDir={societySortDir} onSort={makeSortHandler(societySortKey, setSocietySortKey, setSocietySortDir)} />
                        <SortableTh label="Linked PACS" sortKey="pacsCount" activeKey={societySortKey} sortDir={societySortDir} onSort={makeSortHandler(societySortKey, setSocietySortKey, setSocietySortDir)} />
                        <SortableTh label="Status" sortKey="status" activeKey={societySortKey} sortDir={societySortDir} onSort={makeSortHandler(societySortKey, setSocietySortKey, setSocietySortDir)} />
                      </tr>
                    </thead>
                    <tbody>
                      {societySlice.map((s) => (
                        <tr key={s.id}>
                          <td><code>{s.code}</code></td>
                          <td><strong>{s.name}</strong></td>
                          <td>{s.district}</td>
                          <td>{s.pacsCount}</td>
                          <td><Badge variant={statusVariant(s.status)}>{s.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mobile-cards">
                  {societySlice.map((s) => (
                    <div className="mobile-data-card" key={s.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <code>{s.code}</code>
                        <Badge variant={statusVariant(s.status)}>{s.status}</Badge>
                      </div>
                      <strong>{s.name}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        District: {s.district} · Linked PACS: {s.pacsCount}
                      </div>
                    </div>
                  ))}
                </div>
                <PaginationBar page={societyPage} pageSize={PAGE_SIZE} total={filteredSocieties.length} onPageChange={setSocietyPage} />
              </>
            )}
          </>
        )}

        {/* 4. PACS Tab (Backed by DEMO_PACS; strictly separated permissions) */}
        {tab === 'pacs' && (
          <>
            <Notice variant="warning">
              <strong>Separated Permissions (PRM-05):</strong> Profile editing uses <code>pacs:update_profile</code> (strictly strips <code>status</code>). Changing PACS status requires separate privileged <code>pacs:change_status</code> + mandatory reason + audit log.
            </Notice>

            <div className="filter-bar" style={{ margin: '12px 0' }}>
              <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 300 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30, width: '100%' }}
                  placeholder="Search PACS code, name, registration..."
                  value={pacsSearch}
                  onChange={(e) => setPacsSearch(e.target.value)}
                />
              </div>
              <select className="select" value={pacsDistrict} onChange={(e) => setPacsDistrict(e.target.value)}>
                <option value="ALL">All Districts</option>
                {Array.from(new Set(pacsList.map((p) => p.district))).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select className="select" value={pacsStatus} onChange={(e) => setPacsStatus(e.target.value)}>
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="SUSPENDED">Suspended</option>
              </select>
              {(pacsSearch || pacsDistrict !== 'ALL' || pacsStatus !== 'ALL') && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => { setPacsSearch(''); setPacsDistrict('ALL'); setPacsStatus('ALL'); }}
                >
                  <FilterX size={13} /> Clear
                </button>
              )}
            </div>

            {pacsSlice.length === 0 ? (
              <EmptyState title="No PACS records match your filter" />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Code" sortKey="code" activeKey={pacsSortKey} sortDir={pacsSortDir} onSort={makeSortHandler(pacsSortKey, setPacsSortKey, setPacsSortDir)} />
                        <SortableTh label="PACS Name" sortKey="name" activeKey={pacsSortKey} sortDir={pacsSortDir} onSort={makeSortHandler(pacsSortKey, setPacsSortKey, setPacsSortDir)} />
                        <SortableTh label="District & Society" sortKey="district" activeKey={pacsSortKey} sortDir={pacsSortDir} onSort={makeSortHandler(pacsSortKey, setPacsSortKey, setPacsSortDir)} />
                        <SortableTh label="Registration No." sortKey="registrationNo" activeKey={pacsSortKey} sortDir={pacsSortDir} onSort={makeSortHandler(pacsSortKey, setPacsSortKey, setPacsSortDir)} />
                        <SortableTh label="Updated" sortKey="updatedAt" activeKey={pacsSortKey} sortDir={pacsSortDir} onSort={makeSortHandler(pacsSortKey, setPacsSortKey, setPacsSortDir)} />
                        <SortableTh label="Status" sortKey="status" activeKey={pacsSortKey} sortDir={pacsSortDir} onSort={makeSortHandler(pacsSortKey, setPacsSortKey, setPacsSortDir)} />
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pacsSlice.map((p) => (
                        <tr key={p.id}>
                          <td><code>{p.code}</code></td>
                          <td><strong>{p.name}</strong></td>
                          <td>
                            <div>{p.district}</div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{p.society}</div>
                          </td>
                          <td><code>{p.registrationNo}</code></td>
                          <td>{p.updatedAt}</td>
                          <td><Badge variant={statusVariant(p.status)}>{p.status}</Badge></td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {hasPerm('pacs:update_profile') && (
                                <button type="button" className="btn btn-sm" onClick={() => openProfileEdit(p)}>
                                  <Edit3 size={13} /> Edit Profile
                                </button>
                              )}
                              {hasPerm('pacs:change_status') && (
                                <button type="button" className="btn btn-sm btn-danger" onClick={() => openStatusChange(p)}>
                                  <ShieldAlert size={13} /> Change Status
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-cards">
                  {pacsSlice.map((p) => (
                    <div className="mobile-data-card" key={p.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <code>{p.code}</code>
                        <Badge variant={statusVariant(p.status)}>{p.status}</Badge>
                      </div>
                      <strong>{p.name}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {p.district} · {p.society}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                        Reg: <code>{p.registrationNo}</code> · Updated {p.updatedAt}
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                        {hasPerm('pacs:update_profile') && (
                          <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => openProfileEdit(p)}>
                            <Edit3 size={13} /> Edit Profile
                          </button>
                        )}
                        {hasPerm('pacs:change_status') && (
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => openStatusChange(p)}>
                            <ShieldAlert size={13} /> Change Status
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <PaginationBar page={pacsPage} pageSize={PAGE_SIZE} total={filteredPacs.length} onPageChange={setPacsPage} />
              </>
            )}
          </>
        )}

        {/* 5. Departments Tab (REQ-01) */}
        {tab === 'departments' && (
          <>
            <div className="filter-bar" style={{ marginBottom: 12 }}>
              <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 300 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30, width: '100%' }}
                  placeholder="Search department code or name..."
                  value={deptSearch}
                  onChange={(e) => setDeptSearch(e.target.value)}
                />
              </div>
              <select className="select" value={deptLevel} onChange={(e) => setDeptLevel(e.target.value)}>
                <option value="ALL">All Levels</option>
                <option value="CENTRAL">Central</option>
                <option value="DISTRICT">District</option>
              </select>
              {(deptSearch || deptLevel !== 'ALL') && (
                <button type="button" className="btn btn-sm" onClick={() => { setDeptSearch(''); setDeptLevel('ALL'); }}>
                  <FilterX size={13} /> Clear
                </button>
              )}
            </div>

            {deptSlice.length === 0 ? (
              <EmptyState title="No departments match your filter" />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Code" sortKey="code" activeKey={deptSortKey} sortDir={deptSortDir} onSort={makeSortHandler(deptSortKey, setDeptSortKey, setDeptSortDir)} />
                        <SortableTh label="Department Name" sortKey="name" activeKey={deptSortKey} sortDir={deptSortDir} onSort={makeSortHandler(deptSortKey, setDeptSortKey, setDeptSortDir)} />
                        <SortableTh label="Level" sortKey="level" activeKey={deptSortKey} sortDir={deptSortDir} onSort={makeSortHandler(deptSortKey, setDeptSortKey, setDeptSortDir)} />
                        <SortableTh label="District Scope" sortKey="district" activeKey={deptSortKey} sortDir={deptSortDir} onSort={makeSortHandler(deptSortKey, setDeptSortKey, setDeptSortDir)} />
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deptSlice.map((dep) => (
                        <tr key={dep.id}>
                          <td><code>{dep.code}</code></td>
                          <td><strong>{dep.name}</strong></td>
                          <td><Badge variant="info">{dep.level}</Badge></td>
                          <td>{dep.district}</td>
                          <td><Badge variant="success">{dep.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mobile-cards">
                  {deptSlice.map((dep) => (
                    <div className="mobile-data-card" key={dep.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <code>{dep.code}</code>
                        <Badge variant="success">{dep.status}</Badge>
                      </div>
                      <strong>{dep.name}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Level: {dep.level} · Scope: {dep.district}
                      </div>
                    </div>
                  ))}
                </div>
                <PaginationBar page={deptPage} pageSize={PAGE_SIZE} total={filteredDepts.length} onPageChange={setDeptPage} />
              </>
            )}
          </>
        )}

        {/* 6. Roles & Permission Matrix Tab */}
        {tab === 'roles' && (
          <>
            <Notice variant="info">
              <strong>Least Privilege &amp; Self-Escalation Guard:</strong> Ordinary users cannot grant themselves administrative permissions (client self-escalation allowed: <code>{String(canEscalateOwnRole())}</code>). Desktop shows the comparative SRS matrix; mobile renders 44px touch-friendly accordions.
            </Notice>

            <div className="desktop-table-wrap table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Actions</th>
                    <th>Central Admin</th>
                    <th>Society Admin</th>
                    <th>CEO / DRC</th>
                    <th>District User</th>
                    <th>PACS User</th>
                    <th>e-Course</th>
                  </tr>
                </thead>
                <tbody>
                  {MATRIX_MODULES.map((m) => (
                    <tr key={m.module}>
                      <td><strong>{m.module}</strong></td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {m.actions.map((a) => <Badge key={a} variant="neutral">{a}</Badge>)}
                        </div>
                      </td>
                      <td><Badge variant="success">{m.centralAdmin}</Badge></td>
                      <td><Badge variant={m.societyAdmin === 'Denied' ? 'danger' : 'warning'}>{m.societyAdmin}</Badge></td>
                      <td><Badge variant={m.ceoDrc === 'Denied' ? 'danger' : m.ceoDrc.includes('Pending') ? 'pending' : 'warning'}>{m.ceoDrc}</Badge></td>
                      <td><Badge variant={m.districtUser === 'Denied' ? 'danger' : 'warning'}>{m.districtUser}</Badge></td>
                      <td><Badge variant={m.pacsUser === 'Denied' ? 'danger' : 'info'}>{m.pacsUser}</Badge></td>
                      <td><Badge variant="danger">{m.ecourseUser}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards" style={{ marginTop: 12 }}>
              {MATRIX_MODULES.map((m) => {
                const isOpen = openMod === m.module;
                return (
                  <div className="accordion-card" key={m.module}>
                    <button
                      type="button"
                      className="accordion-header"
                      aria-expanded={isOpen}
                      onClick={() => setOpenMod(isOpen ? '' : m.module)}
                    >
                      <span>{m.module}</span>
                      {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>
                    {isOpen && (
                      <div className="accordion-body">
                        <div style={{ fontSize: 12, color: 'var(--text-soft)', fontWeight: 600 }}>Actions</div>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {m.actions.map((a) => <Badge key={a} variant="neutral">{a}</Badge>)}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 6, fontSize: 12 }}>
                          <div><strong>Central Admin:</strong> {m.centralAdmin}</div>
                          <div><strong>Society Admin:</strong> {m.societyAdmin}</div>
                          <div><strong>CEO / DRC:</strong> {m.ceoDrc}</div>
                          <div><strong>District User:</strong> {m.districtUser}</div>
                          <div><strong>PACS User:</strong> {m.pacsUser}</div>
                          <div><strong>e-Course:</strong> {m.ecourseUser}</div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* System Config Confirmation Modal (Mandatory Reason + Simulated 409 Conflict Test) */}
      <Modal
        open={confirmOpen}
        onClose={() => { setConfirmOpen(false); setConfigReason(''); setConfigReasonError(''); setConfigConflict(null); }}
        title="Confirm Sensitive Configuration Change"
        footer={
          configConflict ? (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => { setConfirmOpen(false); setConfigConflict(null); }}
              >
                Cancel Editing
              </button>
              <button type="button" className="btn btn-primary" onClick={reloadLatestConfig}>
                <RefreshCw size={14} /> Reload Latest Config (v{configConflict.details?.currentVersion})
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => { setConfirmOpen(false); setConfigReason(''); setConfigReasonError(''); }}
              >
                Cancel
              </button>
              <button type="button" className="btn" onClick={triggerConfig409}>
                <GitMerge size={14} /> Simulate 409 Conflict
              </button>
              <button type="submit" form="config-confirm-form" className="btn btn-primary">
                Confirm &amp; Log (Demo)
              </button>
            </>
          )
        }
      >
        {configConflict ? (
          <>
            <Notice variant="danger">
              <strong>HTTP 409 · Optimistic Concurrency Conflict:</strong> Configuration was updated by another administrator from{' '}
              <code>v{configConflict.details?.previousVersion}</code> to <code>v{configConflict.details?.currentVersion}</code>. Your draft was NOT overwritten.
            </Notice>
            <div className="error-diff-grid">
              <div className="error-diff-box">
                <div style={{ fontWeight: 700 }}>Your Draft (<code>v{configConflict.details?.previousVersion}</code>)</div>
                <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>Timeout: {sessionTimeout} min</div>
                <div style={{ color: 'var(--text-muted)' }}>Period: {reportingPeriodInput}</div>
              </div>
              <div className="error-diff-box" style={{ borderColor: 'var(--primary)' }}>
                <div style={{ fontWeight: 700, color: 'var(--primary)' }}>Server Latest (<code>v{configConflict.details?.currentVersion}</code>)</div>
                <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>Timeout: {sessionTimeoutMinutes} min</div>
                <div style={{ color: 'var(--text-muted)' }}>Period: {reportingPeriod}</div>
              </div>
            </div>
          </>
        ) : (
          <>
            <Notice variant="warning">
              Frontend confirmation is UX only — <strong>not</strong> a security control. Production backend enforces server-side RBAC, audit logging, and optional step-up MFA (pending approved policy).
            </Notice>
            <form id="config-confirm-form" onSubmit={confirmConfigSave} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="cfg-reason">Mandatory Change Reason *</label>
                <textarea
                  id="cfg-reason"
                  className={`textarea ${configReasonError ? 'input-invalid' : ''}`}
                  value={configReason}
                  onChange={(e) => {
                    setConfigReason(e.target.value);
                    setConfigReasonError('');
                  }}
                  placeholder="Reference approval memo or operational reason..."
                />
                <FieldError error={configReasonError} />
              </div>
            </form>
          </>
        )}
      </Modal>

      {/* Separated PACS Profile Edit DetailDrawer (pacs:update_profile — strictly strips status) */}
      <DetailDrawer
        open={Boolean(profileTarget)}
        onClose={() => setProfileTarget(null)}
        title={profileTarget ? `Edit PACS Profile — ${profileTarget.code}` : ''}
        subtitle="pacs:update_profile · Profile fields only (status stripped)"
        badge={profileTarget ? <Badge variant={statusVariant(profileTarget.status)}>{profileTarget.status}</Badge> : undefined}
        footer={
          <>
            <button type="submit" form="pacs-profile-form" className="btn btn-primary btn-sm">
              Save Profile (No Status)
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setProfileTarget(null)}>
              Cancel
            </button>
          </>
        }
      >
        {profileTarget && (
          <>
            <Notice variant="info">
              <strong>Profile Scope Only (PRM-05):</strong> The <code>status</code> field (currently{' '}
              <Badge variant={statusVariant(profileTarget.status)}>{profileTarget.status}</Badge>) is stripped from this form and cannot be modified here.
            </Notice>
            <form id="pacs-profile-form" onSubmit={submitProfileEdit} className="form-grid" noValidate>
              <div className="form-field full">
                <label className="form-label" htmlFor="pacs-prof-name">PACS Name *</label>
                <input
                  id="pacs-prof-name"
                  className={`input ${profileErrors.name ? 'input-invalid' : ''}`}
                  value={profileName}
                  onChange={(e) => { setProfileName(e.target.value); setProfileErrors((p) => ({ ...p, name: '' })); }}
                />
                <FieldError error={profileErrors.name} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="pacs-prof-dist">District *</label>
                <input
                  id="pacs-prof-dist"
                  className={`input ${profileErrors.district ? 'input-invalid' : ''}`}
                  value={profileDistrict}
                  onChange={(e) => { setProfileDistrict(e.target.value); setProfileErrors((p) => ({ ...p, district: '' })); }}
                />
                <FieldError error={profileErrors.district} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="pacs-prof-reg">Registration No. *</label>
                <input
                  id="pacs-prof-reg"
                  className={`input ${profileErrors.registrationNo ? 'input-invalid' : ''}`}
                  value={profileRegNo}
                  onChange={(e) => { setProfileRegNo(e.target.value); setProfileErrors((p) => ({ ...p, registrationNo: '' })); }}
                />
                <FieldError error={profileErrors.registrationNo} />
              </div>
              <div className="form-field full">
                <label className="form-label" htmlFor="pacs-prof-soc">Affiliated Society *</label>
                <input
                  id="pacs-prof-soc"
                  className={`input ${profileErrors.society ? 'input-invalid' : ''}`}
                  value={profileSociety}
                  onChange={(e) => { setProfileSociety(e.target.value); setProfileErrors((p) => ({ ...p, society: '' })); }}
                />
                <FieldError error={profileErrors.society} />
              </div>
            </form>
          </>
        )}
      </DetailDrawer>

      {/* Separated PACS Privileged Status Modal (pacs:change_status) */}
      <Modal
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title={statusTarget ? `Privileged PACS Status Change — ${statusTarget.code}` : ''}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setStatusTarget(null)}>Cancel</button>
            <button type="submit" form="pacs-status-form" className="btn btn-danger">Confirm Status Change</button>
          </>
        }
      >
        {statusTarget && (
          <>
            <Notice variant="danger">
              <strong>Privileged Operation (<code>pacs:change_status</code>):</strong> Changing status for{' '}
              <strong>{statusTarget.name}</strong> from <code>{statusTarget.status}</code> requires a governance reason and creates an immutable audit record.
            </Notice>
            <form id="pacs-status-form" onSubmit={submitStatusChange} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="pacs-next-status">Target Status *</label>
                <select
                  id="pacs-next-status"
                  className={`select ${pacsStatusErrors.status ? 'input-invalid' : ''}`}
                  value={nextPacsStatus}
                  onChange={(e) => {
                    setNextPacsStatus(e.target.value as DemoPacsMaster['status']);
                    setPacsStatusErrors((p) => ({ ...p, status: '' }));
                  }}
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </select>
                <FieldError error={pacsStatusErrors.status} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="pacs-status-reason">Mandatory Governance Reason *</label>
                <textarea
                  id="pacs-status-reason"
                  className={`textarea ${pacsStatusErrors.reason ? 'input-invalid' : ''}`}
                  value={pacsStatusReason}
                  onChange={(e) => {
                    setPacsStatusReason(e.target.value);
                    setPacsStatusErrors((p) => ({ ...p, reason: '' }));
                  }}
                  placeholder="Enter statutory order or verification memo reference..."
                />
                <FieldError error={pacsStatusErrors.reason} />
              </div>
            </form>
          </>
        )}
      </Modal>
    </>
  );
};
