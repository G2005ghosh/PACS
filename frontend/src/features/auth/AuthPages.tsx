import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Eye,
  EyeOff,
  ShieldCheck,
  KeyRound,
  Laptop,
  Lock,
  Building2,
  ScrollText,
  LogOut,
  Clock,
  CheckCircle2,
  WifiOff,
  Moon,
  Sun,
  SlidersHorizontal,
  ShieldAlert,
  Timer,
} from 'lucide-react';
import { LAST_ACTIVITY_STORAGE_KEY, useApp } from '../../AppContext';
import { LOGIN_ROLE_OPTIONS, getDashboardRouteForRole } from '../../constants/roles';
import type { RoleKey } from '../../types';
import {
  BackendStatusBar,
  Badge,
  FieldError,
  Notice,
  PageHeader,
} from '../../components/UI';
import {
  createNetworkOfflineError,
  extractFieldErrors,
  isNetworkError,
  validateSafeReturnUrl,
} from '../../utils/errorHandler';
import { formatAuditTimestampDisplay, parseAuditTimestamp } from '../../utils/dateTime';

function isStrongPasswordInput(pw: string): boolean {
  return (
    pw.length >= 10 &&
    /[A-Z]/.test(pw) &&
    /[a-z]/.test(pw) &&
    /\d/.test(pw) &&
    /[^A-Za-z0-9]/.test(pw)
  );
}

