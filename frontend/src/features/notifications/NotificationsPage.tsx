import React, { useEffect, useMemo, useState } from 'react';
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
  Bell,
  MailOpen,
  AlertOctagon,
  AlertTriangle,
  CheckCheck,
  ExternalLink,
  Layers,
  SlidersHorizontal,
  X,
  Eye,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_PACS, DEMO_SOCIETIES } from '../../data/demoData';
import { DemoNotification, DemoUpload, NavKey, ScopedResource } from '../../types';
import { canAccessNav, filterRecordsByScope, normalizeOrgName } from '../../utils/rbac';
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

interface NotificationRule {
  code: string;
  event: string;
  channels: string;
  recipients: string;
  enabled: boolean;
}

const INITIAL_RULES: NotificationRule[] = [
  { code: 'CMP_NEW', event: 'New Complaint Registered', channels: 'IN_APP · Email', recipients: 'SA, DU', enabled: true },
  { code: 'CMP_OVERDUE', event: 'Complaint Overdue Reminder', channels: 'IN_APP · SMS', recipients: 'Assigned Officer, CEO/DRC', enabled: true },
  { code: 'SOL_VERIFY', event: 'Solution Verified / Rejected', channels: 'IN_APP', recipients: 'Submitter, Officer', enabled: true },
  { code: 'ATT_DELAY', event: 'Attendance Sync Delayed / N/A', channels: 'IN_APP', recipients: 'Central Admin, DU', enabled: true },
];

const MODULE_ROUTE_MAP: Record<string, { path: string; navKey: NavKey; supportsRecordQuery?: boolean }> = {
  Complaints: { path: '/complaints', navKey: 'complaints', supportsRecordQuery: true },
  'Data Upload': { path: '/uploads', navKey: 'uploads', supportsRecordQuery: true },
  Solutions: { path: '/solutions', navKey: 'solutions' },
  'File Movement': { path: '/files', navKey: 'files', supportsRecordQuery: true },
  Attendance: { path: '/attendance', navKey: 'attendance' },
  'PACS & Bank': { path: '/pacs-bank-status', navKey: 'pacs-bank-status', supportsRecordQuery: true },
  'Bank Accounts': { path: '/bank-accounts', navKey: 'loans-banks' },
  Assets: { path: '/assets', navKey: 'assets', supportsRecordQuery: true },
};

const SEVERITY_ORDER: DemoNotification['severity'][] = ['danger', 'warning', 'info', 'success'];
const SEVERITY_META: Record<DemoNotification['severity'], { title: string; label: string; description: string }> = {
  danger: { title: 'Critical Escalations & Failures', label: 'CRITICAL', description: 'Immediate action or SLA breach alerts' },
  warning: { title: 'Warnings & Pending Corrections', label: 'WARNING', description: 'Validation errors, sync delays, and pending checks' },
  info: { title: 'Operational & Desk Updates', label: 'INFO', description: 'Routine handoffs and verification notices' },
  success: { title: 'Completed & Verified', label: 'SUCCESS', description: 'Resolved and confirmed workflow events' },
};

const PAGE_SIZE = 6;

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

