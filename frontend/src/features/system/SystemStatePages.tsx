import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ShieldOff,
  SearchX,
  ServerCrash,
  Clock,
  GitMerge,
  ShieldAlert,
  WifiOff,
  ArrowLeft,
  Home,
  RefreshCw,
  LogIn,
  FileCheck2,
} from 'lucide-react';
import { Badge, Notice } from '../../components/UI';
import { useApp } from '../../AppContext';
import type { NavKey } from '../../types';
import { canAccessNav, isScopeEmpty } from '../../utils/rbac';
import { validateSafeReturnUrl } from '../../utils/errorHandler';

const MODULE_LINKS: { navKey: NavKey; label: string; to: string }[] = [
  { navKey: 'dashboard', label: 'Dashboard', to: '/dashboard' },
  { navKey: 'complaints', label: 'Complaints', to: '/complaints' },
  { navKey: 'uploads', label: 'Data Upload', to: '/uploads' },
  { navKey: 'pacs-bank-status', label: 'PACS & Bank Status', to: '/pacs-bank-status' },
  { navKey: 'assets', label: 'Asset Inventory', to: '/assets' },
  { navKey: 'files', label: 'File Movement', to: '/files' },
  { navKey: 'notifications', label: 'Notifications', to: '/notifications' },
];

export const ForbiddenPage: React.FC = () => {
  const navigate = useNavigate();
  const { session, role, effectiveScope, clearActiveError, logoutWithBackend } = useApp();
  const scopeMissing = Boolean(session) && isScopeEmpty(effectiveScope);

  return (
    <div className="card error-page-card" role="alert">
      <div className={`error-icon-wrap ${scopeMissing ? 'warning' : 'danger'}`}>
        <ShieldOff size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant={scopeMissing ? 'warning' : 'danger'}>
          {scopeMissing ? 'SCOPE NOT ASSIGNED' : 'HTTP 403 · FORBIDDEN'}
        </Badge>
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        {scopeMissing
          ? 'Jurisdiction Scope Not Assigned'
          : 'Access Denied — Out of Jurisdiction'}
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 500 }}>
        {scopeMissing ? (
          <>
            Your account (<strong>{role.shortLabel}</strong>) requires an assigned organization identifier for{' '}
            <code>{effectiveScope.type}</code> scope before accessing dashboards or operational records. Please contact your Central Administrator to assign your jurisdiction.
          </>
        ) : (
          <>
            Your current role (<strong>{role.shortLabel}</strong>) does not have permission or organizational scope to view this resource. Your active session remains intact.
          </>
        )}
      </p>
      {session && (
        <div
          style={{
            fontSize: 12,
            color: 'var(--text-muted)',
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '7px 12px',
          }}
        >
          Signed in as <code>{session.loginId}</code> · Scope: <strong>{effectiveScope.type}</strong> ({role.scopeBadge})
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        {scopeMissing ? (
          <>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                clearActiveError();
                navigate('/profile/security');
              }}
            >
              Profile &amp; Session Security
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                clearActiveError();
                void logoutWithBackend(false, 'Signed out successfully.').then(() => {
                  navigate('/login?reason=logout');
                });
              }}
            >
              Sign Out
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                clearActiveError();
                navigate(session ? '/dashboard' : '/login');
              }}
            >
              <Home size={14} /> {session ? 'Back to Permitted Dashboard' : 'Back to Login'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                clearActiveError();
                if (window.history.length > 1) {
                  navigate(-1);
                } else {
                  navigate(session ? '/dashboard' : '/login');
                }
              }}
            >
              <ArrowLeft size={14} /> Return to Previous Page
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export const NotFoundPage: React.FC<{
  recordRef?: string;
  moduleLabel?: string;
  moduleListPath?: string;
}> = ({ recordRef, moduleLabel, moduleListPath }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { session, role, effectiveScope, activeError, clearActiveError } = useApp();

  const missingRecord = recordRef || params.get('record') || activeError?.details?.recordRef;
  const quickLinks = session
    ? MODULE_LINKS.filter((m) => canAccessNav(role, m.navKey, effectiveScope)).slice(0, 5)
    : [];

  return (
    <div className="card error-page-card" role="status">
      <div className="error-icon-wrap">
        <SearchX size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="warning">HTTP 404 · NOT FOUND</Badge>
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        {missingRecord ? 'Record Not Found' : 'Page Not Found'}
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        {missingRecord ? (
          <>
            No record matching <code>{missingRecord}</code> exists in{' '}
            <strong>{moduleLabel || 'this module'}</strong> or your active jurisdiction scope.
          </>
        ) : (
          <>
            The requested path <code>{location.pathname}</code> could not be located in the BFMS PACS portal.
          </>
        )}
      </p>

      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
        {moduleListPath && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              clearActiveError();
              navigate(moduleListPath);
            }}
          >
            <ArrowLeft size={14} /> Back to {moduleLabel || 'Module List'}
          </button>
        )}
        <button
          type="button"
          className={`btn ${moduleListPath ? '' : 'btn-primary'}`}
          onClick={() => {
            clearActiveError();
            navigate(session ? '/dashboard' : '/login');
          }}
        >
          <Home size={14} /> {session ? 'Back to Dashboard' : 'Back to Login'}
        </button>
      </div>

      {quickLinks.length > 0 && (
        <div style={{ marginTop: 16, width: '100%', borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-soft)', marginBottom: 8 }}>
            Permitted Quick Navigation
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
            {quickLinks.map((lnk) => (
              <button
                key={lnk.to}
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  clearActiveError();
                  navigate(lnk.to);
                }}
              >
                {lnk.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const ServerErrorPage: React.FC = () => {
  const navigate = useNavigate();
  const { session, activeError, clearActiveError, notify } = useApp();

  const correlationId = activeError?.requestId || 'req-err-unavailable';

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap danger">
        <ServerCrash size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="danger">HTTP 500 · INTERNAL SERVER ERROR</Badge>
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>Something Went Wrong</h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        An unexpected application error occurred while processing your request. Technical stack traces and internal diagnostics are never exposed to browsers.
      </p>
      <div
        style={{
          fontSize: 12,
          color: 'var(--text-muted)',
          background: 'var(--surface-alt)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          padding: '6px 12px',
        }}
      >
        Correlation ID: <code>{correlationId}</code>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            clearActiveError();
            notify('Retried view recovery.');
            navigate(session ? '/dashboard' : '/login');
          }}
        >
          <RefreshCw size={14} /> Retry &amp; Recover
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            clearActiveError();
            navigate(session ? '/dashboard' : '/login');
          }}
        >
          <Home size={14} /> {session ? 'Back to Dashboard' : 'Back to Login'}
        </button>
      </div>
    </div>
  );
};

