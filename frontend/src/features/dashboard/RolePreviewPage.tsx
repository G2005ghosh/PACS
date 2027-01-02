import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, LayoutDashboard, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../../AppContext';
import { OFFICIAL_ROLES, ROLE_PROFILES } from '../../constants/roles';
import type { RoleKey } from '../../types';
import { Badge, Notice, PageHeader } from '../../components/UI';

export const RolePreviewPage: React.FC = () => {
  const { session, isCentralAdmin, previewRoleKey, setPreviewRoleKey, notify } = useApp();
  const navigate = useNavigate();

  const activePreview = previewRoleKey ?? 'CENTRAL_ADMIN';

  const openPreview = (target: RoleKey) => {
    if (!isCentralAdmin || session?.roleKey !== 'CENTRAL_ADMIN') return;
    setPreviewRoleKey(target === 'CENTRAL_ADMIN' ? null : target);
    notify(
      target === 'CENTRAL_ADMIN'
        ? 'Returned to live Central Administrator Dashboard.'
        : `Opened visual-only preview for ${ROLE_PROFILES[target].shortLabel}. Identity remains CENTRAL_ADMIN.`,
    );
    navigate('/dashboard');
  };

  return (
    <>
      <PageHeader
        title="Role Dashboard Preview"
        subtitle="Central Administrator visual-only workspace to inspect all 7 official SRS role dashboard layouts"
        actions={
          <div className="quick-actions">
            <Badge variant="info">CENTRAL_ADMIN ONLY</Badge>
            {previewRoleKey && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openPreview('CENTRAL_ADMIN')}
              >
                <ArrowLeft size={14} /> Return to Central Admin
              </button>
            )}
          </div>
        }
      />

      <Notice variant="warning">
        <strong>Visual-Only Preview Mode:</strong> Selecting a role opens its dashboard layout template strictly for UI inspection. It does <strong>not</strong> impersonate another user, alter your authenticated identity (<code>{session?.loginId}</code> · <code>CENTRAL_ADMIN</code>), change backend permissions, bypass RBAC/data scopes, or fetch protected data under a fake identity. Privileged actions are disabled while previewing.
      </Notice>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Official SRS Role Dashboard Templates</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              All 7 approved SRS roles (FR-001–FR-086). No provisional or unapproved roles are included.
            </div>
          </div>
          <Badge variant="success">7 OFFICIAL ROLES</Badge>
        </div>

        <div className="grid-3">
          {OFFICIAL_ROLES.map((key) => {
            const prof = ROLE_PROFILES[key];
            const isActive = activePreview === key;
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
                  {isActive ? (
                    <Badge variant="success">{key === 'CENTRAL_ADMIN' ? 'LIVE ACTIVE' : 'PREVIEWING'}</Badge>
                  ) : (
                    <Badge variant="info">OFFICIAL SRS</Badge>
                  )}
                </div>

                <div className="scope-chip" style={{ alignSelf: 'flex-start', fontSize: 11 }}>
                  <ShieldCheck size={12} /> {prof.scopeBadge}
                </div>

                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', flex: 1 }}>
                  {prof.description}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-soft)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Allowed modules ({prof.allowedNav.length})</span>
                    <span>Permissions: <strong>{prof.permissions.length}</strong></span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {prof.allowedNav.slice(0, 5).map((m) => (
                      <Badge key={m} variant="neutral">{m}</Badge>
                    ))}
                    {prof.allowedNav.length > 5 && (
                      <Badge variant="neutral">+{prof.allowedNav.length - 5} more</Badge>
                    )}
                  </div>
                </div>

                <div style={{ fontSize: 11, color: 'var(--text-soft)', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Lock size={11} />
                  <span>
                    {key === 'CENTRAL_ADMIN'
                      ? 'Your live authenticated workspace.'
                      : 'Read-only layout preview; mutations disabled.'}
                  </span>
                </div>

                <button
                  type="button"
                  className={`btn btn-sm ${isActive ? '' : 'btn-primary'}`}
                  onClick={() => openPreview(key)}
                >
                  <Eye size={14} />{' '}
                  {key === 'CENTRAL_ADMIN'
                    ? 'Open Live Central Admin'
                    : isActive
                      ? 'View Active Preview'
                      : `Preview ${prof.shortLabel}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};
