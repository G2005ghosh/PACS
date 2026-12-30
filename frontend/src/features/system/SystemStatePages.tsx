import React, { useEffect, useRef, useState } from 'react';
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
  Download,
  Bug,
} from 'lucide-react';
import { Badge, DemoDataBanner, Notice } from '../../components/UI';
import { useApp } from '../../AppContext';
import type { NavKey } from '../../types';
import { canAccessNav } from '../../utils/rbac';
import { validateSafeReturnUrl } from '../../utils/errorHandler';
import { formatAuditTimestampDisplay } from '../../utils/dateTime';

const MODULE_LINKS: { navKey: NavKey; label: string; to: string }[] = [
  { navKey: 'dashboard', label: 'Dashboard', to: '/dashboard' },
  { navKey: 'complaints', label: 'Complaints', to: '/complaints' },
  { navKey: 'uploads', label: 'Data Upload', to: '/uploads' },
  { navKey: 'pacs-bank-status', label: 'PACS & Bank Status', to: '/pacs-bank-status' },
  { navKey: 'assets', label: 'Asset Inventory', to: '/assets' },
  { navKey: 'files', label: 'File Movement', to: '/files' },
  { navKey: 'notifications', label: 'Notifications', to: '/notifications' },
];

const CrashBomb: React.FC = () => {
  throw new Error('Simulated prototype render crash (caught by ErrorBoundary)');
};

export const ForbiddenPage: React.FC = () => {
  const navigate = useNavigate();
  const { session, role, effectiveScope, clearActiveError } = useApp();

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap danger">
        <ShieldOff size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="danger">HTTP 403 · FORBIDDEN (UI-ERR-01)</Badge>
        <DemoDataBanner label="UX GUARD ONLY" />
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        Access Denied — Out of Jurisdiction
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        Your current role (<strong>{role.shortLabel}</strong>) does not have permission or organizational scope to view this resource. Your active session remains intact.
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
        <Badge variant="warning">HTTP 404 · NOT FOUND (UI-ERR-02)</Badge>
        <DemoDataBanner label="PROTOTYPE" />
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        {missingRecord ? 'Demonstration Record Not Found' : 'Page Not Found'}
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        {missingRecord ? (
          <>
            No demonstration record matching <code>{missingRecord}</code> exists in{' '}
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
  const { session, activeError, clearActiveError, devToolsEnabled, notify } = useApp();
  const [shouldCrash, setShouldCrash] = useState(false);

  if (shouldCrash) {
    return <CrashBomb />;
  }

  const correlationId = activeError?.requestId || 'req-demo-500-9a1f';

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap danger">
        <ServerCrash size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="danger">HTTP 500 · INTERNAL SERVER ERROR (UI-ERR-03)</Badge>
        <DemoDataBanner label="SIMULATED STATE" />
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
        {devToolsEnabled && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setShouldCrash(true)}
          >
            <Bug size={14} /> Trigger Render Crash (Dev Test)
          </button>
        )}
      </div>
    </div>
  );
};