export const NetworkErrorPage: React.FC = () => {
  const navigate = useNavigate();
  const { session, clearActiveError, refreshBackendHealth, notify } = useApp();
  const [checking, setChecking] = useState(false);

  const retryConnection = async () => {
    setChecking(true);
    try {
      const health = await refreshBackendHealth();
      if (health.status === 'ready') {
        clearActiveError();
        notify('Backend connection restored.');
        navigate(session ? '/dashboard' : '/login');
      } else {
        notify(`Backend status: ${health.status}`);
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap warning">
        <WifiOff size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="warning">STATUS 0 · NETWORK CONNECTIVITY ISSUE</Badge>
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        Network Connection Unavailable
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        Unable to establish a network connection to the service endpoint. This is a connectivity issue rather than an internal server failure (HTTP 500).
      </p>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={checking}
          onClick={() => void retryConnection()}
        >
          <RefreshCw size={14} /> {checking ? 'Checking Connection...' : 'Retry Connection'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            clearActiveError();
            navigate(session ? '/dashboard' : '/login');
          }}
        >
          <Home size={14} /> {session ? 'Back to Dashboard' : 'Back to Login'}
        </button>
      </div>
    </div>
  );
};

export const SessionExpiredPage: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { session, sessionTimeoutMinutes, logoutWithBackend, clearActiveError } = useApp();

  const safeReturnUrl = validateSafeReturnUrl(params.get('returnUrl'));

  useEffect(() => {
    if (!session) return;
    void logoutWithBackend(false);
  }, [logoutWithBackend, session]);

  const goToLogin = () => {
    clearActiveError();
    const q = new URLSearchParams({ reason: 'expired' });
    if (safeReturnUrl && safeReturnUrl !== '/dashboard') {
      q.set('returnUrl', safeReturnUrl);
    }
    navigate(`/login?${q.toString()}`, { replace: true });
  };

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap warning">
        <Clock size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="warning">HTTP 401 · SESSION EXPIRED</Badge>
        <Badge variant="neutral">TIMEOUT {sessionTimeoutMinutes}m</Badge>
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        Your Session Has Expired
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        Your session was cleared due to inactivity timeout ({sessionTimeoutMinutes} minutes) or token revocation. Protected routes remain locked until you re-authenticate.
      </p>
      <div
        style={{
          fontSize: 12,
          color: 'var(--text-muted)',
          background: 'var(--surface-alt)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          padding: '6px 12px',
        }}
      >
        Safe return destination preserved: <code>{safeReturnUrl}</code>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" onClick={goToLogin}>
          <LogIn size={14} /> Re-authenticate
        </button>
      </div>
    </div>
  );
};

