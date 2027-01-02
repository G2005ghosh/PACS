import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Upload,
  MessageSquareWarning,
  CheckSquare,
  Bell,
  BarChart3,
  CalendarCheck,
  GitCompareArrows,
  Landmark,
  Package,
  FolderKanban,
  Settings,
  ScrollText,
  Menu,
  ChevronLeft,
  Shield,
  SlidersHorizontal,
  LogOut,
  ShieldCheck,
  Moon,
  Sun,
  WifiOff,
  UserCheck,
  ChevronDown,
  KeyRound,
  Search,
  X,
  Calendar,
  Clock,
  RefreshCw,
  Eye,
  ArrowLeft,
} from 'lucide-react';
import { useApp } from '../AppContext';
import { NavKey } from '../types';
import { OFFICIAL_ROLE_NAMES } from '../constants/roles';
import { BackendStatusBar, Badge, Breadcrumbs, Notice } from '../components/UI';
import { createNetworkOfflineError } from '../utils/errorHandler';
import { canAccessNav, isScopeEmpty } from '../utils/rbac';

interface NavGroupConfig {
  id: string;
  label: string;
  items: {
    key: NavKey;
    label: string;
    to: string;
    matchPaths?: string[];
    icon: React.ReactNode;
  }[];
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { key: 'dashboard', label: 'Dashboard', to: '/dashboard', icon: <LayoutDashboard size={17} /> },
    ],
  },
  {
    id: 'operations',
    label: 'Operations & Workflow',
    items: [
      { key: 'uploads', label: 'Data Upload & Mgmt', to: '/uploads', icon: <Upload size={17} /> },
      { key: 'uploads', label: 'Data Review & Import', to: '/data-review', icon: <CheckSquare size={17} /> },
      { key: 'complaints', label: 'Complaint Management', to: '/complaints', icon: <MessageSquareWarning size={17} /> },
      { key: 'solutions', label: 'Solution Management', to: '/solutions', icon: <CheckSquare size={17} /> },
      { key: 'files', label: 'File Movement', to: '/files', icon: <FolderKanban size={17} /> },
    ],
  },
  {
    id: 'monitoring',
    label: 'Monitoring & Finance',
    items: [
      { key: 'attendance', label: 'Daily Attendance', to: '/attendance', icon: <CalendarCheck size={17} /> },
      { key: 'pacs-bank-status', label: 'PACS & Bank Status', to: '/pacs-bank-status', icon: <GitCompareArrows size={17} /> },
      {
        key: 'loans-banks',
        label: 'Loan Type & Bank Accts',
        to: '/loan-types',
        matchPaths: ['/loan-types', '/bank-accounts'],
        icon: <Landmark size={17} />,
      },
      { key: 'assets', label: 'Asset Inventory', to: '/assets', icon: <Package size={17} /> },
    ],
  },
  {
    id: 'insights',
    label: 'Insights & Alerts',
    items: [
      { key: 'reports', label: 'Reports & Analytics', to: '/reports', icon: <BarChart3 size={17} /> },
      { key: 'notifications', label: 'Notifications', to: '/notifications', icon: <Bell size={17} /> },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      { key: 'users', label: 'User Management', to: '/users', icon: <Users size={17} /> },
      { key: 'settings', label: 'Settings & Masters', to: '/settings', icon: <Settings size={17} /> },
      { key: 'audit-logs', label: 'Audit Logs', to: '/audit-logs', icon: <ScrollText size={17} /> },
    ],
  },
];

const EXTRA_BREADCRUMBS: Record<string, { group: string; groupTo?: string; label: string }> = {
  '/data-review': { group: 'Operations & Workflow', groupTo: '/uploads', label: 'Data Review & Import' },
  '/bank-accounts': { group: 'Monitoring & Finance', groupTo: '/loan-types', label: 'Bank Accounts' },
  '/admin': { group: 'Central Governance', groupTo: '/admin', label: 'Admin Control Center' },
  '/role-preview': { group: 'Central Governance', groupTo: '/role-preview', label: 'Role Dashboard Preview' },
  '/profile/security': { group: 'Account', label: 'Profile & Session Security' },
  '/403': { group: 'System State', label: '403 Access Denied' },
  '/states/403': { group: 'System State', label: '403 Access Denied' },
  '/404': { group: 'System State', label: '404 Not Found' },
  '/states/404': { group: 'System State', label: '404 Not Found' },
  '/500': { group: 'System State', label: '500 Server Error' },
  '/states/500': { group: 'System State', label: '500 Server Error' },
  '/conflict': { group: 'System State', label: '409 Version Conflict' },
  '/states/conflict': { group: 'System State', label: '409 Version Conflict' },
  '/locked': { group: 'System State', label: '423 Locked / Scan Pending' },
  '/states/locked': { group: 'System State', label: '423 Locked / Scan Pending' },
  '/network-error': { group: 'System State', label: 'Offline / Network Error' },
  '/states/network-error': { group: 'System State', label: 'Offline / Network Error' },
};

