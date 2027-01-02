import React, { useCallback, useEffect, useState } from 'react';
import { Building2, RefreshCw, Settings, Shield } from 'lucide-react';
import { useApp } from '../../AppContext';
import { ApiClientError } from '../../services/apiClient';
import { rbacApi, type BackendPermissionDto, type BackendRoleDto } from '../../services/rbacApi';
import {
  Badge,
  EmptyState,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  SkeletonBlock,
  statusVariant,
} from '../../components/UI';
import { MastersTab } from './MastersTab';

export const SettingsPage: React.FC = () => {
  const {
    isCentralAdmin,
    sessionTimeoutMinutes,
    setSessionTimeoutMinutes,
    reportingPeriod,
    setReportingPeriod,
    notify,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'PREFERENCES' | 'MASTERS' | 'RBAC'>('PREFERENCES');
  const [roles, setRoles] = useState<BackendRoleDto[]>([]);
  const [permissions, setPermissions] = useState<BackendPermissionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [timeoutInput, setTimeoutInput] = useState(String(sessionTimeoutMinutes));
  const [periodInput, setPeriodInput] = useState(reportingPeriod);

  const loadRbacCatalog = useCallback(async () => {
    if (!isCentralAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [rolesRes, permsRes] = await Promise.all([
        rbacApi.listRoles({ page: 1, limit: 50 }),
        rbacApi.listPermissions(),
      ]);
      setRoles(rolesRes.roles);
      setPermissions(permsRes);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load roles and permissions from backend.',
      );
    } finally {
      setLoading(false);
    }
  }, [isCentralAdmin]);

  useEffect(() => {
    void loadRbacCatalog();
  }, [loadRbacCatalog]);

  const handleSavePrefs = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTimeout = Number(timeoutInput);
    if (!Number.isFinite(parsedTimeout) || parsedTimeout < 1 || parsedTimeout > 240) {
      notify('Session timeout must be between 1 and 240 minutes.');
      return;
    }
    const cleanPeriod = periodInput.trim();
    if (!cleanPeriod) {
      notify('Reporting period cannot be empty.');
      return;
    }
    setSessionTimeoutMinutes(Math.round(parsedTimeout));
    setReportingPeriod(cleanPeriod);
    notify('Local display preferences updated.');
  };

  return (
    <div>
      <PageHeader
        title="Settings, Master Registries & RBAC Matrix"
        subtitle="FR-076, FR-082, FR-084, FR-086 · Live session timeout, reporting period, organizational masters & RBAC catalog"
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status={isCentralAdmin ? 'LIVE' : 'API PENDING'} />
            {isCentralAdmin && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void loadRbacCatalog()}
                disabled={loading}
              >
                <RefreshCw size={14} /> Refresh Catalog
              </button>
            )}
          </div>
        }
      />

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'PREFERENCES' ? 'btn-primary' : ''}`}
          onClick={() => setActiveTab('PREFERENCES')}
        >
          <Settings size={14} /> Preferences
        </button>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'MASTERS' ? 'btn-primary' : ''}`}
          onClick={() => setActiveTab('MASTERS')}
        >
          <Building2 size={14} /> Master Registries
        </button>
        {isCentralAdmin && (
          <button
            type="button"
            className={`btn btn-sm ${activeTab === 'RBAC' ? 'btn-primary' : ''}`}
            onClick={() => setActiveTab('RBAC')}
          >
            <Shield size={14} /> Roles &amp; Permissions Matrix (Live)
          </button>
        )}
      </div>

      {errorMsg && (
        <div style={{ marginBottom: 16 }}>
          <Notice variant="danger">{errorMsg}</Notice>
        </div>
      )}

      {activeTab === 'PREFERENCES' && (
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Settings size={16} />
              <h3 className="card-title">Client Display Preferences</h3>
            </div>
            <Badge variant="neutral">LOCAL</Badge>
          </div>
          <form onSubmit={handleSavePrefs} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 460 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Inactivity Session Timeout (minutes, 1–240)</span>
              <input
                className="input"
                type="number"
                min={1}
                max={240}
                value={timeoutInput}
                onChange={(e) => setTimeoutInput(e.target.value)}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Active Reporting Period Label</span>
              <input
                className="input"
                type="text"
                value={periodInput}
                onChange={(e) => setPeriodInput(e.target.value)}
              />
            </label>
            <div>
              <button type="submit" className="btn btn-primary btn-sm">
                Save Preferences
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'MASTERS' && <MastersTab />}

      {activeTab === 'RBAC' && isCentralAdmin && (
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={16} />
              <h3 className="card-title">Live Roles &amp; Permissions Catalog</h3>
            </div>
            <Badge variant="success">
              {roles.length} Roles · {permissions.length} Permissions
            </Badge>
          </div>
          {loading ? (
            <SkeletonBlock rows={5} />
          ) : roles.length === 0 ? (
            <EmptyState title="No roles returned" description="Backend returned an empty role catalog." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Role Code</th>
                    <th>Display Name</th>
                    <th>Default Scope</th>
                    <th>Permission Count</th>
                    <th>System Role</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map((r) => (
                    <tr key={r.id}>
                      <td><code>{r.code}</code></td>
                      <td>{r.name}</td>
                      <td><Badge variant="info">{r.defaultScopeType}</Badge></td>
                      <td>{r.permissionCodes.length}</td>
                      <td>{r.isSystemRole ? 'Yes' : 'No'}</td>
                      <td>
                        <Badge variant={statusVariant(r.isActive ? 'ACTIVE' : 'INACTIVE')}>
                          {r.isActive ? 'ACTIVE' : 'INACTIVE'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
