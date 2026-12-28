import React, { useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { useApp } from '../../AppContext';
import { Badge, PageHeader, PendingTag, statusVariant } from '../../components/UI';

export const NotificationsPage: React.FC = () => {
  const { notifications, setNotifications, hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'all' | 'unread' | 'rules'>('all');

  const items = tab === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    notify('Simulated: All notifications marked read.');
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="FR-022–FR-026 · In-app alerts & configurable rules · DEMO DATA"
        actions={<button className="btn btn-sm" onClick={markAllRead}><CheckCheck size={14} /> Mark All Read</button>}
      />
      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>All ({notifications.length})</button>
          <button className={`tab-btn ${tab === 'unread' ? 'active' : ''}`} onClick={() => setTab('unread')}>Unread ({notifications.filter((n) => !n.read).length})</button>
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.map((n) => (
              <div key={n.id} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 6, background: n.read ? '#FFFFFF' : '#F2F7F5', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{n.title} <Badge variant={statusVariant(n.severity === 'danger' ? 'FAILED' : n.severity === 'warning' ? 'PENDING' : 'MEDIUM')}>{n.module}</Badge></div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>{n.message}</div>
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
        )}
      </div>
    </>
  );
};