export const ConflictPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeError, clearActiveError, notify } = useApp();
  const [reloaded, setReloaded] = useState(false);

  const recordRef = activeError?.details?.recordRef || 'Requested Record';
  const prevVersion = activeError?.details?.previousVersion ?? 'prior';
  const currVersion = activeError?.details?.currentVersion ?? 'latest';

  const handleReload = () => {
    setReloaded(true);
    clearActiveError();
    notify(`Cleared stale draft for ${recordRef}. Reload the record from the backend before saving.`);
  };

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap warning">
        <GitMerge size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="warning">HTTP 409 · OPTIMISTIC CONCURRENCY CONFLICT</Badge>
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        Record Version Conflict Detected
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 6px', maxWidth: 500 }}>
        Record <code>{recordRef}</code> was updated by another authorized user while you were editing (your version: <code>v{prevVersion}</code>, latest server version: <code>v{currVersion}</code>). To prevent silent data loss, your save was rejected (<code>CONFLICT_STALE_VERSION</code>).
      </p>

      {reloaded && (
        <Notice variant="success">
          Stale state cleared. Return to the record view to fetch the latest server version before submitting again.
        </Notice>
      )}

      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" onClick={handleReload}>
          <RefreshCw size={14} /> Acknowledge &amp; Reload
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            clearActiveError();
            if (window.history.length > 1) {
              navigate(-1);
            } else {
              navigate('/dashboard');
            }
          }}
        >
          Back
        </button>
      </div>
    </div>
  );
};

export const LockedScanPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeError, clearActiveError } = useApp();
  const scanStatus = activeError?.details?.scanStatus || 'PENDING';
  const fileRef = activeError?.details?.recordRef || 'Requested Attachment';

  return (
    <div className="card error-page-card" role="status">
      <div className={`error-icon-wrap ${scanStatus === 'CLEAN' ? '' : 'warning'}`}>
        {scanStatus === 'CLEAN' ? <FileCheck2 size={32} /> : <ShieldAlert size={32} />}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant={scanStatus === 'CLEAN' ? 'success' : 'warning'}>
          HTTP 423 · {scanStatus === 'CLEAN' ? 'SCAN VERIFIED CLEAN' : 'LOCKED / SCAN PENDING'}
        </Badge>
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        {scanStatus === 'CLEAN' ? 'Attachment Ready for Access' : 'Attachment Temporarily Locked'}
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 500 }}>
        {scanStatus === 'CLEAN'
          ? `Security scanning completed with zero threats detected for ${fileRef}.`
          : `File ${fileRef} is queued for antivirus inspection. Downloads remain locked until scanStatus reaches CLEAN.`}
      </p>

      <div className="scan-status-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span><strong>Attachment:</strong> <code>{fileRef}</code></span>
          <Badge variant={scanStatus === 'CLEAN' ? 'success' : 'warning'}>scanStatus: {scanStatus}</Badge>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn"
          onClick={() => {
            clearActiveError();
            navigate('/uploads');
          }}
        >
          <ArrowLeft size={14} /> Back to Data Uploads
        </button>
      </div>
    </div>
  );
};

export const ConflictScanPage: React.FC = () => <ConflictPage />;
