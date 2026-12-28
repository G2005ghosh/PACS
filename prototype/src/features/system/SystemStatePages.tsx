import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldOff, SearchX, ServerCrash, Clock, AlertOctagon } from 'lucide-react';
import { Badge } from '../../components/UI';

const StateShell: React.FC<{
  code: string;
  icon: React.ReactNode;
  title: string;
  message: string;
  extra?: React.ReactNode;
}> = ({ code, icon, title, message, extra }) => {
  const navigate = useNavigate();
  return (
    <div className="card error-page-card">
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12, color: 'var(--primary)' }}>{icon}</div>
      <Badge variant="warning">DEMO SYSTEM STATE · {code}</Badge>
      <h1 style={{ margin: '12px 0 6px', fontSize: 22 }}>{title}</h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 18px' }}>{message}</p>
      {extra}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>Back to Dashboard</button>
        <button className="btn" onClick={() => navigate('/login')}>Login Preview</button>
      </div>
    </div>
  );
};

export const ForbiddenPage: React.FC = () => (
  <StateShell
    code="403 FORBIDDEN (UI-ERR-01)"
    icon={<ShieldOff size={44} />}
    title="Access Denied — Out of Jurisdiction"
    message="You do not have permission or organizational scope to view this resource. Cross-district, cross-society and cross-PACS requests are blocked server-side."
  />
);

export const NotFoundPage: React.FC = () => (
  <StateShell
    code="404 NOT FOUND (UI-ERR-02)"
    icon={<SearchX size={44} />}
    title="Page Not Found"
    message="The requested screen or record could not be located."
  />
);

export const ServerErrorPage: React.FC = () => (
  <StateShell
    code="500 INTERNAL SERVER ERROR (UI-ERR-03)"
    icon={<ServerCrash size={44} />}
    title="Something Went Wrong"
    message="An unexpected error occurred. Internal stack traces are never exposed to browsers."
    extra={<div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Correlation ID: <code>req-demo-500-9a1f</code></div>}
  />
);

export const SessionExpiredPage: React.FC = () => (
  <StateShell
    code="SESSION EXPIRED (UI-ERR-04)"
    icon={<Clock size={44} />}
    title="Your Session Has Expired"
    message="You were signed out due to configurable inactivity timeout or token revocation (FR-085)."
  />
);

export const ConflictScanPage: React.FC = () => (
  <StateShell
    code="409 CONFLICT / 423 SCAN PENDING (UI-ERR-05)"
    icon={<AlertOctagon size={44} />}
    title="Conflict or Pending Security Scan"
    message="Demonstration of optimistic concurrency conflict (409 CONFLICT_STALE_VERSION — refresh before retrying) and attachment antivirus gate (423 — downloads blocked until scanStatus === CLEAN)."
  />
);
