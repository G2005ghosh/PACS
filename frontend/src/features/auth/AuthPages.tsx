import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Eye, EyeOff, ShieldCheck, KeyRound, Laptop, Lock, Building2, ScrollText,
  ChevronDown, ChevronRight, LogOut, Clock, CheckCircle2,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_AUTH_ACCOUNTS, LOGIN_ROLE_OPTIONS } from '../../data/demoAuth';
import { RoleKey } from '../../types';
import { Badge, Notice, PageHeader, PendingTag } from '../../components/UI';

export const LoginPage: React.FC = () => {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState<Exclude<RoleKey, 'OPERATOR_PREVIEW'> | ''>('');
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<{ code?: string; message: string } | null>(null);
  const [showDemoList, setShowDemoList] = useState(false);
  const { loginDemo } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reason = params.get('reason');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim() || !password.trim() || !selectedRole) {
      setErr({ message: 'Please enter your Login ID, Password, and select your assigned Role.' });
      return;
    }
    setErr(null);
    setLoading(true);
    setTimeout(() => {
      const res = loginDemo(loginId, password, selectedRole);
      setLoading(false);
      if (!res.ok) {
        setErr({ code: res.code, message: res.message });
        return;
      }
      navigate('/dashboard', { replace: true });
    }, 420);
  };

  return (
    <>
      <div className="demo-banner">
        <span>
          <span className="demo-banner-dot" aria-hidden="true" />
          PROTOTYPE-ONLY DEMONSTRATION AUTHENTICATION · DEMO DATA — NOT LIVE GOVERNMENT DATA
        </span>
        <span style={{ fontSize: 11, opacity: 0.85 }}>No backend / real passwords / email or SMS connected</span>
      </div>

      <div className="auth-page">
        <div className="login-shell">
          {/* Left Branding Panel (Deep Teal → Emerald) */}
          <section className="login-brand-panel" aria-label="Portal overview">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 26 }}>
                <div className="brand-mark" style={{ width: 44, height: 44, fontSize: 15 }}>BP</div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 19, letterSpacing: '0.01em' }}>BFMS PACS</div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.8)' }}>Centralized Cooperative &amp; PACS Portal</div>
                </div>
              </div>
              <h1 style={{ margin: '0 0 12px', fontSize: 26, fontWeight: 800, lineHeight: 1.2, letterSpacing: '-0.02em' }}>
                Unified Governance, Monitoring &amp; Operations
              </h1>
              <p style={{ margin: 0, fontSize: 13.5, color: 'rgba(255,255,255,0.84)', lineHeight: 1.55 }}>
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
                <span><strong>Immutable Audit Design</strong> — Sensitive actions and bank data protection built into target architecture.</span>
              </li>
            </ul>

            <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.72)', borderTop: '1px solid rgba(255,255,255,0.16)', paddingTop: 12 }}>
              Supported browsers: Google Chrome · Microsoft Edge · Mozilla Firefox · Responsive for tablet &amp; mobile
            </div>
          </section>

          {/* Right Common Sign-In Form (Role Selection + Credentials) */}
          <section className="login-form-panel">
            <div>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: 'var(--text)' }}>Sign in to Portal</h2>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                Enter Login ID, Password, and your assigned Role. All three must match your account record.
              </p>
            </div>

            {reason === 'expired' && (
              <Notice variant="warning">
                <Clock size={14} style={{ verticalAlign: 'middle' }} /> <strong>Session Expired:</strong> Please sign in again to continue.
              </Notice>
            )}
            {reason === 'logout' && (
              <Notice variant="success">
                <CheckCircle2 size={14} style={{ verticalAlign: 'middle' }} /> You have signed out of the prototype session.
              </Notice>
            )}
            {err && (
              <Notice variant={err.code === 'TEMP_FAILURE' ? 'warning' : 'danger'}>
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
              </Notice>
            )}

            <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
              <div className="form-field">
                <label className="form-label" htmlFor="login-role">
                  Role Selection <PendingTag label="PROPOSED UX — PENDING APPROVAL" />
                </label>
                <select
                  id="login-role"
                  className="select"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value as Exclude<RoleKey, 'OPERATOR_PREVIEW'> | '')}
                  disabled={loading}
                >
                  <option value="">-- Select your assigned role --</option>
                  {LOGIN_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="login-id">Unique Login ID</label>
                <input
                  id="login-id"
                  className="input"
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="Enter your Login ID (e.g. admin.demo)"
                  disabled={loading}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="login-pw">Password</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="login-pw"
                    className="input"
                    style={{ flex: 1 }}
                    autoComplete="current-password"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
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
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  <span>Remember device <PendingTag label="PROVISIONAL" /></span>
                </label>
                <Link to="/forgot-password" style={{ fontWeight: 600 }}>Forgot Password?</Link>
              </div>

              <button type="submit" className="btn btn-primary" disabled={loading} style={{ minHeight: 42 }}>
                {loading ? <><span className="login-spinner" aria-hidden="true" /> Verifying (Demo)...</> : <><Lock size={15} /> Secure Login</>}
              </button>
            </form>

            <Notice variant="info">
              <strong>Prototype Notice:</strong> Local fixture authentication is for UI review only and is <strong>not secure</strong> for production use. Do not enter real passwords.
            </Notice>

            {/* Collapsible Prototype Demo Account Reference */}
            <div className="demo-accounts-box">
              <button
                type="button"
                onClick={() => setShowDemoList((s) => !s)}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontWeight: 700, color: 'var(--deep-teal)', fontSize: 12 }}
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
                        style={{ minHeight: 26, padding: '2px 8px', fontSize: 11 }}
                        onClick={() => { setLoginId(acc.loginId); setPassword(acc.demoPasscode); setSelectedRole(acc.roleKey); setErr(null); }}
                      >
                        Fill
                      </button>
                    </div>
                  ))}
                  <div className="demo-account-row">
                    <div>
                      <code>error.demo</code> / <code>any</code>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Simulates temporary login failure</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ minHeight: 26, padding: '2px 8px', fontSize: 11 }}
                      onClick={() => { setLoginId('error.demo'); setPassword('demo'); setSelectedRole('CENTRAL_ADMIN'); setErr(null); }}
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
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const requestReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim()) { setError('Please enter your Login ID or registered email.'); return; }
    setError('');
    setStep('verify');
  };

  const verifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.trim().length < 4) { setError('Enter any 4+ digit demo verification code (no real SMS/email is sent).'); return; }
    setError('');
    navigate('/reset-password');
  };

  return (
    <>
      <div className="demo-banner"><span>DEMO DATA — NOT LIVE GOVERNMENT DATA · Password Recovery Preview</span></div>
      <div className="auth-page">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="brand-mark">BP</div>
            <div>
              <h2 style={{ margin: 0, fontSize: 19 }}>Password Recovery</h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Delivery channel <PendingTag label="UQ-09" /></div>
            </div>
          </div>

          {error && <Notice variant="danger">{error}</Notice>}

          {step === 'request' ? (
            <form onSubmit={requestReset} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                Enter your Login ID. For security, this portal never confirms whether a specific account exists.
              </p>
              <div className="form-field">
                <label className="form-label" htmlFor="fp-id">Login ID or Email</label>
                <input id="fp-id" className="input" value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="e.g. du.eastport" />
              </div>
              <button type="submit" className="btn btn-primary">Send Recovery Request (Simulated)</button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Notice variant="success">
                If a matching account exists, a single-use recovery code would be sent (generic anti-enumeration message — simulated only).
              </Notice>
              <div className="form-field">
                <label className="form-label" htmlFor="fp-otp">Demo Verification Code</label>
                <input id="fp-otp" className="input" value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="Enter any 4–6 digits (demo)" />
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
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const { notify } = useApp();
  const longOk = pw.length >= 10;
  const mixOk = /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
  const matchOk = pw.length > 0 && pw === pw2;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!longOk || !mixOk || !matchOk) return;
    setDone(true);
    notify('Simulated: Password reset complete (no real account modified).');
  };

  return (
    <>
      <div className="demo-banner"><span>DEMO DATA — NOT LIVE GOVERNMENT DATA · Reset Password Preview</span></div>
      <div className="auth-page">
        <div className="auth-card">
          <h2 style={{ margin: 0 }}>Set New Password</h2>
          {done ? (
            <Notice variant="success">Password update simulated successfully. In production, all active sessions are revoked (<code>tokenVersion++</code>).</Notice>
          ) : (
            <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field"><label className="form-label">New Password</label><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
              <div className="form-field"><label className="form-label">Confirm Password</label><input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
              <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ color: longOk ? 'var(--success)' : 'var(--text-muted)' }}>• Minimum 10 characters (policy configurable)</span>
                <span style={{ color: mixOk ? 'var(--success)' : 'var(--text-muted)' }}>• Uppercase, lowercase, digit &amp; symbol</span>
                <span style={{ color: matchOk ? 'var(--success)' : 'var(--text-muted)' }}>• Passwords match</span>
                <span style={{ color: 'var(--text-soft)' }}>• Cannot reuse last 5 passwords (server-side in prod)</span>
              </div>
              <button type="submit" className="btn btn-primary" disabled={!longOk || !mixOk || !matchOk}>Update Password (Demo)</button>
            </form>
          )}
          <Link to="/login" style={{ fontSize: 13, fontWeight: 600 }}>← Back to Login</Link>
        </div>
      </div>
    </>
  );
};

