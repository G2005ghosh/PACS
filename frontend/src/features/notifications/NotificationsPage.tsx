import React, { useState } from 'react';
import { Bell, CheckCheck, FilterX, Search, Settings } from 'lucide-react';
import { useApp } from '../../AppContext';
import { formatScopeBadge } from '../../constants/roles';
import {
  EmptyState,
  KpiCard,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
} from '../../components/UI';

export const NotificationsPage: React.FC = () => {
  const { effectiveScope, isCentralAdmin } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);

  const [tab, setTab] = useState<'STREAM' | 'RULES'>('STREAM');
  const [severity, setSeverity] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="Notification Centre"
        subtitle={`FR-022–FR-026 · SELF-scoped alert stream, severity triage & configurable rules · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
            <button type="button" className="btn btn-sm" disabled>
              <CheckCheck size={14} /> Mark All Read (API Pending)
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="info">
          <strong>Backend Notifications API Pending (Phase 5):</strong> Alert delivery and read-receipt endpoints (<code>GET /api/v1/notifications</code>) are scheduled for Phase 5.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Total Alerts" value="API Pending" meta="Within SELF / role scope" icon={<Bell size={18} />} />
        <KpiCard label="Unread" value="API Pending" meta="Awaiting acknowledgement" icon={<Bell size={18} />} />
        <KpiCard label="Critical / Escalated" value="API Pending" meta="High-priority alerts" icon={<Bell size={18} />} />
        <KpiCard label="Active Rules" value="API Pending" meta="Central Admin configurable" icon={<Settings size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'STREAM' ? 'btn-primary' : ''}`}
              onClick={() => setTab('STREAM')}
            >
              Alert Stream
            </button>
            {isCentralAdmin && (
              <button
                type="button"
                className={`btn btn-sm ${tab === 'RULES' ? 'btn-primary' : ''}`}
                onClick={() => setTab('RULES')}
              >
                Notification Rules
              </button>
            )}
          </div>
          <ModuleStatusBadge status="API PENDING" />
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder={tab === 'STREAM' ? 'Search notification title or module...' : 'Search notification rule...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {tab === 'STREAM' && (
            <select className="select" value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Filter by severity">
              <option value="ALL">All Severities</option>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="INFO">Info</option>
            </select>
          )}
          <button type="button" className="btn btn-sm" onClick={() => { setSearch(''); setSeverity('ALL'); setPage(1); }}>
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              {tab === 'STREAM' ? (
                <tr>
                  <th>Time (IST)</th>
                  <th>Severity</th>
                  <th>Module</th>
                  <th>Title / Message</th>
                  <th>Status</th>
                </tr>
              ) : (
                <tr>
                  <th>Rule Name</th>
                  <th>Trigger Event</th>
                  <th>Target Roles</th>
                  <th>Channels</th>
                  <th>Status</th>
                </tr>
              )}
            </thead>
            <tbody>
              <tr>
                <td colSpan={5}>
                  <EmptyState
                    title={tab === 'STREAM' ? 'No notifications loaded' : 'No notification rules loaded'}
                    description={
                      tab === 'STREAM'
                        ? 'Scoped alerts will appear here once GET /api/v1/notifications is implemented.'
                        : 'Configurable notification rules will appear here once GET /api/v1/notification-rules is implemented.'
                    }
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar page={page} pageSize={10} total={0} onPageChange={setPage} />
      </div>
    </div>
  );
};
