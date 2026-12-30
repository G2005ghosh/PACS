import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, ShieldCheck, ArrowLeft, LayoutDashboard, Lock } from 'lucide-react';
import { useApp } from '../../AppContext';
import { ROLE_PROFILES } from '../../data/demoData';
import { RoleKey } from '../../types';
import { Badge, DemoDataBanner, Notice, PageHeader, PendingTag } from '../../components/UI';

const SRS_ROLE_KEYS: RoleKey[] = [
  'CENTRAL_ADMIN',
  'SOCIETY_ADMIN',
  'CEO_DRC',
  'DISTRICT_USER',
  'PACS_USER',
  'ECOURSE_USER',
  'OTHER_USER',
];

export const RolePreviewPage: React.FC = () => {
  const { roleKey, setPreviewRole, notify } = useApp();
  const navigate = useNavigate();

  const openPreview = (target: RoleKey) => {
    setPreviewRole(target);
    notify(
      target === 'CENTRAL_ADMIN'
        ? 'Returned to Central Administrator Dashboard.'
        : `Previewing ${ROLE_PROFILES[target].shortLabel} layout (read-only UI preview — NOT impersonating a real user).`,
    );
    navigate('/dashboard');
  };

  return (
    <>
      <PageHeader
        title="Role Dashboard Preview"
        subtitle="Central Administrator workspace to compare and preview all 7 official SRS role dashboards vs. provisional Operator layout"
        actions={
          <div className="quick-actions">
            <DemoDataBanner />
            {roleKey !== 'CENTRAL_ADMIN' && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openPreview('CENTRAL_ADMIN')}>
                <ArrowLeft size={14} /> Return to Central Admin
              </button>
            )}
          </div>
        }
      />

      <Notice variant="warning">
        <strong>Preview Mode Notice (UX Demonstration Only):</strong> Opening a dashboard preview lets the Central Administrator inspect tailored layouts, KPI counts, and menu structures only. It does <strong>not</strong> impersonate a real user, bypass backend authorization, or alter the underlying account&apos;s privileges.
      </Notice>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Official SRS Roles vs. Provisional Preview Matrix</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              7 approved SRS roles (FR-001–FR-085) and 1 provisional review-only layout
            </div>
          </div>
          <Badge variant="info">CENTRAL_ADMIN ONLY</Badge>
        </div>

        <div className="grid-3">
          {SRS_ROLE_KEYS.map((key) => {
            const prof = ROLE_PROFILES[key];
            const isActive = roleKey === key;
            return (
              <div
                key={key}
                className={`card ${isActive ? 'kpi-active' : ''}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  borderColor: isActive ? 'var(--primary)' : undefined,
                  padding: 16,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <LayoutDashboard size={15} style={{ color: 'var(--primary)' }} />
                      {prof.shortLabel}
                    </h3>
                    <div style={{ fontSize: 11.5, color: 'var(--text-soft)', marginTop: 2, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <code>{key}</code>
                      <span>· Scope: <strong>{prof.scope.type}</strong></span>
                    </div>
                  </div>
                  {isActive ? <Badge variant="success">ACTIVE</Badge> : <Badge variant="info">OFFICIAL SRS</Badge>}
                </div>

                <div className="scope-chip" style={{ alignSelf: 'flex-start', fontSize: 11 }}>
                  <ShieldCheck size={12} /> {prof.scopeBadge}
                </div>

                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', flex: 1 }}>{prof.description}</p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-soft)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Allowed modules ({prof.allowedNav.length})</span>
                    <span>Permissions: <strong>{prof.permissions.length}</strong></span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {prof.allowedNav.slice(0, 5).map((m) => (
                      <Badge key={m} variant="neutral">{m}</Badge>
                    ))}
                    {prof.allowedNav.length > 5 && <Badge variant="neutral">+{prof.allowedNav.length - 5} more</Badge>}
                  </div>
                </div>

                <button
                  type="button"
                  className={`btn btn-sm ${isActive ? '' : 'btn-primary'}`}
                  onClick={() => openPreview(key)}
                >
                  <Eye size={14} /> {isActive ? 'Open Active Dashboard' : `Preview ${prof.shortLabel}`}
                </button>
              </div>
            );
          })}

          {/* Provisional Operator Preview card — explicitly marked */}
          <div
            className={`card ${roleKey === 'OPERATOR_PREVIEW' ? 'kpi-active' : ''}`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              borderStyle: 'dashed',
              borderColor: roleKey === 'OPERATOR_PREVIEW' ? 'var(--primary)' : 'var(--gold-accent)',
              padding: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <LayoutDashboard size={15} style={{ color: 'var(--gold-accent)' }} />
                  {ROLE_PROFILES.OPERATOR_PREVIEW.shortLabel}
                </h3>
                <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  <PendingTag label="PROVISIONAL / PENDING APPROVAL" />
                  <Badge variant="neutral">NOT A PERMANENT ROLE</Badge>
                </div>
              </div>
              {roleKey === 'OPERATOR_PREVIEW' && <Badge variant="success">ACTIVE</Badge>}
            </div>

            <div className="scope-chip" style={{ alignSelf: 'flex-start', fontSize: 11 }}>
              <ShieldCheck size={12} /> {ROLE_PROFILES.OPERATOR_PREVIEW.scopeBadge}
            </div>

            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', flex: 1 }}>
              {ROLE_PROFILES.OPERATOR_PREVIEW.description}
            </p>

            <div style={{ fontSize: 11.5, color: 'var(--text-soft)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Lock size={12} /> Excluded from /login; hides /admin, /users, /settings, /audit-logs, /loans-banks.
            </div>

            <button
              type="button"
              className={`btn btn-sm ${roleKey === 'OPERATOR_PREVIEW' ? '' : 'btn-primary'}`}
              onClick={() => openPreview('OPERATOR_PREVIEW')}
            >
              <Eye size={14} /> {roleKey === 'OPERATOR_PREVIEW' ? 'Open Active Provisional Layout' : 'Preview Provisional Layout'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
