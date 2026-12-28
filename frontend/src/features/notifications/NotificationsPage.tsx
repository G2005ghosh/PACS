import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { Bell, MailOpen, AlertOctagon, AlertTriangle, CheckCheck } from 'lucide-react';
import { useApp } from '../../AppContext';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, PageHeader, PendingTag,
  statusVariant, THEME_COLORS,
} from '../../components/UI';

const SEV_COLORS: Record<string, string> = {
  danger: THEME_COLORS.danger,
  warning: THEME_COLORS.warning,
  info: THEME_COLORS.emerald,
  success: THEME_COLORS.success,
};

export const NotificationsPage: React.FC = () => {
  const { notifications, setNotifications, hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'all' | 'unread' | 'rules'>('all');
  const [sevFilter, setSevFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const unread = notifications.filter((n) => !n.read).length;
  const read = notifications.filter((n) => n.read).length;
  const critical = notifications.filter((n) => n.severity === 'danger').length;
  const warnings = notifications.filter((n) => n.severity === 'warning').length;

  const byModule = useMemo(() => {
    const map: Record<string, number> = {};
    notifications.forEach((n) => { map[n.module] = (map[n.module] || 0) + 1; });
    return Object.entries(map).map(([module, count]) => ({ module, count }));
  }, [notifications]);

  const bySev = useMemo(() => ([
    { name: 'danger', label: 'Critical', value: critical },
    { name: 'warning', label: 'Warning', value: warnings },
    { name: 'info', label: 'Info', value: notifications.filter((n) => n.severity === 'info').length },
  ].filter((d) => d.value > 0)), [notifications, critical, warnings]);

  const items = notifications.filter((n) => {
    const tabOk = tab === 'all' || (tab === 'unread' && !n.read);
    const sevOk = sevFilter === 'ALL' || n.severity === sevFilter;
    const textOk = `${n.title} ${n.message} ${n.module} ${n.ref}`.toLowerCase().includes(search.toLowerCase());
    return tabOk && sevOk && textOk;
  });

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    notify('Simulated: All notifications marked read.');
  };

  return (
    <>
      <PageHeader
        title="Notification Centre"
        subtitle="FR-022–FR-026 · Real-time alert timeline & configurable rules · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={<button className="btn btn-primary btn-sm" onClick={markAllRead}><CheckCheck size={14} /> Mark All Read</button>}
      />

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Alerts" value={notifications.length} meta="All channels" icon={<Bell size={18} />} accent={THEME_COLORS.deepTeal} active={tab === 'all' && sevFilter === 'ALL'} onClick={() => { setTab('all'); setSevFilter('ALL'); }} />
        <KpiCard label="Unread" value={unread} meta="Needs review" icon={<Bell size={18} />} accent={THEME_COLORS.emerald} active={tab === 'unread'} onClick={() => setTab('unread')} />
        <KpiCard label="Read" value={read} meta="Reviewed" icon={<MailOpen size={18} />} accent={THEME_COLORS.info} />
        <KpiCard label="Critical Alerts" value={critical} meta="Escalations / failures" icon={<AlertOctagon size={18} />} accent={THEME_COLORS.danger} active={sevFilter === 'danger'} onClick={() => setSevFilter('danger')} />
        <KpiCard label="Warnings" value={warnings} meta="Corrections / API" icon={<AlertTriangle size={18} />} accent={THEME_COLORS.warning} active={sevFilter === 'warning'} onClick={() => setSevFilter('warning')} />
      </div>

      <div className="grid-2">
        <ChartCard title="Notifications by Module" subtitle="Category distribution" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byModule}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="module" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="count" name="Alerts" fill={THEME_COLORS.emerald} radius={[5, 5, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Severity Distribution" subtitle="Click slice to filter" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={bySev} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={42} outerRadius={74} paddingAngle={3} onClick={(d) => setSevFilter(d.name)} style={{ cursor: 'pointer' }} isAnimationActive>
                {bySev.map((e) => <Cell key={e.name} fill={SEV_COLORS[e.name]} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>All ({notifications.length})</button>
          <button className={`tab-btn ${tab === 'unread' ? 'active' : ''}`} onClick={() => setTab('unread')}>Unread ({unread})</button>
          {hasPerm('notifications:configure') && <button className={`tab-btn ${tab === 'rules' ? 'active' : ''}`} onClick={() => setTab('rules')}>Notification Rules (`UI-NOT-02`)</button>}
        </div>

        {tab === 'rules' ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Rule Code</th><th>Event</th><th>Channels</th><th>Recipient Roles</th><th>Enabled</th></tr></thead>
              <tbody>
                <tr><td><code>CMP_NEW</code></td><td>New Complaint Registered</td><td>IN_APP · Email <PendingTag label="UQ-09" /></td><td>SA, DU</td><td><Badge variant="success">ON</Badge></td></tr>
                <tr><td><code>CMP_OVERDUE</code></td><td>Complaint Overdue Reminder</td><td>IN_APP · SMS <PendingTag label="UQ-09" /></td><td>Assigned Officer, CEO/DRC</td><td><Badge variant="success">ON</Badge></td></tr>
                <tr><td><code>SOL_VERIFY</code></td><td>Solution Verified / Rejected</td><td>IN_APP</td><td>Submitter, Officer</td><td><Badge variant="success">ON</Badge></td></tr>
              </tbody>
            </table>
          </div>
        ) : (
          <>
            <div className="filter-bar" style={{ marginBottom: 12 }}>
              <input className="input" placeholder="Search alerts..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, maxWidth: 300 }} />
              <select className="select" value={sevFilter} onChange={(e) => setSevFilter(e.target.value)}>
                <option value="ALL">All Severities</option><option value="danger">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {items.map((n) => (
                <div key={n.id} style={{ padding: 13, border: '1px solid var(--border)', borderLeft: `4px solid ${SEV_COLORS[n.severity]}`, borderRadius: 7, background: n.read ? '#FFFFFF' : '#F2F7F5', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {n.title}
                      <Badge variant={statusVariant(n.severity === 'danger' ? 'FAILED' : n.severity === 'warning' ? 'PENDING' : 'MEDIUM')}>{n.module}</Badge>
                      {!n.read && <Badge variant="success">NEW</Badge>}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 3 }}>{n.message}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-soft)', marginTop: 4 }}>{n.ref} · {n.createdAt} · {n.channel}</div>
                  </div>
                  {!n.read && (
                    <button className="btn btn-sm" onClick={() => setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))}>
                      Mark Read
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
};