interface SearchHit {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  to: string;
  badge?: string;
}

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    session,
    isCentralAdmin,
    backendHealth,
    refreshBackendHealth,
    logoutWithBackend,
    roleKey,
    role,
    effectiveScope,
    previewRoleKey,
    setPreviewRoleKey,
    sessionTimeoutMinutes,
    reportingPeriod,
    toasts,
    isDark,
    toggleTheme,
    devToolsEnabled,
    setActiveError,
    clearActiveError,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const toolsRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const initials = (session?.fullName ?? role.shortLabel)
    .split(/[\s/()]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        setToolsOpen(false);
        setProfileOpen(false);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    setProfileOpen(false);
    setToolsOpen(false);
    setSearchOpen(false);
  }, [location.pathname, location.hash, location.search]);

  const breadcrumbItems = useMemo(() => {
    const path = location.pathname;
    for (const grp of NAV_GROUPS) {
      const hit = grp.items.find(
        (it) => it.to === path || (it.matchPaths && it.matchPaths.includes(path)),
      );
      if (hit) {
        if (hit.to === '/dashboard') {
          return [{ label: 'BFMS PACS', to: '/dashboard' }, { label: 'Dashboard' }];
        }
        return [
          { label: 'BFMS PACS', to: '/dashboard' },
          { label: grp.label },
          { label: hit.label },
        ];
      }
    }
    const extra = EXTRA_BREADCRUMBS[path];
    if (extra) {
      return [
        { label: 'BFMS PACS', to: '/dashboard' },
        { label: extra.group, to: extra.groupTo },
        { label: extra.label },
      ];
    }
    return [{ label: 'BFMS PACS', to: '/dashboard' }, { label: 'Page' }];
  }, [location.pathname]);

  // Scoped module navigation search (strictly filtered via canAccessNav & effectiveScope)
  const scopedSearchHits = useMemo((): SearchHit[] => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || isScopeEmpty(effectiveScope)) return [];

    const hits: SearchHit[] = [];

    for (const group of NAV_GROUPS) {
      for (const item of group.items) {
        if (!canAccessNav(role, item.key, effectiveScope)) continue;
        if (`${item.label} ${group.label}`.toLowerCase().includes(q)) {
          hits.push({
            id: `nav-${item.key}`,
            group: 'Modules',
            title: item.label,
            subtitle: group.label,
            to: item.to,
            badge: 'NAV',
          });
        }
      }
    }

    if (isCentralAdmin && roleKey === 'CENTRAL_ADMIN') {
      if ('admin control center central governance'.includes(q)) {
        hits.push({
          id: 'nav-admin',
          group: 'Modules',
          title: 'Admin Control Center',
          subtitle: 'Central Governance',
          to: '/admin',
          badge: 'NAV',
        });
      }
    }

    return hits.slice(0, 10);
  }, [effectiveScope, isCentralAdmin, role, roleKey, searchQuery]);

  const groupedHits = useMemo(() => {
    const groups: Record<string, SearchHit[]> = {};
    for (const hit of scopedSearchHits) {
      if (!groups[hit.group]) groups[hit.group] = [];
      groups[hit.group].push(hit);
    }
    return Object.entries(groups);
  }, [scopedSearchHits]);

  const goState = (path: string) => {
    setToolsOpen(false);
    clearActiveError();
    navigate(path);
  };

  return (
    <>
      <BackendStatusBar
        health={backendHealth}
        isAuthenticated={Boolean(session)}
        loginId={session?.loginId}
        roleLabel={role.shortLabel}
        rightSlot={
          <button
            type="button"
            className="btn btn-sm"
            style={{ minHeight: 24, padding: '2px 8px', fontSize: 11 }}
            onClick={() => void refreshBackendHealth()}
            title="Refresh backend readiness (/api/v1/health/ready)"
          >
            <RefreshCw size={11} /> Refresh Status
          </button>
        }
      />

      <div className="app-shell">
        {mobileOpen && (
          <div className="drawer-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />
        )}

        <aside
          className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
          aria-label="Primary Sidebar"
        >
          <div className="sidebar-brand">
            <div className="brand-mark">BP</div>
            <div className="brand-text">
              <div className="brand-title">BFMS PACS</div>
              <div className="brand-sub">Cooperative Admin Portal</div>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Main navigation">
            {NAV_GROUPS.map((group) => {
              const allowedItems = group.items.filter((item) =>
                canAccessNav(role, item.key, effectiveScope),
              );
              if (allowedItems.length === 0) return null;
              return (
                <div key={group.id} className="nav-group">
                  <div className="nav-group-label">{group.label}</div>
                  {allowedItems.map((item) => {
                    const isCustomActive =
                      item.matchPaths ? item.matchPaths.includes(location.pathname) : false;
                    return (
                      <NavLink
                        key={item.key}
                        to={item.to}
                        className={({ isActive }) => `nav-item ${isActive || isCustomActive ? 'active' : ''}`}
                        onClick={() => setMobileOpen(false)}
                        data-tooltip={collapsed ? item.label : undefined}
                        aria-label={item.label}
                      >
                        {item.icon}
                        <span className="nav-label">{item.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              );
            })}

            {isCentralAdmin && (
              <div className="nav-group">
                <div className="nav-group-label">Central Governance</div>
                <NavLink
                  to="/admin"
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={() => setMobileOpen(false)}
                  data-tooltip={collapsed ? 'Admin Control Center' : undefined}
                  aria-label="Admin Control Center"
                >
                  <ShieldCheck size={17} />
                  <span className="nav-label">Admin Control Center</span>
                </NavLink>
                <NavLink
                  to="/role-preview"
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={() => setMobileOpen(false)}
                  data-tooltip={collapsed ? 'Role Dashboard Preview' : undefined}
                  aria-label="Role Dashboard Preview"
                >
                  <Eye size={17} />
                  <span className="nav-label">Role Dashboard Preview</span>
                </NavLink>
              </div>
            )}
          </nav>

          <div className="sidebar-footer">
            <div className="sidebar-footer-text">
              <div style={{ fontWeight: 600, color: 'var(--sidebar-text)' }}>BFMS PACS Portal</div>
              <div style={{ marginTop: 2 }}>Role-Scoped Navigation</div>
            </div>
          </div>
        </aside>

        <div className="main-area">
          <header className="topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="icon-btn mobile-only"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu size={18} />
              </button>
              <button
                type="button"
                className="icon-btn desktop-only"
                onClick={() => setCollapsed((c) => !c)}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {collapsed ? <Menu size={17} /> : <ChevronLeft size={17} />}
              </button>

              <Breadcrumbs items={breadcrumbItems} />

              <span className="scope-chip" title="Backend-assigned organizational scope">
                <Shield size={13} />
                <span>{role.scopeBadge}</span>
              </span>
              <span className="header-meta-pill hide-compact" title="Active Reporting Period">
                <Calendar size={12} aria-hidden="true" />
                <span>{reportingPeriod}</span>
              </span>
              <span className="header-meta-pill hide-compact" title="Session Inactivity Timeout">
                <Clock size={12} aria-hidden="true" />
                <span>Session: {sessionTimeoutMinutes}m</span>
              </span>
            </div>

            <div className="topbar-right">
              <div className="header-search-wrap" ref={searchRef}>
                <div className="header-search-input-row">
                  <Search size={14} className="header-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="header-search-input"
                    placeholder="Jump to module..."
                    aria-label="Module navigation search"
                    value={searchQuery}
                    onFocus={() => setSearchOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSearchOpen(true);
                    }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="header-search-clear"
                      aria-label="Clear module search"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchOpen(false);
                      }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {searchOpen && searchQuery.trim() !== '' && (
                  <div className="header-search-popover" role="region" aria-label="Module search results">
                    {groupedHits.length === 0 ? (
                      <div className="header-search-empty">
                        No permitted modules match &ldquo;{searchQuery.trim()}&rdquo; within your active scope.
                      </div>
                    ) : (
                      groupedHits.map(([grp, items]) => (
                        <div key={grp}>
                          <div className="header-search-group-label">{grp}</div>
                          {items.map((hit) => (
                            <button
                              key={hit.id}
                              type="button"
                              className="header-search-hit"
                              onClick={() => {
                                setSearchOpen(false);
                                setSearchQuery('');
                                navigate(hit.to);
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {hit.title}
                                </div>
                                <div style={{ fontSize: 11, color: 'var(--text-soft)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {hit.subtitle}
                                </div>
                              </div>
                              {hit.badge && <Badge variant="neutral">{hit.badge}</Badge>}
                            </button>
                          ))}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="icon-btn theme-toggle"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              >
                {isDark ? <Sun size={17} /> : <Moon size={17} />}
              </button>

              {devToolsEnabled && (
                <div className="dev-tools-wrap" ref={toolsRef}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setToolsOpen((o) => !o)}
                    aria-expanded={toolsOpen}
                    aria-label="Developer state diagnostics"
                  >
                    <SlidersHorizontal size={14} />
                    <span>Dev Diagnostics</span>
                  </button>

                  {toolsOpen && (
                    <div className="dev-popover" role="region" aria-label="Developer error state diagnostics">
                      <div className="dev-popover-title">
                        <span>ERROR PAGE DIAGNOSTICS</span>
                        <Badge variant="pending">DEV ONLY</Badge>
                      </div>
                      <div className="dev-state-grid">
                        <button type="button" className="btn btn-sm" onClick={() => goState('/403')}>
                          403 Denied
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => goState('/404')}>
                          404 Missing
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => goState('/500')}>
                          500 Error
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => goState('/conflict')}>
                          409 Conflict
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => goState('/locked')}>
                          423 Locked
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setToolsOpen(false);
                            setActiveError(createNetworkOfflineError(location.pathname));
                            navigate('/network-error');
                          }}
                        >
                          <WifiOff size={13} /> Offline (0)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                className="icon-btn"
                onClick={() => navigate('/notifications')}
                aria-label="Notifications"
                title="Notifications"
              >
                <Bell size={17} />
              </button>

              <div className="profile-menu-wrap" ref={profileRef}>
                <button
                  type="button"
                  className="profile-chip"
                  onClick={() => {
                    setToolsOpen(false);
                    setProfileOpen((o) => !o);
                  }}
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                  aria-label="Profile and session security menu"
                  title="Profile & Security Menu"
                >
                  <span className="profile-avatar">{initials || 'U'}</span>
                  <span className="profile-meta">
                    <span className="profile-name">
                      {session?.fullName ?? 'Authenticated User'}
                    </span>
                    <span className="profile-role">
                      {session?.roleKey ?? role.shortLabel}
                    </span>
                  </span>
                  <ChevronDown size={14} style={{ color: 'var(--text-soft)', flexShrink: 0 }} aria-hidden="true" />
                </button>

                {profileOpen && (
                  <div className="profile-dropdown" role="menu" aria-label="Account and session menu">
                    <div className="profile-dropdown-header">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>
                          {session?.fullName ?? 'Authenticated User'}
                        </strong>
                        <Badge variant="info">{role.shortLabel}</Badge>
                      </div>
                      <div className="profile-dropdown-scope">
                        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-soft)', marginBottom: 2 }}>
                          Assigned Organizational Scope
                        </div>
                        <span>{role.scopeBadge}</span>
                      </div>
                    </div>

                    <div className="profile-dropdown-actions">
                      <button
                        type="button"
                        role="menuitem"
                        className="profile-dropdown-item"
                        onClick={() => {
                          setProfileOpen(false);
                          navigate('/profile/security');
                        }}
                      >
                        <ShieldCheck size={15} />
                        <span>Profile &amp; Session Security</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="profile-dropdown-item"
                        onClick={() => {
                          setProfileOpen(false);
                          navigate('/profile/security#change-password');
                        }}
                      >
                        <KeyRound size={15} />
                        <span>Change Password</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="profile-dropdown-item danger"
                        onClick={() => {
                          setProfileOpen(false);
                          void logoutWithBackend(false, 'Signed out successfully.').then(() => {
                            navigate('/login?reason=logout');
                          });
                        }}
                      >
                        <LogOut size={15} />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  void logoutWithBackend(false, 'Signed out successfully.').then(() => {
                    navigate('/login?reason=logout');
                  });
                }}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={16} />
              </button>
            </div>
          </header>

          <main className="page-content">
            {isCentralAdmin && previewRoleKey && (
              <div style={{ marginBottom: 14 }}>
                <Notice variant="warning">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <span>
                      <strong>VISUAL-ONLY LAYOUT PREVIEW:</strong> Viewing{' '}
                      <code>{previewRoleKey}</code> ({OFFICIAL_ROLE_NAMES[previewRoleKey]}) dashboard template.
                      Your real authenticated identity remains <strong>{session?.loginId}</strong> (<code>CENTRAL_ADMIN</code>). Privileged actions are disabled in preview.
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setPreviewRoleKey(null);
                        navigate('/dashboard');
                      }}
                    >
                      <ArrowLeft size={13} /> Return to Central Admin
                    </button>
                  </div>
                </Notice>
              </div>
            )}
            <div
              key={location.pathname}
              className="page-transition"
              style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
            >
              {children}
            </div>
          </main>
        </div>
      </div>

      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <UserCheck size={15} style={{ flexShrink: 0, color: 'var(--gold-accent)' }} />
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
