import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Shield, KeyRound, Laptop } from 'lucide-react';
import { useApp } from '../../AppContext';
import { Badge, Notice, PageHeader, PendingTag } from '../../components/UI';

export const LoginPage: React.FC = () => {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState('');
  const { notify } = useApp();
  const navigate = useNavigate();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim() || !password.trim()) {
      setErr('Enter any demo login ID and password (review-only prototype — no real authentication).');
      return;
    }
    setErr('');
    notify('Simulated login successful (no real authentication performed).');
    navigate('/dashboard');
  };

  return (
    <>
      <div className="demo-banner">
        <span>DEMO DATA — NOT LIVE GOVERNMENT DATA · Review-Only Login Preview (no real credentials validated)</span>
      </div>
      <div className="auth-page">
        <form className="auth-card" onSubmit={submit}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="brand-mark" style={{ width: 40, height: 40 }}>BP</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 17 }}>BFMS PACS Portal</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Centralized Cooperative &amp; PACS System</div>
            </div>
          </div>
          <Notice variant="warning">Review-only UI prototype. Do <strong>not</strong> enter real passwords.</Notice>
          {err && <div className="notice danger">{err}</div>}
          <div className="form-field">
            <label className="form-label" htmlFor="login-id">Login ID</label>
            <input id="login-id" className="input" value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="e.g. admin.demo" />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="login-pw">Password</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input id="login-pw" className="input" style={{ flex: 1 }} type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Demo password" />
              <button type="button" className="icon-btn" onClick={() => setShowPw((s) => !s)} aria-label="Toggle password visibility">
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <button type="submit" className="btn btn-primary">Preview Dashboard (Demo)</button>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
            <Link to="/forgot-password">Forgot Password?</Link>
            <Link to="/reset-password">Reset Preview</Link>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-soft)', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            Supported browsers: Google Chrome, Microsoft Edge, Mozilla Firefox (desktop, tablet &amp; mobile responsive).
          </div>
        </form>
      </div>
    </>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const [val, setVal] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <>
      <div className="demo-banner"><span>DEMO DATA — NOT LIVE GOVERNMENT DATA · Forgot Password Preview</span></div>
      <div className="auth-page">
        <div className="auth-card">
          <h2 style={{ margin: 0 }}>Forgot Password</h2>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            Delivery channel <PendingTag label="Email/SMS pending UQ-09" />
          </p>
          {sent ? (
            <Notice variant="success">If an account matches, a single-use reset link would be sent (generic anti-enumeration message — simulated only).</Notice>
          ) : (
            <>
              <div className="form-field">
                <label className="form-label">Login ID or Email</label>
                <input className="input" value={val} onChange={(e) => setVal(e.target.value)} placeholder="user@example.invalid" />
              </div>
              <button className="btn btn-primary" onClick={() => setSent(true)}>Simulate Reset Request</button>
            </>
          )}
          <Link to="/login" style={{ fontSize: 13 }}>Back to Login</Link>
        </div>
      </div>
    </>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const { notify } = useApp();
  const longOk = pw.length >= 10;
  const mixOk = /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
  return (
    <>
      <div className="demo-banner"><span>DEMO DATA — NOT LIVE GOVERNMENT DATA · Reset Password Preview</span></div>
      <div className="auth-page">
        <div className="auth-card">
          <h2 style={{ margin: 0 }}>Set New Password</h2>
          <div className="form-field">
            <label className="form-label">New Password</label>
            <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </div>
          <div className="form-field">
            <label className="form-label">Confirm Password</label>
            <input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          </div>
          <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ color: longOk ? 'var(--success)' : 'var(--text-muted)' }}>• Minimum 10 characters (policy configurable)</span>
            <span style={{ color: mixOk ? 'var(--success)' : 'var(--text-muted)' }}>• Uppercase, lowercase, digit &amp; symbol</span>
            <span style={{ color: 'var(--text-muted)' }}>• Cannot reuse last 5 passwords (server-side in prod)</span>
          </div>
          <button
            className="btn btn-primary"
            disabled={!longOk || !mixOk || pw !== pw2}
            onClick={() => notify('Simulated: Password reset submitted (no real account updated).')}
          >
            Simulate Password Update
          </button>
          <Link to="/login" style={{ fontSize: 13 }}>Back to Login</Link>
        </div>
      </div>
    </>
  );
};

export const ProfileSecurityPage: React.FC = () => {
  const { role, notify } = useApp();
  const [sessions, setSessions] = useState([
    { id: 's1', device: 'Chrome · Windows Desktop (Current)', ip: '10.0.0.12 (demo)', lastActive: 'Just now' },
    { id: 's2', device: 'Edge · Office Tablet', ip: '10.0.0.48 (demo)', lastActive: '2 hrs ago' },
  ]);
  return (
    <>
      <PageHeader title="Profile & Session Security" subtitle={`Active preview role: ${role.label}`} />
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
          <div className="card-header"><h3 className="card-title"><Shield size={15} style={{ verticalAlign: 'middle' }} /> Active Sessions (FR-085)</h3></div>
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
