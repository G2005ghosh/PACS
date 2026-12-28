import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, ShieldCheck, ArrowLeft, LayoutDashboard } from 'lucide-react';
import { useApp } from '../../AppContext';
import { ROLE_PROFILES } from '../../data/demoData';
import { RoleKey } from '../../types';
import { Badge, Notice, PageHeader, PendingTag } from '../../components/UI';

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
        subtitle="Central Administrator tool to inspect all seven SRS role dashboards, menus, KPIs & scopes"
        actions={
          roleKey !== 'CENTRAL_ADMIN' ? (
            <button className="btn btn-primary btn-sm" onClick={() => openPreview('CENTRAL_ADMIN')}>
              <ArrowLeft size={14} /> Return to Central Admin
            </button>
          ) : undefined
        }
      />

      <Notice variant="warning">
        <strong>Preview Mode Notice:</strong> Opening a dashboard preview lets the Central Administrator inspect layouts and menu structures only. It does <strong>not</strong> impersonate a real user, bypass production authorization, or alter the underlying account&apos;s privileges.
      </Notice>

      <div className="grid-3">
        {SRS_ROLE_KEYS.map((key) => {
          const prof = ROLE_PROFILES[key];
          const isActive = roleKey === key;
          return (
            <div key={key} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: isActive ? 'var(--emerald)' : undefined }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <LayoutDashboard size={15} style={{ color: 'var(--emerald)' }} />
                    {prof.shortLabel}
                  </h3>
                  <div style={{ fontSize: 11.5, color: 'var(--text-soft)', marginTop: 2 }}><code>{key}</code></div>
                </div>
                {isActive && <Badge variant="success">ACTIVE</Badge>}
              </div>

              <div className="scope-chip" style={{ alignSelf: 'flex-start', fontSize: 11 }}>
                <ShieldCheck size={12} /> {prof.scopeBadge}
              </div>

              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', flex: 1 }}>{prof.description}</p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-soft)', width: '100%' }}>
                  Allowed menu modules ({prof.allowedNav.length}):
                </span>
                {prof.allowedNav.slice(0, 5).map((m) => (
                  <Badge key={m} variant="neutral">{m}</Badge>
                ))}
                {prof.allowedNav.length > 5 && <Badge variant="neutral">+{prof.allowedNav.length - 5} more</Badge>}
              </div>

              <button
                className={`btn btn-sm ${isActive ? '' : 'btn-primary'}`}
                onClick={() => openPreview(key)}
              >
                <Eye size={14} /> {isActive ? 'Open Active Dashboard' : `Preview ${prof.shortLabel}`}
              </button>
            </div>
          );
        })}

        {/* Provisional Operator Preview card — explicitly marked */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderStyle: 'dashed' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <h3 className="card-title">{ROLE_PROFILES.OPERATOR_PREVIEW.shortLabel}</h3>
              <PendingTag label="NOT A PERMANENT ROLE" />
            </div>
          </div>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', flex: 1 }}>
            {ROLE_PROFILES.OPERATOR_PREVIEW.description}
          </p>
          <button className="btn btn-sm" onClick={() => openPreview('OPERATOR_PREVIEW')}>
            <Eye size={14} /> Preview Provisional Layout
          </button>
        </div>
      </div>
    </>
  );
};