export const NotificationsPage: React.FC = () => {
  const {
    notifications,
    setNotifications,
    complaints,
    uploads,
    files,
    assets,
    pacsBank,
    hasPerm,
    notify,
    roleKey,
    role,
    effectiveScope,
    recordAuditDemo,
    session,
  } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const chart = useChartTheme();

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const scopedComplaintRefs = useMemo(() => {
    const scoped = filterRecordsByScope(scopeSubject, complaints, (c) => ({
      module: 'complaints',
      district: c.district,
      society: c.society,
      pacs: c.pacs,
    }));
    return new Set(scoped.map((c) => c.ref));
  }, [complaints, scopeSubject]);

  const scopedUploadRefs = useMemo(() => {
    const scoped = filterRecordsByScope(scopeSubject, uploads, mapUploadToResource);
    return new Set(scoped.map((u) => u.ref));
  }, [scopeSubject, uploads]);

  const scopedFileRefs = useMemo(() => {
    const scoped = filterRecordsByScope(scopeSubject, files, (f) => {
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
    });
    return new Set(scoped.map((f) => f.fileNumber));
  }, [files, scopeSubject]);

  const scopedAssetRefs = useMemo(() => {
    const scoped = filterRecordsByScope(scopeSubject, assets, (a) => ({
      module: 'assets',
      district: a.district,
      society: a.society,
      pacs: a.pacs,
    }));
    return new Set(scoped.map((a) => a.assetId));
  }, [assets, scopeSubject]);

  const scopedPacsBankRefs = useMemo(() => {
    const scoped = filterRecordsByScope(scopeSubject, pacsBank, (pb) => ({
      module: 'pacs_bank_status',
      district: pb.district,
      society: pb.society,
      pacs: pb.pacsName,
      pacsCode: pb.pacsCode,
    }));
    const refs = new Set<string>();
    scoped.forEach((pb) => {
      refs.add(pb.pacsCode);
      refs.add(pb.id);
    });
    return refs;
  }, [pacsBank, scopeSubject]);

  // PRM-06: Notifications are strictly SELF-scoped and match AppContext.unreadCount 1:1
  const scopedNotifications = useMemo(() => {
    const selfScoped = filterRecordsByScope(scopeSubject, notifications, () => ({
      module: 'notifications',
      loginId: effectiveScope.loginId,
      userId: effectiveScope.userFullName,
    }));

    if (roleKey === 'ECOURSE_USER' || effectiveScope.type === 'COURSE_ONLY') {
      return selfScoped.filter((n) => {
        const modTarget = MODULE_ROUTE_MAP[n.module];
        return (
          !modTarget &&
          ![
            'Complaints',
            'Data Upload',
            'Solutions',
            'File Movement',
            'Attendance',
            'PACS & Bank',
            'Bank Accounts',
            'Assets',
            'Loans & Banks',
            'Users',
          ].includes(n.module)
        );
      });
    }

    if (effectiveScope.type === 'ALL') return selfScoped;

    const knownComplaintRefs = new Set(complaints.map((c) => c.ref));
    const knownUploadRefs = new Set(uploads.map((u) => u.ref));
    const knownFileRefs = new Set(files.map((f) => f.fileNumber));
    const knownAssetRefs = new Set(assets.map((a) => a.assetId));
    const knownPbRefs = new Set<string>();
    pacsBank.forEach((pb) => {
      knownPbRefs.add(pb.pacsCode);
      knownPbRefs.add(pb.id);
    });

    return selfScoped.filter((n) => {
      const modTarget = MODULE_ROUTE_MAP[n.module];
      if (modTarget && !canAccessNav(role, modTarget.navKey, effectiveScope)) {
        return false;
      }
      if (knownComplaintRefs.has(n.ref)) return scopedComplaintRefs.has(n.ref);
      if (knownUploadRefs.has(n.ref)) return scopedUploadRefs.has(n.ref);
      if (knownFileRefs.has(n.ref)) return scopedFileRefs.has(n.ref);
      if (knownAssetRefs.has(n.ref)) return scopedAssetRefs.has(n.ref);
      if (knownPbRefs.has(n.ref)) return scopedPacsBankRefs.has(n.ref);
      return true;
    });
  }, [
    assets,
    complaints,
    effectiveScope,
    files,
    notifications,
    pacsBank,
    role,
    roleKey,
    scopeSubject,
    scopedAssetRefs,
    scopedComplaintRefs,
    scopedFileRefs,
    scopedPacsBankRefs,
    scopedUploadRefs,
    uploads,
  ]);

  const [tab, setTab] = useState<'all' | 'unread' | 'severity' | 'module' | 'rules'>('all');
  const [sevFilter, setSevFilter] = useState('ALL');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedAlert, setSelectedAlert] = useState<DemoNotification | null>(null);

  const [ruleSortKey, setRuleSortKey] = useState<string>('code');
  const [ruleSortDir, setRuleSortDir] = useState<'asc' | 'desc'>('asc');

  const [rules, setRules] = useState<NotificationRule[]>(INITIAL_RULES);
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [newRuleCode, setNewRuleCode] = useState('');
  const [newRuleEvent, setNewRuleEvent] = useState('');
  const [newRuleRecipients, setNewRuleRecipients] = useState('');
  const [ruleErrors, setRuleErrors] = useState<Record<string, string>>({});

  const recordParam = searchParams.get('record')?.trim() || '';
  useEffect(() => {
    if (!recordParam) return;
    const match = scopedNotifications.find(
      (n) => n.id.toLowerCase() === recordParam.toLowerCase() || n.ref.toLowerCase() === recordParam.toLowerCase(),
    );
    if (match) {
      setSelectedAlert(match);
    }
  }, [recordParam, scopedNotifications]);

  const sevColorMap: Record<string, string> = {
    danger: chart.danger,
    warning: chart.warning,
    info: chart.primary,
    success: chart.emerald,
  };

  const unread = scopedNotifications.filter((n) => !n.read).length;
  const read = scopedNotifications.filter((n) => n.read).length;
  const critical = scopedNotifications.filter((n) => n.severity === 'danger').length;
  const warnings = scopedNotifications.filter((n) => n.severity === 'warning').length;

  const availableModules = useMemo(
    () => Array.from(new Set(scopedNotifications.map((n) => n.module))),
    [scopedNotifications],
  );

  const byModule = useMemo(() => {
    const map: Record<string, number> = {};
    scopedNotifications.forEach((n) => {
      map[n.module] = (map[n.module] || 0) + 1;
    });
    return Object.entries(map).map(([module, count]) => ({ module, count }));
  }, [scopedNotifications]);

  const bySev = useMemo(
    () =>
      [
        { name: 'danger', label: 'Critical', value: critical },
        { name: 'warning', label: 'Warning', value: warnings },
        { name: 'info', label: 'Info', value: scopedNotifications.filter((n) => n.severity === 'info').length },
        { name: 'success', label: 'Success', value: scopedNotifications.filter((n) => n.severity === 'success').length },
      ].filter((d) => d.value > 0),
    [scopedNotifications, critical, warnings],
  );

  const filtered = useMemo(() => {
    return scopedNotifications.filter((n) => {
      const tabOk = tab === 'unread' ? !n.read : true;
      const sevOk = sevFilter === 'ALL' || n.severity === sevFilter;
      const modOk = moduleFilter === 'ALL' || n.module === moduleFilter;
      const q = search.trim().toLowerCase();
      const textOk =
        !q ||
        `${n.title} ${n.message} ${n.module} ${n.ref} ${n.channel}`.toLowerCase().includes(q);
      return tabOk && sevOk && modOk && textOk;
    });
  }, [scopedNotifications, tab, sevFilter, moduleFilter, search]);

  const groupedBySeverity = useMemo(() => {
    return SEVERITY_ORDER.map((sev) => ({
      severity: sev,
      meta: SEVERITY_META[sev],
      items: filtered.filter((n) => n.severity === sev),
    })).filter((g) => g.items.length > 0);
  }, [filtered]);

  const groupedByModule = useMemo(() => {
    const map = new Map<string, DemoNotification[]>();
    filtered.forEach((n) => {
      const list = map.get(n.module) ?? [];
      list.push(n);
      map.set(n.module, list);
    });
    return Array.from(map.entries()).map(([module, items]) => ({ module, items }));
  }, [filtered]);

  const sortedRules = useMemo(() => {
    const copy = [...rules];
    copy.sort((a, b) => {
      const va = String(a[ruleSortKey as keyof NotificationRule] ?? '').toLowerCase();
      const vb = String(b[ruleSortKey as keyof NotificationRule] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return ruleSortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [rules, ruleSortKey, ruleSortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleFilterChange = (setter: React.Dispatch<React.SetStateAction<string>>, value: string) => {
    setter(value);
    setPage(1);
  };

  const clearFilters = () => {
    setSevFilter('ALL');
    setModuleFilter('ALL');
    setSearch('');
    setPage(1);
  };

  const markRead = (id: string) => {
    setNotifications((prev) => prev.map((x) => (x.id === id ? { ...x, read: true } : x)));
    setSelectedAlert((prev) => (prev && prev.id === id ? { ...prev, read: true } : prev));
  };

  const markAllRead = () => {
    const scopedIds = new Set(scopedNotifications.map((n) => n.id));
    setNotifications((prev) => prev.map((n) => (scopedIds.has(n.id) ? { ...n, read: true } : n)));
    setSelectedAlert((prev) => (prev && scopedIds.has(prev.id) ? { ...prev, read: true } : prev));
    notify('Simulated: Scoped notifications marked read.');
  };

  const canDeepLink = (n: DemoNotification): boolean => {
    const target = MODULE_ROUTE_MAP[n.module];
    return Boolean(target && canAccessNav(role, target.navKey, effectiveScope));
  };

  const openLinkedModule = (n: DemoNotification) => {
    if (!n.read) markRead(n.id);
    const target = MODULE_ROUTE_MAP[n.module];
    if (target && canAccessNav(role, target.navKey, effectiveScope)) {
      const dest =
        target.supportsRecordQuery && n.ref && n.ref !== 'SYNC-CONFIG'
          ? `${target.path}?record=${encodeURIComponent(n.ref)}`
          : target.path;
      setSelectedAlert(null);
      navigate(dest);
    } else {
      notify(`Module "${n.module}" is not within your current role scope (${roleKey}).`);
    }
  };

  const handleRuleSort = (key: string) => {
    if (ruleSortKey === key) {
      setRuleSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setRuleSortKey(key);
      setRuleSortDir('asc');
    }
  };

  const toggleRule = (code: string) => {
    setRules((prev) => prev.map((r) => (r.code === code ? { ...r, enabled: !r.enabled } : r)));
    notify(`Simulated: Toggled rule ${code}.`);
  };

  const submitNewRule = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!newRuleCode.trim()) errs.code = 'Rule code is required (e.g. FILE_OVERDUE).';
    else if (!/^[A-Z0-9_]{3,24}$/.test(newRuleCode.trim().toUpperCase())) {
      errs.code = 'Use 3–24 uppercase letters, numbers, or underscores.';
    }
    if (!newRuleEvent.trim() || newRuleEvent.trim().length < 5) {
      errs.event = 'Describe the trigger event (at least 5 characters).';
    }
    if (!newRuleRecipients.trim()) {
      errs.recipients = 'Specify at least one recipient role.';
    }

    if (Object.keys(errs).length > 0) {
      setRuleErrors(errs);
      return;
    }

    const code = newRuleCode.trim().toUpperCase();
    setRules((prev) => [
      {
        code,
        event: newRuleEvent.trim(),
        channels: 'IN_APP',
        recipients: newRuleRecipients.trim(),
        enabled: true,
      },
      ...prev,
    ]);
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Notifications',
        action: 'NOTIFICATION_RULE_ADDED',
        recordRef: code,
        outcome: 'SUCCESS',
        previousValue: 'none',
        updatedValue: newRuleEvent.trim(),
      });
    }
    setNewRuleCode('');
    setNewRuleEvent('');
    setNewRuleRecipients('');
    setRuleErrors({});
    setRuleModalOpen(false);
    notify(`Simulated: Notification rule ${code} added.`);
  };

  const severityLabel = (sev: DemoNotification['severity']) => {
    if (sev === 'danger') return 'CRITICAL';
    if (sev === 'warning') return 'WARNING';
    if (sev === 'success') return 'SUCCESS';
    return 'INFO';
  };

  const renderAlertCard = (n: DemoNotification) => {
    const accentColor = sevColorMap[n.severity] || chart.primary;
    return (
      <div
        key={n.id}
        style={{
          padding: '13px 15px',
          border: '1px solid var(--border)',
          borderLeft: `4px solid ${accentColor}`,
          borderRadius: 'var(--radius-sm)',
          background: n.read ? 'var(--surface)' : 'var(--surface-alt)',
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <div style={{ minWidth: 0, flex: '1 1 260px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <Badge variant={statusVariant(severityLabel(n.severity))}>{severityLabel(n.severity)}</Badge>
            <Badge variant="neutral">{n.module}</Badge>
            <Badge variant={n.read ? 'neutral' : 'success'}>{n.read ? 'READ' : 'UNREAD'}</Badge>
            <span style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{n.createdAt}</span>
          </div>
          <div style={{ fontWeight: 700, marginTop: 6, color: 'var(--text)' }}>{n.title}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>{n.message}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-soft)', marginTop: 5 }}>
            Ref: <code>{n.ref}</code> · Channel: {n.channel}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-sm" onClick={() => setSelectedAlert(n)}>
            <Eye size={13} /> Inspect
          </button>
          {canDeepLink(n) && (
            <button type="button" className="btn btn-sm" onClick={() => openLinkedModule(n)}>
              <ExternalLink size={13} /> Open {n.module}
            </button>
          )}
          {!n.read && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => markRead(n.id)}>
              Mark Read
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title="Notification Centre"
        subtitle="FR-022–FR-026 · SELF-scoped alert stream, severity triage & configurable rules"
        actions={
          <>
            <DemoDataBanner />
            <button type="button" className="btn btn-primary btn-sm" onClick={markAllRead} disabled={unread === 0}>
              <CheckCheck size={14} /> Mark All Read ({unread})
            </button>
          </>
        }
      />

      {(roleKey === 'ECOURSE_USER' || effectiveScope.type === 'COURSE_ONLY') && (
        <Notice variant="warning">
          <strong>e-Course User Isolation</strong> <PendingTag label="PENDING APPROVAL — UQ-02" /> — Notifications are strictly restricted to your assigned course shell. Operational PACS, banking, and complaint alerts are hidden.
        </Notice>
      )}

      <div className="kpi-grid cols-5">
        <KpiCard
          label="Scoped Alerts"
          value={scopedNotifications.length}
          meta="SELF-scoped PRM-06"
          icon={<Bell size={18} />}
          accent={chart.teal}
          active={tab === 'all' && sevFilter === 'ALL' && moduleFilter === 'ALL'}
          onClick={() => { setTab('all'); clearFilters(); }}
        />
        <KpiCard
          label="Unread"
          value={unread}
          meta="Synced with header badge"
          icon={<Bell size={18} />}
          accent={chart.emerald}
          active={tab === 'unread'}
          onClick={() => { setTab('unread'); setPage(1); }}
        />
        <KpiCard
          label="Read"
          value={read}
          meta="Acknowledged"
          icon={<MailOpen size={18} />}
          accent={chart.info}
        />
        <KpiCard
          label="Critical Alerts"
          value={critical}
          meta="Escalations / failures"
          icon={<AlertOctagon size={18} />}
          accent={chart.danger}
          active={sevFilter === 'danger'}
          onClick={() => { setTab('all'); handleFilterChange(setSevFilter, sevFilter === 'danger' ? 'ALL' : 'danger'); }}
        />
        <KpiCard
          label="Warnings"
          value={warnings}
          meta="Corrections / API"
          icon={<AlertTriangle size={18} />}
          accent={chart.warning}
          active={sevFilter === 'warning'}
          onClick={() => { setTab('all'); handleFilterChange(setSevFilter, sevFilter === 'warning' ? 'ALL' : 'warning'); }}
        />
      </div>

      {scopedNotifications.length > 0 && (
        <div className="grid-2">
          <ChartCard title="Alerts by Module" subtitle="Click a bar to filter by module" height={225}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byModule}>
                <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                <XAxis dataKey="module" tick={{ fill: chart.axisText, fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={chart.tooltipStyle} />
                <Bar
                  dataKey="count"
                  name="Alerts"
                  fill={chart.primary}
                  radius={[5, 5, 0, 0]}
                  style={{ cursor: 'pointer' }}
                  onClick={(entry) => {
                    const mod = entry?.module;
                    if (mod) {
                      if (tab === 'rules') setTab('all');
                      handleFilterChange(setModuleFilter, moduleFilter === mod ? 'ALL' : mod);
                    }
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Severity Distribution" subtitle="Click a slice to filter by severity" height={225}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={bySev}
                  dataKey="value"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={44}
                  outerRadius={76}
                  paddingAngle={3}
                  style={{ cursor: 'pointer' }}
                  onClick={(d) => {
                    if (d?.name) {
                      if (tab === 'rules') setTab('all');
                      handleFilterChange(setSevFilter, sevFilter === d.name ? 'ALL' : d.name);
                    }
                  }}
                >
                  {bySev.map((e) => (
                    <Cell key={e.name} fill={sevColorMap[e.name] || chart.primary} />
                  ))}
                </Pie>
                <Tooltip contentStyle={chart.tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      )}

      <div className="card">
        <div className="tabs">
          <button type="button" className={`tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => { setTab('all'); setPage(1); }}>
            All ({scopedNotifications.length})
          </button>
          <button type="button" className={`tab-btn ${tab === 'unread' ? 'active' : ''}`} onClick={() => { setTab('unread'); setPage(1); }}>
            Unread ({unread})
          </button>
          <button type="button" className={`tab-btn ${tab === 'severity' ? 'active' : ''}`} onClick={() => { setTab('severity'); setPage(1); }}>
            By Severity
          </button>
          <button type="button" className={`tab-btn ${tab === 'module' ? 'active' : ''}`} onClick={() => { setTab('module'); setPage(1); }}>
            <Layers size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            By Module
          </button>
          {hasPerm('notifications:configure') && (
            <button type="button" className={`tab-btn ${tab === 'rules' ? 'active' : ''}`} onClick={() => setTab('rules')}>
              Rules (Admin)
            </button>
          )}
        </div>

        {tab === 'rules' ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <Notice variant="info">
                Email &amp; SMS delivery templates remain <PendingTag label="UQ-09" />. Only In-App simulation is active in prototype mode.
              </Notice>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setRuleModalOpen(true)}>
                <SlidersHorizontal size={13} /> Add Rule (Demo)
              </button>
            </div>
            <div className="desktop-table-wrap table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label="Rule Code" sortKey="code" activeKey={ruleSortKey} sortDir={ruleSortDir} onSort={handleRuleSort} />
                    <SortableTh label="Trigger Event" sortKey="event" activeKey={ruleSortKey} sortDir={ruleSortDir} onSort={handleRuleSort} />
                    <th>Channels</th>
                    <SortableTh label="Recipient Roles" sortKey="recipients" activeKey={ruleSortKey} sortDir={ruleSortDir} onSort={handleRuleSort} />
                    <SortableTh label="Status" sortKey="enabled" activeKey={ruleSortKey} sortDir={ruleSortDir} onSort={handleRuleSort} />
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRules.map((r) => (
                    <tr key={r.code}>
                      <td><code>{r.code}</code></td>
                      <td><strong>{r.event}</strong></td>
                      <td>{r.channels} {r.channels !== 'IN_APP' && <PendingTag label="UQ-09" />}</td>
                      <td>{r.recipients}</td>
                      <td><Badge variant={r.enabled ? 'success' : 'neutral'}>{r.enabled ? 'ON' : 'OFF'}</Badge></td>
                      <td>
                        <button type="button" className="btn btn-sm" onClick={() => toggleRule(r.code)}>
                          {r.enabled ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-cards">
              {sortedRules.map((r) => (
                <div className="mobile-data-card" key={r.code}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <code>{r.code}</code>
                    <Badge variant={r.enabled ? 'success' : 'neutral'}>{r.enabled ? 'ON' : 'OFF'}</Badge>
                  </div>
                  <strong>{r.event}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.channels} · {r.recipients}</div>
                  <button type="button" className="btn btn-sm" onClick={() => toggleRule(r.code)}>
                    {r.enabled ? 'Disable Rule' : 'Enable Rule'}
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <input
                className="input"
                placeholder="Search title, message, reference..."
                value={search}
                onChange={(e) => handleFilterChange(setSearch, e.target.value)}
                style={{ flex: 1, minWidth: 200, maxWidth: 300 }}
                aria-label="Search notifications"
              />
              <select
                className="select"
                value={moduleFilter}
                onChange={(e) => handleFilterChange(setModuleFilter, e.target.value)}
                aria-label="Filter by module"
              >
                <option value="ALL">All Modules</option>
                {availableModules.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <select
                className="select"
                value={sevFilter}
                onChange={(e) => handleFilterChange(setSevFilter, e.target.value)}
                aria-label="Filter by severity"
              >
                <option value="ALL">All Severities</option>
                <option value="danger">Critical</option>
                <option value="warning">Warning</option>
                <option value="info">Info</option>
                <option value="success">Success</option>
              </select>
              {(sevFilter !== 'ALL' || moduleFilter !== 'ALL' || search.trim() !== '') && (
                <button type="button" className="btn btn-sm" onClick={clearFilters}>
                  <X size={13} /> Clear Filters
                </button>
              )}
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                title={scopedNotifications.length === 0 ? 'No Scoped Alerts Active' : 'No Matching Notifications'}
                description={
                  scopedNotifications.length === 0
                    ? 'There are no active alerts assigned to your current organizational or course scope.'
                    : 'Try clearing the severity or module filters to view all alerts.'
                }
                action={
                  scopedNotifications.length > 0 ? (
                    <button type="button" className="btn btn-sm" onClick={clearFilters}>Reset Filters</button>
                  ) : undefined
                }
              />
            ) : tab === 'severity' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {groupedBySeverity.map((group) => (
                  <div key={group.severity} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Badge variant={statusVariant(group.meta.label)}>{group.meta.label}</Badge>
                        <strong style={{ fontSize: 13.5 }}>{group.meta.title}</strong>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                        {group.items.length} alert{group.items.length === 1 ? '' : 's'} · {group.meta.description}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {group.items.map(renderAlertCard)}
                    </div>
                  </div>
                ))}
              </div>
            ) : tab === 'module' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {groupedByModule.map((group) => (
                  <div key={group.module} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ fontSize: 13.5 }}>{group.module}</strong>
                      <Badge variant="neutral">{group.items.length} alert{group.items.length === 1 ? '' : 's'}</Badge>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {group.items.map(renderAlertCard)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {paged.map(renderAlertCard)}
                </div>
                <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
              </>
            )}
          </>
        )}
      </div>

      {/* Alert Preview Slide-Over DetailDrawer */}
      <DetailDrawer
        open={Boolean(selectedAlert)}
        onClose={() => setSelectedAlert(null)}
        title={selectedAlert ? selectedAlert.title : ''}
        subtitle={selectedAlert ? `${selectedAlert.module} · Ref: ${selectedAlert.ref}` : undefined}
        badge={
          selectedAlert ? (
            <Badge variant={statusVariant(severityLabel(selectedAlert.severity))}>
              {severityLabel(selectedAlert.severity)}
            </Badge>
          ) : undefined
        }
        footer={
          selectedAlert ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {!selectedAlert.read && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => markRead(selectedAlert.id)}>
                    <CheckCheck size={14} /> Mark Read
                  </button>
                )}
                {canDeepLink(selectedAlert) && (
                  <button type="button" className="btn btn-sm" onClick={() => openLinkedModule(selectedAlert)}>
                    <ExternalLink size={14} /> Open {selectedAlert.module}
                  </button>
                )}
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedAlert(null)}>
                Close
              </button>
            </>
          ) : undefined
        }
      >
        {selectedAlert && (
          <>
            <Notice variant={selectedAlert.severity === 'danger' ? 'danger' : selectedAlert.severity === 'warning' ? 'warning' : 'info'}>
              {selectedAlert.message}
            </Notice>
            <div className="error-diff-grid">
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Record Reference
                </div>
                <div style={{ fontWeight: 700, marginTop: 4 }}><code>{selectedAlert.ref}</code></div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Delivery Channel &amp; Status
                </div>
                <div style={{ fontWeight: 700, marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Badge variant="neutral">{selectedAlert.channel}</Badge>
                  <Badge variant={selectedAlert.read ? 'neutral' : 'success'}>
                    {selectedAlert.read ? 'READ' : 'UNREAD'}
                  </Badge>
                </div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Timestamp
                </div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>{selectedAlert.createdAt}</div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Scope Rule
                </div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>SELF-Scoped (PRM-06)</div>
              </div>
            </div>
            {!canDeepLink(selectedAlert) && (
              <Notice variant="warning">
                <ShieldAlert size={14} /> Deep-link navigation to <strong>{selectedAlert.module}</strong> is unavailable for role <code>{roleKey}</code>.
              </Notice>
            )}
          </>
        )}
      </DetailDrawer>

      <Modal
        open={ruleModalOpen}
        onClose={() => {
          setRuleModalOpen(false);
          setRuleErrors({});
        }}
        title="Create Notification Rule (Admin Demo)"
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setRuleModalOpen(false);
                setRuleErrors({});
              }}
            >
              Cancel
            </button>
            <button type="submit" form="add-notif-rule-form" className="btn btn-primary">
              Save Rule (Demo)
            </button>
          </>
        }
      >
        <form id="add-notif-rule-form" className="form-grid" onSubmit={submitNewRule} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="rule-code">Rule Code *</label>
            <input
              id="rule-code"
              className={`input ${ruleErrors.code ? 'input-invalid' : ''}`}
              value={newRuleCode}
              onChange={(e) => {
                setNewRuleCode(e.target.value);
                if (ruleErrors.code) setRuleErrors((p) => ({ ...p, code: '' }));
              }}
              placeholder="e.g. FILE_OVERDUE"
            />
            <FieldError error={ruleErrors.code} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="rule-recipients">Recipient Roles *</label>
            <input
              id="rule-recipients"
              className={`input ${ruleErrors.recipients ? 'input-invalid' : ''}`}
              value={newRuleRecipients}
              onChange={(e) => {
                setNewRuleRecipients(e.target.value);
                if (ruleErrors.recipients) setRuleErrors((p) => ({ ...p, recipients: '' }));
              }}
              placeholder="e.g. District User, Central Admin"
            />
            <FieldError error={ruleErrors.recipients} />
          </div>
          <div className="form-field full">
            <label className="form-label" htmlFor="rule-event">Trigger Event Description *</label>
            <input
              id="rule-event"
              className={`input ${ruleErrors.event ? 'input-invalid' : ''}`}
              value={newRuleEvent}
              onChange={(e) => {
                setNewRuleEvent(e.target.value);
                if (ruleErrors.event) setRuleErrors((p) => ({ ...p, event: '' }));
              }}
              placeholder="e.g. File movement pending acknowledgement past SLA"
            />
            <FieldError error={ruleErrors.event} />
          </div>
        </form>
      </Modal>
    </>
  );
};