export const LoginPage: React.FC = () => {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState<RoleKey | ''>('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<{ code?: string; message: string; isOffline?: boolean } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const {
    loginWithBackend,
    backendHealth,
    isDark,
    toggleTheme,
    setActiveError,
    clearActiveError,
  } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reason = params.get('reason');
  const safeReturnUrl = validateSafeReturnUrl(params.get('returnUrl'));

  // Always start with clean empty fields on logout / password change / reset
  useEffect(() => {
    if (reason === 'logout' || reason === 'password_changed' || reason === 'expired') {
      setLoginId('');
      setPassword('');
      setSelectedRole('');
      setShowPw(false);
    }
    return () => {
      setPassword('');
    };
  }, [reason]);

  const attemptLogin = async () => {
    const validation: Record<string, string> = {};
    if (!loginId.trim()) validation.loginId = 'Enter your unique Login ID.';
    if (!password) validation.password = 'Enter your password.';
    if (!selectedRole) validation.roleCode = 'Select your assigned role.';

    if (Object.keys(validation).length > 0) {
      setFieldErrors(extractFieldErrors(validation));
      setErr({ message: 'Please complete the highlighted sign-in fields.' });
      return;
    }

    setFieldErrors({});
    setErr(null);
    clearActiveError();
    setLoading(true);
    try {
      const res = await loginWithBackend(
        loginId,
        password,
        selectedRole as RoleKey,
      );
      if (!res.ok) {
        // Never retain stale password state after a failed login attempt
        setPassword('');
        if (res.code === 'NETWORK_FAILURE') {
          const netErr = createNetworkOfflineError('/login');
          setActiveError(netErr);
          setErr({
            code: res.code,
            message: res.message,
            isOffline: isNetworkError(netErr),
          });
          return;
        }
        setErr({ code: res.code, message: res.message });
        return;
      }
      setLoginId('');
      setPassword('');
      setSelectedRole('');
      const roleDashboard = getDashboardRouteForRole(res.session.roleKey);
      navigate(roleDashboard, { replace: true });
    } finally {
      setLoading(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void attemptLogin();
  };

  return (
    <>
      <BackendStatusBar
        health={backendHealth}
        isAuthenticated={false}
        rightSlot={
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        }
      />

      <div className="auth-page">
        <div className="login-shell">
          <section className="login-brand-panel" aria-label="Portal overview">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
                <div className="brand-mark" style={{ width: 44, height: 44, fontSize: 15 }}>BP</div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 19, letterSpacing: '0.01em' }}>BFMS PACS</div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.82)' }}>Centralized Cooperative &amp; PACS Portal</div>
                </div>
              </div>
              <h1 style={{ margin: '0 0 12px', fontSize: 26, fontWeight: 800, lineHeight: 1.2, letterSpacing: '-0.02em' }}>
                Unified Governance, Monitoring &amp; Operations
              </h1>
              <p style={{ margin: 0, fontSize: 13.5, color: 'rgba(255,255,255,0.86)', lineHeight: 1.55 }}>
                Single common sign-in for authorized cooperative society administrators, district authorities, PACS operators, and oversight officers. Your role and jurisdiction are resolved authoritatively from your backend account profile.
              </p>
            </div>

            <ul className="login-feature-list">
              <li className="login-feature-item">
                <span className="login-feature-icon"><ShieldCheck size={16} /></span>
                <span><strong>Role &amp; Jurisdiction Isolation</strong> — Access enforced server-side strictly to your assigned society, district, or PACS.</span>
              </li>
              <li className="login-feature-item">
                <span className="login-feature-icon"><Building2 size={16} /></span>
                <span><strong>7 Official Role Workspaces</strong> — Central, Society, CEO/DRC, District, PACS, e-Course &amp; Custom users.</span>
              </li>
              <li className="login-feature-item">
                <span className="login-feature-icon"><ScrollText size={16} /></span>
                <span><strong>Append-Only Security Audit Trail</strong> — Authentication, token rotation, and access denials logged to MongoDB Atlas.</span>
              </li>
            </ul>

            <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.78)', borderTop: '1px solid rgba(255,255,255,0.16)', paddingTop: 12 }}>
              Supported browsers: Google Chrome · Microsoft Edge · Mozilla Firefox · Responsive for tablet &amp; mobile
            </div>
          </section>

          <section className="login-form-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--text)' }}>Sign in to Portal</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                  Enter your Login ID, Password, and select your assigned role.
                </p>
              </div>
              <Badge variant={backendHealth.status === 'ready' ? 'success' : 'warning'}>
                {backendHealth.status === 'ready' ? 'AUTH LIVE' : backendHealth.status.toUpperCase()}
              </Badge>
            </div>

            {reason === 'expired' && (
              <Notice variant="warning">
                <Clock size={14} style={{ verticalAlign: 'middle' }} /> <strong>Session Expired:</strong> Please sign in again to continue.
                {safeReturnUrl !== '/dashboard' && (
                  <span> You will return to <code>{safeReturnUrl}</code> after signing in.</span>
                )}
              </Notice>
            )}
            {reason === 'logout' && (
              <Notice variant="success">
                <CheckCircle2 size={14} style={{ verticalAlign: 'middle' }} /> You have signed out securely and your session has been revoked.
              </Notice>
            )}
            {reason === 'password_changed' && (
              <Notice variant="success">
                <CheckCircle2 size={14} style={{ verticalAlign: 'middle' }} /> Your password was changed successfully. Please sign in with your new password.
              </Notice>
            )}

            {err && err.code === 'ACCOUNT_LOCKED' && (
              <Notice variant="danger">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <ShieldAlert size={15} />
                  <strong>Account Temporarily Locked:</strong> {err.message}
                </div>
              </Notice>
            )}

            {err && err.code !== 'ACCOUNT_LOCKED' && (
              <Notice variant={err.isOffline || err.code === 'TEMP_FAILURE' ? 'warning' : 'danger'}>
                {err.isOffline ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div>
                      <WifiOff size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                      <strong>Connectivity Issue (Status 0):</strong> {err.message}
                    </div>
                    <div>
                      <button type="button" className="btn btn-sm" onClick={() => void attemptLogin()}>
                        Retry Connection
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <strong>
                      {err.code === 'ACCOUNT_INACTIVE'
                        ? 'Account Unavailable: '
                        : err.code === 'ROLE_MISMATCH'
                          ? 'Role Mismatch: '
                          : err.code === 'TEMP_FAILURE'
                            ? 'Temporary Error: '
                            : ''}
                    </strong>
                    {err.message}
                  </div>
                )}
              </Notice>
            )}

            <form onSubmit={submit} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="login-id">Unique Login ID</label>
                <input
                  id="login-id"
                  name="loginId"
                  className={`input ${fieldErrors.loginId ? 'input-invalid' : ''}`}
                  autoComplete="off"
                  value={loginId}
                  onChange={(e) => {
                    setLoginId(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, loginId: '' }));
                  }}
                  placeholder="Enter your Login ID"
                  aria-invalid={Boolean(fieldErrors.loginId)}
                  aria-describedby={fieldErrors.loginId ? 'err-login-id' : undefined}
                  disabled={loading}
                />
                <FieldError id="err-login-id" error={fieldErrors.loginId} />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="login-pw">Password</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="login-pw"
                    name="password"
                    className={`input ${fieldErrors.password ? 'input-invalid' : ''}`}
                    style={{ flex: 1 }}
                    autoComplete="new-password"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, password: '' }));
                    }}
                    placeholder="Enter your password"
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'err-login-pw' : undefined}
                    disabled={loading}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    title={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <FieldError id="err-login-pw" error={fieldErrors.password} />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="login-role">
                  Role Confirmation <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <select
                  id="login-role"
                  className={`select ${fieldErrors.roleCode ? 'input-invalid' : ''}`}
                  value={selectedRole}
                  onChange={(e) => {
                    setSelectedRole(e.target.value as RoleKey | '');
                    setFieldErrors((prev) => ({ ...prev, roleCode: '' }));
                  }}
                  required
                  aria-invalid={Boolean(fieldErrors.roleCode)}
                  aria-describedby={fieldErrors.roleCode ? 'err-login-role' : undefined}
                  disabled={loading}
                >
                  <option value="">-- Select your assigned role --</option>
                  {LOGIN_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
                <FieldError id="err-login-role" error={fieldErrors.roleCode} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', fontSize: 12.5 }}>
                <Link to="/forgot-password" style={{ fontWeight: 600 }}>Forgot Password?</Link>
              </div>

              <button type="submit" className="btn btn-primary" disabled={loading} style={{ minHeight: 44 }}>
                {loading ? <><span className="login-spinner" aria-hidden="true" /> Signing in...</> : <><Lock size={15} /> Secure Login</>}
              </button>
            </form>

            <Notice variant="info">
              <strong>Security Notice:</strong> Access tokens are stored strictly in memory and refresh sessions use an HttpOnly cookie. Passwords are never saved to browser storage or logs.
            </Notice>
          </section>
        </div>
      </div>
    </>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const [loginId, setLoginId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const { forgotPasswordWithBackend, backendHealth, isDark, toggleTheme } = useApp();

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim()) {
      setFieldErrors({ loginId: 'Please enter your Login ID.' });
      return;
    }
    setFieldErrors({});
    setErrMsg(null);
    setSubmitting(true);
    try {
      const res = await forgotPasswordWithBackend(loginId.trim());
      if (!res.ok) {
        setErrMsg(res.message);
        return;
      }
      setResultMsg(res.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <BackendStatusBar
        health={backendHealth}
        isAuthenticated={false}
        rightSlot={
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        }
      />
      <div className="auth-page">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="brand-mark">BP</div>
              <div>
                <h2 style={{ margin: 0, fontSize: 19, color: 'var(--text)' }}>Password Recovery</h2>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Account recovery request
                </div>
              </div>
            </div>
            <Badge variant="info">API CONNECTED</Badge>
          </div>

          {errMsg && <Notice variant="danger">{errMsg}</Notice>}

          {resultMsg ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Notice variant="success">{resultMsg}</Notice>
              <Link to="/reset-password" className="btn btn-primary" style={{ textAlign: 'center', textDecoration: 'none' }}>
                Have a Reset Token? Continue
              </Link>
            </div>
          ) : (
            <form onSubmit={(e) => void requestReset(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                Enter your Login ID. For security, this portal never confirms whether a specific account exists.
              </p>
              <div className="form-field">
                <label className="form-label" htmlFor="fp-id">Login ID</label>
                <input
                  id="fp-id"
                  className={`input ${fieldErrors.loginId ? 'input-invalid' : ''}`}
                  value={loginId}
                  onChange={(e) => {
                    setLoginId(e.target.value);
                    setFieldErrors({});
                  }}
                  placeholder="Enter your Login ID"
                  autoComplete="username"
                  disabled={submitting}
                />
                <FieldError error={fieldErrors.loginId} />
              </div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Send Recovery Request'}
              </button>
            </form>
          )}
          <Link to="/login" style={{ fontSize: 13, fontWeight: 600 }}>← Back to Login</Link>
        </div>
      </div>
    </>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const [params] = useSearchParams();
  const initialToken = params.get('token') ?? '';

  const [resetToken, setResetToken] = useState(initialToken);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const { resetPasswordWithBackend, backendHealth, isDark, toggleTheme } = useApp();

  const longOk = pw.length >= 10;
  const mixOk = /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
  const matchOk = pw.length > 0 && pw === pw2;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (resetToken.trim().length < 16) {
      errs.resetToken = 'Enter a valid password reset token (at least 16 characters).';
    }
    if (!longOk || !mixOk) {
      errs.pw = 'Password must be at least 10 characters with uppercase, lowercase, digit, and symbol.';
    }
    if (!matchOk) {
      errs.pw2 = 'Confirmation password must match the new password.';
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setSubmitting(true);
    try {
      const res = await resetPasswordWithBackend(resetToken.trim(), pw);
      if (!res.ok) {
        setErrMsg(res.message);
        return;
      }
      setErrMsg('');
      setFieldErrors({});
      setResetToken('');
      setPw('');
      setPw2('');
      setDone(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <BackendStatusBar
        health={backendHealth}
        isAuthenticated={false}
        rightSlot={
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        }
      />
      <div className="auth-page">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="brand-mark">BP</div>
              <div>
                <h2 style={{ margin: 0, fontSize: 19, color: 'var(--text)' }}>Set New Password</h2>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Single-use 30-minute reset token</div>
              </div>
            </div>
            <Badge variant="info">API CONNECTED</Badge>
          </div>

          {errMsg && <Notice variant="danger">{errMsg}</Notice>}

          {done ? (
            <Notice variant="success">
              <div>
                Password updated successfully. All active sessions have been revoked. Please sign in with your new password.
              </div>
            </Notice>
          ) : (
            <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="rp-token">Reset Token</label>
                <input
                  id="rp-token"
                  className={`input ${fieldErrors.resetToken ? 'input-invalid' : ''}`}
                  value={resetToken}
                  onChange={(e) => {
                    setResetToken(e.target.value);
                    setFieldErrors((p) => ({ ...p, resetToken: '' }));
                  }}
                  placeholder="Paste single-use reset token"
                  autoComplete="off"
                  disabled={submitting}
                />
                <FieldError error={fieldErrors.resetToken} />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="rp-pw">New Password</label>
                <input
                  id="rp-pw"
                  className={`input ${fieldErrors.pw ? 'input-invalid' : ''}`}
                  type="password"
                  autoComplete="new-password"
                  value={pw}
                  onChange={(e) => {
                    setPw(e.target.value);
                    setFieldErrors((p) => ({ ...p, pw: '' }));
                  }}
                  disabled={submitting}
                />
                <FieldError error={fieldErrors.pw} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="rp-pw2">Confirm Password</label>
                <input
                  id="rp-pw2"
                  className={`input ${fieldErrors.pw2 ? 'input-invalid' : ''}`}
                  type="password"
                  autoComplete="new-password"
                  value={pw2}
                  onChange={(e) => {
                    setPw2(e.target.value);
                    setFieldErrors((p) => ({ ...p, pw2: '' }));
                  }}
                  disabled={submitting}
                />
                <FieldError error={fieldErrors.pw2} />
              </div>
              <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ color: longOk ? 'var(--success)' : 'var(--text-muted)' }}>• Minimum 10 characters (policy configurable)</span>
                <span style={{ color: mixOk ? 'var(--success)' : 'var(--text-muted)' }}>• Uppercase, lowercase, digit &amp; symbol</span>
                <span style={{ color: matchOk ? 'var(--success)' : 'var(--text-muted)' }}>• Passwords match</span>
                <span style={{ color: 'var(--text-soft)' }}>• Cannot reuse last 5 passwords (server-side enforced)</span>
              </div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Updating...' : 'Reset Password'}
              </button>
            </form>
          )}
          <Link to="/login" style={{ fontSize: 13, fontWeight: 600 }}>← Back to Login</Link>
        </div>
      </div>
    </>
  );
};

export const ProfileSecurityPage: React.FC = () => {
  const {
    session,
    role,
    effectiveScope,
    sessionTimeoutMinutes,
    reportingPeriod,
    logoutWithBackend,
    changePasswordWithBackend,
    listSessionsWithBackend,
    revokeSessionWithBackend,
    notify,
    devToolsEnabled,
    canToggleDevTools,
    setDevToolsEnabled,
  } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const changePwCardRef = useRef<HTMLDivElement>(null);
  const currentPwInputRef = useRef<HTMLInputElement>(null);
  const [highlightChangePw, setHighlightChangePw] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwResult, setPwResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [sessions, setSessions] = useState<
    Array<{ id: string; device: string; ip: string; lastActive: string; isCurrent?: boolean }>
  >([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setSessionsLoading(true);
    void listSessionsWithBackend()
      .then((rows) => {
        if (!active) return;
        setSessions(
          rows.map((s) => ({
            id: s.id,
            device: s.isCurrent ? `${s.userAgent} (Current)` : s.userAgent,
            ip: s.ipAddress,
            lastActive: formatAuditTimestampDisplay(s.lastActivityAt).displayDateTime,
            isCurrent: s.isCurrent,
          })),
        );
      })
      .catch(() => {
        if (!active) return;
        setSessions([]);
      })
      .finally(() => {
        if (active) setSessionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [listSessionsWithBackend]);

  useEffect(() => {
    if (location.hash === '#change-password') {
      setHighlightChangePw(true);
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      changePwCardRef.current?.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'center',
      });
      const focusTimer = window.setTimeout(() => {
        currentPwInputRef.current?.focus({ preventScroll: true });
      }, prefersReduced ? 0 : 180);
      const clearTimer = window.setTimeout(() => setHighlightChangePw(false), 2400);
      return () => {
        window.clearTimeout(focusTimer);
        window.clearTimeout(clearTimer);
      };
    }
    setHighlightChangePw(false);
  }, [location.hash]);

  const longOk = newPw.length >= 10 && newPw.length <= 128;
  const mixOk = isStrongPasswordInput(newPw);
  const diffOk = newPw.length > 0 && newPw !== currentPw;
  const matchOk = newPw.length > 0 && newPw === confirmPw;

  const loginTimeDisplay = formatAuditTimestampDisplay(
    session?.authenticatedAt ?? session?.authenticatedAtMs,
  );

  const lastActivityInfo = (() => {
    if (typeof window === 'undefined') {
      return { status: 'unavailable' as const, activityLabel: 'Unavailable', expiryLabel: 'Unavailable' };
    }
    try {
      const raw = window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
      if (!raw) {
        return { status: 'missing' as const, activityLabel: 'Not recorded', expiryLabel: 'Not recorded' };
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || num <= 0 || Math.abs(num) > 8.64e15) {
        return { status: 'unavailable' as const, activityLabel: 'Unavailable', expiryLabel: 'Unavailable' };
      }
      const parsed = parseAuditTimestamp(num);
      if (parsed.status !== 'CANONICAL' || parsed.epochMs === null) {
        return { status: 'unavailable' as const, activityLabel: 'Unavailable', expiryLabel: 'Unavailable' };
      }
      const activityDisplay = formatAuditTimestampDisplay(parsed.epochMs);
      const expiryEpochMs = parsed.epochMs + sessionTimeoutMinutes * 60_000;
      const expiryDisplay = formatAuditTimestampDisplay(expiryEpochMs);
      return {
        status: 'ok' as const,
        activityLabel: activityDisplay.displayDateTime,
        expiryLabel: expiryDisplay.isCanonical ? expiryDisplay.displayDateTime : 'Unavailable',
      };
    } catch {
      return { status: 'unavailable' as const, activityLabel: 'Unavailable', expiryLabel: 'Unavailable' };
    }
  })();

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwResult(null);
    const errs: Record<string, string> = {};
    if (!currentPw) errs.currentPw = 'Enter your current password.';
    if (!longOk) {
      errs.newPw = 'New password must be between 10 and 128 characters.';
    } else if (currentPw && newPw === currentPw) {
      errs.newPw = 'New password must differ from your current password.';
    }
    if (confirmPw !== newPw || !confirmPw) {
      errs.confirmPw = 'Confirmation must match the new password.';
    }
    if (Object.keys(errs).length > 0) {
      setPwErrors(errs);
      return;
    }

    setPwSubmitting(true);
    try {
      const res = await changePasswordWithBackend(currentPw, newPw);
      setPwErrors({});
      setPwResult(res);
      if (res.ok) {
        setCurrentPw('');
        setNewPw('');
        setConfirmPw('');
        navigate('/login?reason=password_changed', { replace: true });
      }
    } finally {
      setPwSubmitting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Profile & Session Security"
        subtitle={`Signed in as ${session?.fullName ?? 'Authenticated User'} (${session?.loginId ?? '—'}) · ${role.label}`}
        actions={
          <>
            <Badge variant="success">LIVE AUTH</Badge>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                void logoutWithBackend(false, 'Signed out successfully.').then(() => {
                  navigate('/login?reason=logout');
                });
              }}
            >
              <LogOut size={14} /> Sign Out
            </button>
          </>
        }
      />

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><ShieldCheck size={15} style={{ verticalAlign: 'middle' }} /> Active Session Metadata</h3>
          <Badge variant="success">AUTHENTICATED</Badge>
        </div>
        <div className="kpi-grid">
          <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-alt)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Login ID &amp; Role</div>
            <div style={{ marginTop: 4, fontWeight: 700, color: 'var(--text)' }}>
              <code>{session?.loginId ?? '—'}</code>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{role.shortLabel}</div>
          </div>
          <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-alt)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Session Reference</div>
            <div style={{ marginTop: 4, fontWeight: 700, color: 'var(--text)' }}>
              <code>{session?.sessionRef ?? '—'}</code>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Backend session identifier</div>
          </div>
          <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-alt)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Inactivity Timeout</div>
            <div style={{ marginTop: 4, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Timer size={14} /> {sessionTimeoutMinutes} minutes
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Period: {reportingPeriod}</div>
          </div>
          <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-alt)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Assigned Scope</div>
            <div style={{ marginTop: 4, fontWeight: 700, color: 'var(--text)' }}>{effectiveScope.type}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {effectiveScope.pacs ?? effectiveScope.society ?? effectiveScope.district ?? role.scopeBadge}
            </div>
          </div>
          <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-alt)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Login Time (IST)</div>
            <div style={{ marginTop: 4, fontWeight: 700, color: 'var(--text)' }}>
              {loginTimeDisplay.isCanonical ? loginTimeDisplay.displayDateTime : (loginTimeDisplay.statusLabel ?? 'Not recorded')}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {loginTimeDisplay.isCanonical ? 'Asia/Kolkata (UTC+05:30)' : 'Session timestamp status'}
            </div>
          </div>
          <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-alt)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Last Activity / Timeout Reference (IST)</div>
            <div style={{ marginTop: 4, fontWeight: 700, color: 'var(--text)' }}>
              {lastActivityInfo.activityLabel}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {lastActivityInfo.status === 'ok'
                ? `Inactivity expiry: ${lastActivityInfo.expiryLabel} (${sessionTimeoutMinutes}m)`
                : `Timeout window: ${sessionTimeoutMinutes} minutes`}
            </div>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div
          id="change-password"
          ref={changePwCardRef}
          className={`card ${highlightChangePw ? 'section-target-highlight' : ''}`}
        >
          <div className="card-header">
            <h3 className="card-title"><KeyRound size={15} style={{ verticalAlign: 'middle' }} /> Change Password</h3>
            <Badge variant="success">LIVE API</Badge>
          </div>

          {pwResult && (
            <div style={{ marginBottom: 12 }}>
              <Notice variant={pwResult.ok ? 'success' : 'danger'}>{pwResult.message}</Notice>
            </div>
          )}

          <form onSubmit={(e) => void handlePasswordChange(e)} style={{ display: 'flex', flexDirection: 'column', gap: 11 }} noValidate>
            <div className="form-field">
              <label className="form-label" htmlFor="ps-curr">Current Password</label>
              <input
                id="ps-curr"
                ref={currentPwInputRef}
                className={`input ${pwErrors.currentPw ? 'input-invalid' : ''}`}
                type="password"
                autoComplete="current-password"
                value={currentPw}
                onChange={(e) => {
                  setCurrentPw(e.target.value);
                  setPwErrors((p) => ({ ...p, currentPw: '' }));
                }}
                placeholder="Enter current password"
              />
              <FieldError error={pwErrors.currentPw} />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="ps-new">New Password</label>
              <input
                id="ps-new"
                className={`input ${pwErrors.newPw ? 'input-invalid' : ''}`}
                type="password"
                autoComplete="new-password"
                value={newPw}
                onChange={(e) => {
                  setNewPw(e.target.value);
                  setPwErrors((p) => ({ ...p, newPw: '' }));
                }}
                placeholder="Minimum 10 chars + complexity"
              />
              <FieldError error={pwErrors.newPw} />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="ps-conf">Confirm New Password</label>
              <input
                id="ps-conf"
                className={`input ${pwErrors.confirmPw ? 'input-invalid' : ''}`}
                type="password"
                autoComplete="new-password"
                value={confirmPw}
                onChange={(e) => {
                  setConfirmPw(e.target.value);
                  setPwErrors((p) => ({ ...p, confirmPw: '' }));
                }}
                placeholder="Re-enter new password"
              />
              <FieldError error={pwErrors.confirmPw} />
            </div>

            <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 3, padding: '8px 10px', borderRadius: 6, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
              <span style={{ color: longOk ? 'var(--success)' : 'var(--text-muted)' }}>• Between 10 and 128 characters</span>
              <span style={{ color: mixOk ? 'var(--success)' : 'var(--text-muted)' }}>• Recommended: uppercase, lowercase, digit &amp; symbol</span>
              <span style={{ color: diffOk ? 'var(--success)' : 'var(--text-muted)' }}>• Different from current password</span>
              <span style={{ color: matchOk ? 'var(--success)' : 'var(--text-muted)' }}>• Confirmation matches new password</span>
            </div>

            <button type="submit" className="btn btn-primary" disabled={pwSubmitting}>
              {pwSubmitting ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><ShieldCheck size={15} style={{ verticalAlign: 'middle' }} /> Active Sessions</h3>
            <Badge variant="neutral">TIMEOUT {sessionTimeoutMinutes}m</Badge>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sessionsLoading && <Badge variant="neutral">Loading active sessions...</Badge>}
            {!sessionsLoading && sessions.map((s) => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, border: '1px solid var(--border)', borderRadius: 6, gap: 10, flexWrap: 'wrap', background: 'var(--surface-alt)' }}>
                <div>
                  <div style={{ fontWeight: 600 }}><Laptop size={14} style={{ verticalAlign: 'middle' }} /> {s.device}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {s.ip} · {s.lastActive}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    void revokeSessionWithBackend(s.id)
                      .then(() => {
                        setSessions((prev) => prev.filter((x) => x.id !== s.id));
                        notify('Session revoked.');
                        if (s.isCurrent) {
                          void logoutWithBackend(false).then(() => navigate('/login?reason=logout'));
                        }
                      })
                      .catch(() => notify('Failed to revoke session.'));
                  }}
                >
                  Revoke
                </button>
              </div>
            ))}
            {!sessionsLoading && sessions.length === 0 && <Badge variant="neutral">No active sessions</Badge>}
          </div>
        </div>
      </div>

      {canToggleDevTools && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><SlidersHorizontal size={15} style={{ verticalAlign: 'middle' }} /> Developer Diagnostics (Local Dev Only)</h3>
            <Badge variant="pending">DEV ONLY</Badge>
          </div>
          <div className="dev-toggle-row">
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Enable Header Error State Diagnostics (403 / 404 / 500 / 409 / 423 / Offline)</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Disabled by default and excluded from production builds.
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${devToolsEnabled ? 'btn-primary' : ''}`}
              onClick={() => {
                setDevToolsEnabled(!devToolsEnabled);
                notify(!devToolsEnabled ? 'Developer diagnostics enabled in header.' : 'Developer diagnostics hidden.');
              }}
              aria-pressed={devToolsEnabled}
            >
              {devToolsEnabled ? 'Enabled (Click to Hide)' : 'Disabled (Click to Enable)'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