export const ProfileSecurityPage: React.FC = () => {
  const { session, role, logoutDemo, expireSessionDemo, notify } = useApp();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState([
    { id: 's1', device: 'Chrome · Windows Desktop (Current)', ip: '10.0.0.12 (demo)', lastActive: 'Just now' },
    { id: 's2', device: 'Edge · Office Tablet', ip: '10.0.0.48 (demo)', lastActive: '2 hrs ago' },
  ]);

  return (
    <>
      <PageHeader
        title="Profile & Session Security"
        subtitle={`Signed in as ${session?.fullName ?? 'Demo User'} (${session?.loginId ?? '—'}) · ${role.label}`}
        actions={
          <>
            <button className="btn btn-sm" onClick={() => { expireSessionDemo(); navigate('/login?reason=expired'); }}>
              <Clock size={14} /> Simulate Session Expired
            </button>
            <button className="btn btn-danger btn-sm" onClick={() => { logoutDemo('Signed out of prototype demo session.'); navigate('/login?reason=logout'); }}>
              <LogOut size={14} /> Sign Out (Demo)
            </button>
          </>
        }
      />
      <div className="grid-2">
        <div className="card">
          <div className="card-header"><h3 className="card-title"><KeyRound size={15} style={{ verticalAlign: 'middle' }} /> Change Password (Demo)</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input className="input" type="password" placeholder="Current password (demo)" />
            <input className="input" type="password" placeholder="New password (demo)" />
            <input className="input" type="password" placeholder="Confirm new password (demo)" />
            <button className="btn btn-primary" onClick={() => notify('Simulated password change (no real credentials changed).')}>Update Password (Demo)</button>
          </div>
        </div>
        <div className="card">
          <div className="card-header"><h3 className="card-title"><ShieldCheck size={15} style={{ verticalAlign: 'middle' }} /> Active Sessions (FR-085)</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sessions.map((s) => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, border: '1px solid var(--border)', borderRadius: 6, gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 600 }}><Laptop size={14} style={{ verticalAlign: 'middle' }} /> {s.device}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{s.ip} · {s.lastActive}</div>
                </div>
                <button className="btn btn-sm" onClick={() => { setSessions((prev) => prev.filter((x) => x.id !== s.id)); notify('Simulated: Session revoked.'); }}>
                  Revoke
                </button>
              </div>
            ))}
            {sessions.length === 0 && <Badge variant="neutral">No active demo sessions</Badge>}
          </div>
        </div>
      </div>
    </>
  );
};