export const NetworkErrorPage: React.FC = () => {
  const navigate = useNavigate();
  const { session, clearActiveError, notify } = useApp();
  const [checking, setChecking] = useState(false);

  const retryConnection = () => {
    setChecking(true);
    window.setTimeout(() => {
      setChecking(false);
      clearActiveError();
      notify('Prototype connectivity restored.');
      navigate(session ? '/dashboard' : '/login');
    }, 350);
  };

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap warning">
        <WifiOff size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="warning">STATUS 0 · NETWORK CONNECTIVITY ISSUE</Badge>
        <DemoDataBanner label="SIMULATED STATE" />
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        Network Connection Unavailable
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        Unable to establish a network connection to the service endpoint. This is a connectivity issue rather than an internal server failure (HTTP 500).
      </p>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" disabled={checking} onClick={retryConnection}>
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
  const { session, sessionTimeoutMinutes, expireSessionDemo, clearActiveError, auditLogs } = useApp();
  const expiredLoggedRef = useRef<string | null>(null);

  const safeReturnUrl = validateSafeReturnUrl(params.get('returnUrl'));

  useEffect(() => {
    if (!session) return;
    const dedupKey = `${session.loginId}:${session.sessionRef ?? ''}`;
    if (expiredLoggedRef.current === dedupKey) return;
    expiredLoggedRef.current = dedupKey;
    expireSessionDemo(true);
  }, [expireSessionDemo, session]);

  const latestExpiredEvent = auditLogs.find(
    (ev) => ev.eventType === 'SESSION_EXPIRED' || ev.action === 'DEMO_SESSION_EXPIRED',
  );
  const latestExpiredDisplay = latestExpiredEvent
    ? formatAuditTimestampDisplay(latestExpiredEvent)
    : null;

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
        <Badge variant="warning">HTTP 401 · SESSION EXPIRED (UI-ERR-04)</Badge>
        <DemoDataBanner label={`TIMEOUT ${sessionTimeoutMinutes}m`} />
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        Your Session Has Expired
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 480 }}>
        Your demonstration session was cleared due to inactivity timeout ({sessionTimeoutMinutes} minutes) or token revocation (FR-085). Protected routes remain locked until you re-authenticate.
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
      {latestExpiredDisplay && (
        <div
          style={{
            fontSize: 12,
            color: 'var(--text-muted)',
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '6px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <span>
            <strong>Latest Recorded Session Expiration (IST):</strong>{' '}
            {latestExpiredDisplay.displayDateTime}
          </span>
          {!latestExpiredDisplay.isCanonical && latestExpiredDisplay.statusLabel && (
            <Badge variant="warning">{latestExpiredDisplay.statusLabel}</Badge>
          )}
        </div>
      )}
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

  const recordRef = activeError?.details?.recordRef || 'CMP-2026-000142';
  const prevVersion = activeError?.details?.previousVersion ?? 3;
  const currVersion = activeError?.details?.currentVersion ?? 4;

  const handleReload = () => {
    setReloaded(true);
    clearActiveError();
    notify(`Reloaded latest version v${currVersion} for ${recordRef}. No stale data overwritten.`);
  };

  return (
    <div className="card error-page-card" role="alert">
      <div className="error-icon-wrap warning">
        <GitMerge size={32} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant="warning">HTTP 409 · OPTIMISTIC CONCURRENCY CONFLICT (UI-ERR-05)</Badge>
        <DemoDataBanner label="SIMULATED STATE" />
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        Record Version Conflict Detected
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 6px', maxWidth: 500 }}>
        Record <code>{recordRef}</code> was updated by another officer while you were editing. To prevent silent data loss, your save was blocked (<code>CONFLICT_STALE_VERSION</code>).
      </p>

      <div className="error-diff-grid">
        <div className="error-diff-box">
          <div style={{ fontWeight: 700, marginBottom: 4, color: 'var(--text)' }}>
            Your Draft (Stale <code>v{prevVersion}</code>)
          </div>
          <div style={{ color: 'var(--text-muted)' }}>Status: <strong>UNDER_PROCESS</strong></div>
          <div style={{ color: 'var(--text-muted)' }}>Remarks: &ldquo;Awaiting local confirmation note.&rdquo;</div>
        </div>
        <div className="error-diff-box" style={{ borderColor: 'var(--primary)' }}>
          <div style={{ fontWeight: 700, marginBottom: 4, color: 'var(--primary)' }}>
            Latest Server Record (<code>v{currVersion}</code>)
          </div>
          <div style={{ color: 'var(--text-muted)' }}>Status: <strong>SOLUTION_SUBMITTED</strong></div>
          <div style={{ color: 'var(--text-muted)' }}>Updated by: Kavita Sharma (Demo)</div>
        </div>
      </div>

      {reloaded && (
        <Notice variant="success">
          Latest version <strong>v{currVersion}</strong> loaded into editor state. Review the updated record before submitting again.
        </Notice>
      )}

      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" onClick={handleReload}>
          <RefreshCw size={14} /> Reload Latest Record (v{currVersion})
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            clearActiveError();
            if (window.history.length > 1) {
              navigate(-1);
            } else {
              navigate('/complaints');
            }
          }}
        >
          Cancel Editing
        </button>
      </div>
    </div>
  );
};

export const LockedScanPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeError, clearActiveError, notify } = useApp();
  const initialStatus = activeError?.details?.scanStatus || 'PENDING';
  const [scanStatus, setScanStatus] = useState<'PENDING' | 'SCANNING' | 'CLEAN'>(
    initialStatus === 'INFECTED' ? 'PENDING' : initialStatus,
  );

  const fileRef = activeError?.details?.recordRef || 'eastport_pacs_q4_demo.xlsx';

  const checkScanStatus = () => {
    setScanStatus((prev) => {
      if (prev === 'PENDING') {
        notify(`Security scan in progress for ${fileRef}...`);
        return 'SCANNING';
      }
      notify(`Security scan complete: ${fileRef} is CLEAN and ready for download.`);
      return 'CLEAN';
    });
  };

  return (
    <div className="card error-page-card" role="status">
      <div className={`error-icon-wrap ${scanStatus === 'CLEAN' ? '' : 'warning'}`}>
        {scanStatus === 'CLEAN' ? <FileCheck2 size={32} /> : <ShieldAlert size={32} />}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge variant={scanStatus === 'CLEAN' ? 'success' : 'warning'}>
          HTTP 423 · {scanStatus === 'CLEAN' ? 'SCAN VERIFIED CLEAN' : 'LOCKED / SCAN PENDING'}
        </Badge>
        <DemoDataBanner label="SIMULATED SCAN" />
      </div>
      <h1 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--text)' }}>
        {scanStatus === 'CLEAN' ? 'Attachment Ready for Access' : 'Attachment Temporarily Locked'}
      </h1>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 8px', maxWidth: 500 }}>
        {scanStatus === 'CLEAN'
          ? `Security scanning completed with zero threats detected for ${fileRef}.`
          : `File ${fileRef} is queued for routine antivirus inspection. Pending files are not flagged as malicious, but downloads remain locked until scanStatus reaches CLEAN.`}
      </p>

      <div className="scan-status-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span><strong>Attachment:</strong> <code>{fileRef}</code></span>
          <Badge variant={scanStatus === 'CLEAN' ? 'success' : 'warning'}>scanStatus: {scanStatus}</Badge>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {scanStatus === 'PENDING' && 'Status: Queued in antivirus worker (step 1 of 2).'}
          {scanStatus === 'SCANNING' && 'Status: Heuristic & signature inspection running (step 2 of 2).'}
          {scanStatus === 'CLEAN' && 'Status: Verified CLEAN. Download gate unlocked.'}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        {scanStatus !== 'CLEAN' ? (
          <button type="button" className="btn btn-primary" onClick={checkScanStatus}>
            <RefreshCw size={14} /> Check Scan Status / Retry
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => notify(`Simulated safe download started for ${fileRef}.`)}
          >
            <Download size={14} /> Download Verified File (Demo)
          </button>
        )}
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
