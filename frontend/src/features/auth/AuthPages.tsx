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
  ChevronDown,
  ChevronRight,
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
import {
  DEMO_AUTH_ACCOUNTS,
  LOGIN_ROLE_OPTIONS,
  MAX_LOCKOUT_ATTEMPTS,
  getAccountLockoutState,
} from '../../data/demoAuth';
import type { RoleKey } from '../../types';
import {
  Badge,
  DemoDataBanner,
  FieldError,
  Notice,
  PageHeader,
  PendingTag,
} from '../../components/UI';
import {
  createNetworkOfflineError,
  extractFieldErrors,
  isNetworkError,
  validateSafeReturnUrl,
} from '../../utils/errorHandler';
import { formatAuditTimestampDisplay, parseAuditTimestamp } from '../../utils/dateTime';

function formatCountdown(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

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
  const [selectedRole, setSelectedRole] = useState<Exclude<RoleKey, 'OPERATOR_PREVIEW'> | ''>('');
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<{ code?: string; message: string; isOffline?: boolean } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showDemoList, setShowDemoList] = useState(false);
  const [lockoutTick, setLockoutTick] = useState(0);

  const { loginDemo, isDark, toggleTheme, setActiveError, clearActiveError } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reason = params.get('reason');
  const safeReturnUrl = validateSafeReturnUrl(params.get('returnUrl'));

  const normalizedLogin = loginId.trim().toLowerCase();
  const lockoutState = normalizedLogin
    ? getAccountLockoutState(normalizedLogin)
    : { isLocked: false, attempts: 0, lockedUntil: 0, remainingMs: 0, remainingSeconds: 0 };

  // Live 1-second countdown while the entered account is locked
  useEffect(() => {
    if (!lockoutState.isLocked) return;
    const timer = window.setInterval(() => {
      setLockoutTick((t) => (t + 1) % 10000);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutState.isLocked, lockoutTick]);

  const attemptLogin = () => {
    const validation: Record<string, string> = {};
    if (!selectedRole) validation.selectedRole = 'Select your assigned organizational role.';
    if (!loginId.trim()) validation.loginId = 'Enter your unique Login ID.';
    if (!password.trim()) validation.password = 'Enter your password.';

    if (Object.keys(validation).length > 0) {
      setFieldErrors(extractFieldErrors(validation));
      setErr({ message: 'Please complete the highlighted sign-in fields.' });
      return;
    }

    setFieldErrors({});
    setErr(null);
    clearActiveError();
    setLoading(true);
    window.setTimeout(() => {
      const res = loginDemo(loginId, password, selectedRole as Exclude<RoleKey, 'OPERATOR_PREVIEW'>);
      setLoading(false);
      setLockoutTick((t) => t + 1);
      if (!res.ok) {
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
      setPassword('');
      navigate(safeReturnUrl, { replace: true });
    }, 320);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    attemptLogin();
  };

  return (
    <>
      <div className="demo-banner">
        <span>
          <span className="demo-banner-dot" aria-hidden="true" />
          PROTOTYPE-ONLY DEMONSTRATION AUTHENTICATION · DEMO DATA — NOT LIVE GOVERNMENT DATA
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 11, opacity: 0.85 }}>No backend / real passwords / email or SMS connected</span>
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
        </div>
      </div>

      <div className="auth-page">
        <div className="login-shell">
          {/* Left Branding Panel */}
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
                Single common sign-in for authorized cooperative society administrators, district authorities, PACS operators, and oversight officers. Your role and jurisdiction are resolved automatically from your account profile.
              </p>
            </div>

            <ul className="login-feature-list">
              <li className="login-feature-item">
                <span className="login-feature-icon"><ShieldCheck size={16} /></span>
                <span><strong>Role &amp; Jurisdiction Isolation</strong> — Access limited strictly to your assigned society, district, or PACS.</span>
              </li>
              <li className="login-feature-item">
                <span className="login-feature-icon"><Building2 size={16} /></span>
                <span><strong>7 Role-Specific Dashboards</strong> — Central, Society, CEO/DRC, District, PACS, e-Course &amp; Custom users.</span>
              </li>
              <li className="login-feature-item">
                <span className="login-feature-icon"><ScrollText size={16} /></span>
                <span><strong>Live Prototype Audit Stream</strong> — Authentication events, lockouts, and access denials captured with secret redaction.</span>
              </li>
            </ul>

            <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.78)', borderTop: '1px solid rgba(255,255,255,0.16)', paddingTop: 12 }}>
              Supported browsers: Google Chrome · Microsoft Edge · Mozilla Firefox · Responsive for tablet &amp; mobile
            </div>
          </section>

          {/* Right Common Sign-In Form */}
          <section className="login-form-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--text)' }}>Sign in to Portal</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                  Enter Login ID, Password, and your assigned Role. All three must match your account record.
                </p>
              </div>
              <DemoDataBanner label="PROTOTYPE AUTH" />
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
                <CheckCircle2 size={14} style={{ verticalAlign: 'middle' }} /> You have signed out of the prototype session.
              </Notice>
            )}

            {/* Persisted 15-minute Account Lockout Countdown Banner */}
            {(lockoutState.isLocked || err?.code === 'ACCOUNT_LOCKED') && (
              <Notice variant="danger">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <ShieldAlert size={15} />
                    <strong>Account Locked ({MAX_LOCKOUT_ATTEMPTS}/{MAX_LOCKOUT_ATTEMPTS} Failed Attempts)</strong>
                    {lockoutState.isLocked && (
                      <Badge variant="danger">
                        Retry in {formatCountdown(lockoutState.remainingSeconds)}
                      </Badge>
                    )}
                  </div>
                  <div style={{ fontSize: 12.5 }}>
                    {err?.code === 'ACCOUNT_LOCKED'
                      ? err.message
                      : `Sign-in for ${normalizedLogin} is temporarily locked for 15 minutes due to consecutive failed attempts.`}
                  </div>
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
                      <button type="button" className="btn btn-sm" onClick={attemptLogin}>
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
                    {!lockoutState.isLocked && lockoutState.attempts > 0 && (
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        Failed attempts for <code>{normalizedLogin}</code>: <strong>{lockoutState.attempts}</strong> of{' '}
                        <strong>{MAX_LOCKOUT_ATTEMPTS}</strong> before 15-minute lockout.
                      </div>
                    )}
                  </div>
                )}
              </Notice>
            )}

            <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="login-role">
                  Role Selection <PendingTag label="PROPOSED UX — PENDING APPROVAL" />
                </label>
                <select
                  id="login-role"
                  className={`select ${fieldErrors.selectedRole ? 'input-invalid' : ''}`}
                  value={selectedRole}
                  onChange={(e) => {
                    setSelectedRole(e.target.value as Exclude<RoleKey, 'OPERATOR_PREVIEW'> | '');
                    setFieldErrors((prev) => ({ ...prev, selectedRole: '' }));
                  }}
                  aria-invalid={Boolean(fieldErrors.selectedRole)}
                  aria-describedby={fieldErrors.selectedRole ? 'err-login-role' : undefined}
                  disabled={loading}
                >
                  <option value="">-- Select your assigned role --</option>
                  {LOGIN_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
                <FieldError id="err-login-role" error={fieldErrors.selectedRole} />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="login-id">Unique Login ID</label>
                <input
                  id="login-id"
                  className={`input ${fieldErrors.loginId ? 'input-invalid' : ''}`}
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => {
                    setLoginId(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, loginId: '' }));
                  }}
                  placeholder="Enter your Login ID (e.g. admin.demo)"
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
                    className={`input ${fieldErrors.password ? 'input-invalid' : ''}`}
                    style={{ flex: 1 }}
                    autoComplete="current-password"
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

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  <span>Remember device <PendingTag label="PROVISIONAL" /></span>
                </label>
                <Link to="/forgot-password" style={{ fontWeight: 600 }}>Forgot Password?</Link>
              </div>

              <button type="submit" className="btn btn-primary" disabled={loading} style={{ minHeight: 44 }}>
                {loading ? <><span className="login-spinner" aria-hidden="true" /> Verifying (Demo)...</> : <><Lock size={15} /> Secure Login</>}
              </button>
            </form>

            <Notice variant="info">
              <strong>Prototype Notice:</strong> Local fixture authentication is for UI review only and is <strong>not secure</strong> for production use. Passwords are never written to browser storage or audit logs.
            </Notice>

            {/* Collapsible Prototype Demo Account Reference */}
            <div className="demo-accounts-box">
              <button
                type="button"
                onClick={() => setShowDemoList((s) => !s)}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontWeight: 700, color: 'var(--primary)', fontSize: 12 }}
                aria-expanded={showDemoList}
              >
                <span>Prototype Demo Accounts (Click to view / autofill)</span>
                {showDemoList ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>

              {showDemoList && (
                <div style={{ marginTop: 8 }}>
                  {DEMO_AUTH_ACCOUNTS.map((acc) => (
                    <div key={acc.loginId} className="demo-account-row">
                      <div>
                        <code>{acc.loginId}</code> / <code>{acc.demoPasscode}</code>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {acc.roleLabel} {acc.status === 'INACTIVE' ? '· Tests inactive state' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ minHeight: 28, padding: '2px 10px', fontSize: 11 }}
                        onClick={() => {
                          setLoginId(acc.loginId);
                          setPassword(acc.demoPasscode);
                          setSelectedRole(acc.roleKey);
                          setFieldErrors({});
                          setErr(null);
                        }}
                      >
                        Fill
                      </button>
                    </div>
                  ))}
                  <div className="demo-account-row">
                    <div>
                      <code>error.demo</code> / <code>any</code>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Simulates temporary login failure (500-class)</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ minHeight: 28, padding: '2px 10px', fontSize: 11 }}
                      onClick={() => {
                        setLoginId('error.demo');
                        setPassword('demo');
                        setSelectedRole('CENTRAL_ADMIN');
                        setFieldErrors({});
                        setErr(null);
                      }}
                    >
                      Fill
                    </button>
                  </div>
                  <div className="demo-account-row">
                    <div>
                      <code>network.demo</code> / <code>any</code>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Simulates offline / network error (status 0)</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ minHeight: 28, padding: '2px 10px', fontSize: 11 }}
                      onClick={() => {
                        setLoginId('network.demo');
                        setPassword('demo');
                        setSelectedRole('CENTRAL_ADMIN');
                        setFieldErrors({});
                        setErr(null);
                      }}
                    >
                      Fill
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const [loginId, setLoginId] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const { isDark, toggleTheme } = useApp();
  const navigate = useNavigate();

  const requestReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim()) {
      setFieldErrors({ loginId: 'Please enter your Login ID or registered email.' });
      return;
    }
    setFieldErrors({});
    setStep('verify');
  };

  const verifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.trim().length < 4) {
      setFieldErrors({ otp: 'Enter any 4+ digit demo verification code (no real SMS/email is sent).' });
      return;
    }
    setFieldErrors({});
    const cleanTarget = loginId.trim().toLowerCase();
    navigate(`/reset-password?loginId=${encodeURIComponent(cleanTarget)}`, {
      state: { loginId: cleanTarget },
    });
  };

  return (
    <>
      <div className="demo-banner">
        <span>
          <span className="demo-banner-dot" aria-hidden="true" />
          DEMO DATA — NOT LIVE GOVERNMENT DATA · Password Recovery Preview
        </span>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 28, height: 28 }}
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {isDark ? <Sun size={14} /> : <Moon size={14} />}
        </button>
      </div>
      <div className="auth-page">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="brand-mark">BP</div>
              <div>
                <h2 style={{ margin: 0, fontSize: 19, color: 'var(--text)' }}>Password Recovery</h2>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Delivery channel <PendingTag label="UQ-09" />
                </div>
              </div>
            </div>
            <DemoDataBanner label="PROTOTYPE" />
          </div>

          {step === 'request' ? (
            <form onSubmit={requestReset} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                Enter your Login ID. For security, this portal never confirms whether a specific account exists.
              </p>
              <div className="form-field">
                <label className="form-label" htmlFor="fp-id">Login ID or Email</label>
                <input
                  id="fp-id"
                  className={`input ${fieldErrors.loginId ? 'input-invalid' : ''}`}
                  value={loginId}
                  onChange={(e) => {
                    setLoginId(e.target.value);
                    setFieldErrors({});
                  }}
                  placeholder="e.g. du.eastport"
                  autoComplete="username"
                />
                <FieldError error={fieldErrors.loginId} />
              </div>
              <button type="submit" className="btn btn-primary">Send Recovery Request (Simulated)</button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <Notice variant="success">
                If a matching account exists, a single-use recovery code would be sent (generic anti-enumeration message — simulated only).
              </Notice>
              <div className="form-field">
                <label className="form-label" htmlFor="fp-otp">Demo Verification Code</label>
                <input
                  id="fp-otp"
                  className={`input ${fieldErrors.otp ? 'input-invalid' : ''}`}
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value);
                    setFieldErrors({});
                  }}
                  placeholder="Enter any 4–6 digits (demo)"
                  autoComplete="one-time-code"
                />
                <FieldError error={fieldErrors.otp} />
              </div>
              <button type="submit" className="btn btn-primary">Verify &amp; Continue (Demo)</button>
            </form>
          )}
          <Link to="/login" style={{ fontSize: 13, fontWeight: 600 }}>← Back to Login</Link>
        </div>
      </div>
    </>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const location = useLocation();
  const [params] = useSearchParams();
  const stateLoginId = (location.state as { loginId?: string } | null)?.loginId ?? '';
  const queryLoginId = params.get('loginId') ?? '';
  const initialTargetLoginId = (stateLoginId || queryLoginId).trim().toLowerCase();

  const [targetLoginId, setTargetLoginId] = useState(initialTargetLoginId);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const { resetPasswordDemo, isDark, toggleTheme } = useApp();

  useEffect(() => {
    if (initialTargetLoginId && !targetLoginId) {
      setTargetLoginId(initialTargetLoginId);
    }
  }, [initialTargetLoginId, targetLoginId]);

  const longOk = pw.length >= 10;
  const mixOk = /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
  const matchOk = pw.length > 0 && pw === pw2;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!targetLoginId.trim()) {
      errs.targetLoginId = 'Enter the target Login ID for this recovery request.';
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

    const res = resetPasswordDemo(targetLoginId.trim().toLowerCase(), pw);
    if (!res.ok) {
      setErrMsg(res.message);
      return;
    }
    setErrMsg('');
    setFieldErrors({});
    setPw('');
    setPw2('');
    setDone(true);
  };

  return (
    <>
      <div className="demo-banner">
        <span>
          <span className="demo-banner-dot" aria-hidden="true" />
          DEMO DATA — NOT LIVE GOVERNMENT DATA · Reset Password Preview
        </span>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 28, height: 28 }}
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {isDark ? <Sun size={14} /> : <Moon size={14} />}
        </button>
      </div>
      <div className="auth-page">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="brand-mark">BP</div>
              <div>
                <h2 style={{ margin: 0, fontSize: 19, color: 'var(--text)' }}>Set New Password</h2>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>In-memory prototype override only</div>
              </div>
            </div>
            <DemoDataBanner label="PROTOTYPE" />
          </div>

          {errMsg && <Notice variant="danger">{errMsg}</Notice>}

          {done ? (
            <Notice variant="success">
              <div>
                Password update simulated for <code>{targetLoginId}</code> (in-memory only, never stored in browser storage or logs). In production, all active sessions are revoked (<code>tokenVersion++</code>).
              </div>
            </Notice>
          ) : (
            <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="rp-login-id">Target Login ID</label>
                <input
                  id="rp-login-id"
                  className={`input ${fieldErrors.targetLoginId ? 'input-invalid' : ''}`}
                  value={targetLoginId}
                  onChange={(e) => {
                    setTargetLoginId(e.target.value);
                    setFieldErrors((p) => ({ ...p, targetLoginId: '' }));
                  }}
                  placeholder="e.g. du.eastport"
                  readOnly={Boolean(initialTargetLoginId)}
                />
                <FieldError error={fieldErrors.targetLoginId} />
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
                />
                <FieldError error={fieldErrors.pw2} />
              </div>
              <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ color: longOk ? 'var(--success)' : 'var(--text-muted)' }}>• Minimum 10 characters (policy configurable)</span>
                <span style={{ color: mixOk ? 'var(--success)' : 'var(--text-muted)' }}>• Uppercase, lowercase, digit &amp; symbol</span>
                <span style={{ color: matchOk ? 'var(--success)' : 'var(--text-muted)' }}>• Passwords match</span>
                <span style={{ color: 'var(--text-soft)' }}>• Cannot reuse last 5 passwords (server-side in prod)</span>
              </div>
              <button type="submit" className="btn btn-primary">Update Password (Demo)</button>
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
    roleKey,
    effectiveScope,
    sessionTimeoutMinutes,
    reportingPeriod,
    logoutDemo,
    expireSessionDemo,
    changePasswordDemo,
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
  const [sessions, setSessions] = useState([
    { id: 's1', device: 'Chrome · Windows Desktop (Current)', ip: '10.0.0.12 (demo)', lastActive: 'Active now' },
    { id: 's2', device: 'Edge · Office Tablet', ip: '10.0.0.48 (demo)', lastActive: '2 hrs ago' },
  ]);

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

  const longOk = newPw.length >= 10;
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

  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    setPwResult(null);
    const errs: Record<string, string> = {};
    if (!currentPw) errs.currentPw = 'Enter your current demonstration password.';
    if (!longOk || !mixOk) {
      errs.newPw = 'New password must be at least 10 characters with uppercase, lowercase, digit, and symbol.';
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

    const res = changePasswordDemo(currentPw, newPw);
    setPwErrors({});
    setPwResult(res);
    if (res.ok) {
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
    }
  };

  return (
    <>
      <PageHeader
        title="Profile & Session Security"
        subtitle={`Signed in as ${session?.fullName ?? 'Demo User'} (${session?.loginId ?? '—'}) · ${role.label}`}
        actions={
          <>
            <DemoDataBanner />
            {roleKey === 'OPERATOR_PREVIEW' && <PendingTag label="PROVISIONAL / PENDING APPROVAL" />}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                expireSessionDemo(true);
                navigate('/session-expired?returnUrl=%2Fprofile%2Fsecurity');
              }}
            >
              <Clock size={14} /> Simulate Session Expired
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                logoutDemo('Signed out of prototype demo session.');
                navigate('/login?reason=logout');
              }}
            >
              <LogOut size={14} /> Sign Out (Demo)
            </button>
          </>
        }
      />

      {/* Active Session Metadata Summary Card */}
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
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Non-secret audit correlation ID</div>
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
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Last Activity / Session Expiry Reference (IST)</div>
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
            <h3 className="card-title"><KeyRound size={15} style={{ verticalAlign: 'middle' }} /> Change Password (Demo)</h3>
            <Badge variant="info">IN-MEMORY VERIFIED</Badge>
          </div>

          {pwResult && (
            <div style={{ marginBottom: 12 }}>
              <Notice variant={pwResult.ok ? 'success' : 'danger'}>{pwResult.message}</Notice>
            </div>
          )}

          <form onSubmit={handlePasswordChange} style={{ display: 'flex', flexDirection: 'column', gap: 11 }} noValidate>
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
                placeholder="Enter current prototype passcode"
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
              <span style={{ color: longOk ? 'var(--success)' : 'var(--text-muted)' }}>• At least 10 characters</span>
              <span style={{ color: mixOk ? 'var(--success)' : 'var(--text-muted)' }}>• Uppercase, lowercase, digit &amp; symbol</span>
              <span style={{ color: diffOk ? 'var(--success)' : 'var(--text-muted)' }}>• Different from current password</span>
              <span style={{ color: matchOk ? 'var(--success)' : 'var(--text-muted)' }}>• Confirmation matches new password</span>
            </div>

            <button type="submit" className="btn btn-primary">Update Password (Demo)</button>
          </form>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><ShieldCheck size={15} style={{ verticalAlign: 'middle' }} /> Active Sessions (FR-085)</h3>
            <Badge variant="neutral">TIMEOUT {sessionTimeoutMinutes}m</Badge>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sessions.map((s) => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, border: '1px solid var(--border)', borderRadius: 6, gap: 10, flexWrap: 'wrap', background: 'var(--surface-alt)' }}>
                <div>
                  <div style={{ fontWeight: 600 }}><Laptop size={14} style={{ verticalAlign: 'middle' }} /> {s.device}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {s.ip} · {s.lastActive} {s.id === 's1' && session?.sessionRef ? `· ${session.sessionRef}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSessions((prev) => prev.filter((x) => x.id !== s.id));
                    notify('Simulated: Session revoked.');
                  }}
                >
                  Revoke
                </button>
              </div>
            ))}
            {sessions.length === 0 && <Badge variant="neutral">No active demo sessions</Badge>}
          </div>
        </div>
      </div>

      {canToggleDevTools && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><SlidersHorizontal size={15} style={{ verticalAlign: 'middle' }} /> Developer Testing Controls (Local Dev Environment Only)</h3>
            <Badge variant="pending">DEV ONLY</Badge>
          </div>
          <div className="dev-toggle-row">
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Enable Header State Previews (403 / 404 / 500 / 409 / 423 / Offline)</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Hidden from ordinary user accounts by default. Enabling exposes the Developer State Previews popover in the header.
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${devToolsEnabled ? 'btn-primary' : ''}`}
              onClick={() => {
                setDevToolsEnabled(!devToolsEnabled);
                notify(!devToolsEnabled ? 'Developer State Previews enabled in header.' : 'Developer State Previews hidden.');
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
