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
  LogIn,
  LogOut,
  Eye,
  ArrowLeft,
  ShieldCheck,
  Moon,
  Sun,
  Bug,
  WifiOff,
  UserCheck,
  ChevronDown,
  KeyRound,
  ShieldAlert,
  Search,
  X,
  Calendar,
  Clock,
} from 'lucide-react';
import { useApp } from '../AppContext';
import { DEMO_PACS, ROLE_PROFILES } from '../data/demoData';
import { NavKey, RoleKey } from '../types';
import { Badge, Breadcrumbs } from '../components/UI';
import { createNetworkOfflineError, validateSafeReturnUrl } from '../utils/errorHandler';
import { canAccessNav, isScopeEmpty, normalizeOrgName } from '../utils/rbac';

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
  '/bank-accounts': { group: 'Monitoring & Finance', groupTo: '/loan-types', label: 'Bank Accounts' },
  '/admin': { group: 'Central Governance', groupTo: '/admin', label: 'Admin Control Center' },
  '/role-preview': { group: 'Central Governance', groupTo: '/admin', label: 'Role Dashboard Preview' },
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

const RenderCrashTrigger: React.FC = () => {
  throw new Error('Simulated developer render crash from Preview Tools');
};

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    session,
    isCentralAdmin,
    isPreviewingOtherRole,
    logoutDemo,
    expireSessionDemo,
    roleKey,
    setPreviewRole,
    role,
    effectiveScope,
    hasPerm,
    canAccessRecord,
    complaints,
    uploads,
    files,
    assets,
    pacsBank,
    users,
    sessionTimeoutMinutes,
    reportingPeriod,
    unreadCount,
    toasts,
    notify,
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
  const [triggerCrash, setTriggerCrash] = useState(false);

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

  // Global Scoped Search (Doc 03 §1): strictly filtered via BOTH canAccessNav AND canAccessRecord
  const scopedSearchHits = useMemo((): SearchHit[] => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || isScopeEmpty(effectiveScope)) return [];

    const hits: SearchHit[] = [];

    // 1. Permitted Navigation Modules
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
      if ('role dashboard preview'.includes(q)) {
        hits.push({
          id: 'nav-role-preview',
          group: 'Modules',
          title: 'Role Dashboard Preview',
          subtitle: 'Central Governance',
          to: '/role-preview',
          badge: 'NAV',
        });
      }
    }

    // Strict isolation for ECOURSE_USER / COURSE_ONLY: zero operational PACS/bank/complaint/asset/file hits
    if (roleKey === 'ECOURSE_USER' || effectiveScope.type === 'COURSE_ONLY') {
      return hits.slice(0, 10);
    }

    // 2. Complaints
    if (canAccessNav(role, 'complaints', effectiveScope)) {
      for (const c of complaints) {
        const allowed = canAccessRecord({
          module: 'complaints',
          district: c.district,
          society: c.society,
          pacs: c.pacs,
        });
        if (!allowed) continue;
        if (`${c.ref} ${c.title} ${c.category} ${c.district} ${c.pacs} ${c.status}`.toLowerCase().includes(q)) {
          hits.push({
            id: `cmp-${c.id}`,
            group: 'Complaints',
            title: `${c.ref} · ${c.title}`,
            subtitle: `${c.pacs} (${c.district})`,
            to: `/complaints?record=${encodeURIComponent(c.ref)}`,
            badge: c.status,
          });
        }
      }
    }

    // 3. Uploads
    if (canAccessNav(role, 'uploads', effectiveScope)) {
      for (const u of uploads) {
        const normJur = normalizeOrgName(u.jurisdiction);
        const pacsMatch = DEMO_PACS.find(
          (p) => normalizeOrgName(p.name) === normJur || normalizeOrgName(p.code) === normJur,
        );
        const allowed = canAccessRecord(
          pacsMatch
            ? {
                module: 'uploads',
                district: pacsMatch.district,
                society: pacsMatch.society,
                pacs: pacsMatch.name,
                jurisdiction: u.jurisdiction,
              }
            : {
                module: 'uploads',
                district: u.jurisdiction,
                jurisdiction: u.jurisdiction,
              },
        );
        if (!allowed) continue;
        if (`${u.ref} ${u.fileName} ${u.entityType} ${u.jurisdiction} ${u.status}`.toLowerCase().includes(q)) {
          hits.push({
            id: `upl-${u.id}`,
            group: 'Data Uploads',
            title: `${u.ref} · ${u.fileName}`,
            subtitle: `${u.jurisdiction} · ${u.entityType}`,
            to: '/uploads',
            badge: u.status,
          });
        }
      }
    }

    // 4. Files (PRM-01 Dual Scope)
    if (canAccessNav(role, 'files', effectiveScope)) {
      for (const f of files) {
        const normPacs = normalizeOrgName(f.originPacs);
        const pacsMatch = DEMO_PACS.find(
          (p) => normalizeOrgName(p.name) === normPacs || normalizeOrgName(p.code) === normPacs,
        );
        const allowed = canAccessRecord({
          module: 'files',
          originDistrict: f.originDistrict,
          originPacs: f.originPacs,
          society: pacsMatch?.society,
          currentHolder: f.currentHolder,
          currentDepartment: f.currentDepartment,
          movements: f.movements,
        });
        if (!allowed) continue;
        if (`${f.fileNumber} ${f.subject} ${f.originDistrict} ${f.originPacs} ${f.currentDepartment}`.toLowerCase().includes(q)) {
          hits.push({
            id: `file-${f.id}`,
            group: 'File Movement',
            title: `${f.fileNumber} · ${f.subject}`,
            subtitle: `${f.currentDepartment} (${f.originDistrict})`,
            to: `/files?record=${encodeURIComponent(f.fileNumber)}`,
            badge: f.status,
          });
        }
      }
    }

    // 5. Assets
    if (canAccessNav(role, 'assets', effectiveScope)) {
      for (const a of assets) {
        const allowed = canAccessRecord({
          module: 'assets',
          district: a.district,
          society: a.society,
          pacs: a.pacs,
        });
        if (!allowed) continue;
        if (`${a.assetId} ${a.name} ${a.category} ${a.district} ${a.pacs} ${a.status}`.toLowerCase().includes(q)) {
          hits.push({
            id: `ast-${a.id}`,
            group: 'Assets',
            title: `${a.assetId} · ${a.name}`,
            subtitle: `${a.pacs} (${a.district})`,
            to: `/assets?record=${encodeURIComponent(a.assetId)}`,
            badge: a.status,
          });
        }
      }
    }

    // 6. PACS & Bank Status (strictly exclude unmasked bank numbers)
    if (canAccessNav(role, 'pacs-bank-status', effectiveScope)) {
      for (const pb of pacsBank) {
        const allowed = canAccessRecord({
          module: 'pacs_bank_status',
          district: pb.district,
          society: pb.society,
          pacs: pb.pacsName,
          pacsCode: pb.pacsCode,
        });
        if (!allowed) continue;
        if (`${pb.pacsCode} ${pb.pacsName} ${pb.district} ${pb.society} ${pb.bankName} ${pb.result}`.toLowerCase().includes(q)) {
          hits.push({
            id: `pb-${pb.id}`,
            group: 'PACS & Bank Status',
            title: `${pb.pacsCode} · ${pb.pacsName}`,
            subtitle: `${pb.district} · ${pb.bankName}`,
            to: `/pacs-bank-status?record=${encodeURIComponent(pb.pacsCode)}`,
            badge: pb.result,
          });
        }
      }
    }

    // 7. Users
    if (canAccessNav(role, 'users', effectiveScope) && hasPerm('users:view')) {
      for (const u of users) {
        const allowed = canAccessRecord({
          module: 'users',
          district: u.district,
          society: u.society,
          pacs: u.pacs,
          department: u.department,
          loginId: u.loginId,
        });
        if (!allowed) continue;
        if (`${u.loginId} ${u.fullName} ${u.role} ${u.district} ${u.scopeLabel}`.toLowerCase().includes(q)) {
          hits.push({
            id: `usr-${u.id}`,
            group: 'Users',
            title: `${u.fullName} (${u.loginId})`,
            subtitle: `${u.role} · ${u.scopeLabel}`,
            to: `/users?record=${encodeURIComponent(u.loginId)}`,
            badge: u.status,
          });
        }
      }
    }

    return hits.slice(0, 12);
  }, [
    assets,
    canAccessRecord,
    complaints,
    effectiveScope,
    files,
    hasPerm,
    isCentralAdmin,
    pacsBank,
    role,
    roleKey,
    searchQuery,
    uploads,
    users,
  ]);

  const groupedHits = useMemo(() => {
    const groups: Record<string, SearchHit[]> = {};
    for (const hit of scopedSearchHits) {
      if (!groups[hit.group]) groups[hit.group] = [];
      groups[hit.group].push(hit);
    }
    return Object.entries(groups);
  }, [scopedSearchHits]);

  const handleRoleSwitch = (nextRole: RoleKey) => {
    if (!isCentralAdmin) return;
    setPreviewRole(nextRole);
    setToolsOpen(false);
    setProfileOpen(false);
    notify(`Read-only preview switched to ${ROLE_PROFILES[nextRole].shortLabel} (underlying role stays CENTRAL_ADMIN).`);
    navigate('/dashboard');
  };

  const goState = (path: string) => {
    setToolsOpen(false);
    clearActiveError();
    navigate(path);
  };

  const triggerSessionExpiredPreview = () => {
    setToolsOpen(false);
    const safeReturn = validateSafeReturnUrl(`${location.pathname}${location.search}`);
    expireSessionDemo(true);
    navigate(`/session-expired?returnUrl=${encodeURIComponent(safeReturn)}`);
  };

  const triggerOfflinePreview = () => {
    setToolsOpen(false);
    setActiveError(createNetworkOfflineError(location.pathname));
    navigate('/network-error');
  };

  const showToolsPopoverTrigger = isCentralAdmin || devToolsEnabled;

  return (
    <>
      <div className="demo-banner">
        <span>
          <span className="demo-banner-dot" aria-hidden="true" />
          REVIEW-ONLY PROTOTYPE · DEMO DATA — NOT LIVE GOVERNMENT DATA · No backend, DB or real auth connected
        </span>
        {isPreviewingOtherRole && (
          <button
            type="button"
            className="btn btn-sm"
            style={{ minHeight: 24, padding: '2px 9px', fontSize: 11.5 }}
            onClick={() => handleRoleSwitch('CENTRAL_ADMIN')}
          >
            <ArrowLeft size={12} /> Exit Preview → Central Admin
          </button>
        )}
      </div>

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
                        {item.key === 'notifications' && unreadCount > 0 && (
                          <span className="nav-badge" aria-label={`${unreadCount} unread notifications`}>
                            {unreadCount}
                          </span>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              );
            })}

            {/* Dedicated Admin Control Center & Role Preview — CENTRAL_ADMIN ONLY (hidden during previews including OPERATOR_PREVIEW) */}
            {isCentralAdmin && roleKey === 'CENTRAL_ADMIN' && (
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
              <div style={{ fontWeight: 600, color: 'var(--sidebar-text)' }}>BFMS PACS Prototype</div>
              <div style={{ marginTop: 2 }}>Review-Only · Role-Filtered Menu</div>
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

              <span className="scope-chip" title="Active organizational scope (demo)">
                <Shield size={13} />
                <span>{role.scopeBadge}</span>
              </span>
              <span className="header-meta-pill hide-compact" title="Active Reporting Period (FR-084)">
                <Calendar size={12} aria-hidden="true" />
                <span>{reportingPeriod}</span>
              </span>
              <span className="header-meta-pill hide-compact" title="Configured Session Inactivity Timeout">
                <Clock size={12} aria-hidden="true" />
                <span>Session: {sessionTimeoutMinutes}m</span>
              </span>
              {isPreviewingOtherRole && (
                <span className="badge warning">PREVIEW MODE: {role.shortLabel}</span>
              )}
              {roleKey === 'OPERATOR_PREVIEW' && (
                <span className="badge pending">PROVISIONAL / PENDING APPROVAL</span>
              )}
            </div>

            <div className="topbar-right">
              {/* Global Scoped Search (Doc 03 §1) */}
              <div className="header-search-wrap" ref={searchRef}>
                <div className="header-search-input-row">
                  <Search size={14} className="header-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="header-search-input"
                    placeholder="Scoped search (modules, IDs...)"
                    aria-label="Global scoped search"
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
                      aria-label="Clear global search"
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
                  <div className="header-search-popover" role="region" aria-label="Scoped search results">
                    {groupedHits.length === 0 ? (
                      <div className="header-search-empty">
                        No permitted records or modules match &ldquo;{searchQuery.trim()}&rdquo; within your active scope.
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

              {showToolsPopoverTrigger && (
                <div className="proto-tools-wrap" ref={toolsRef}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setToolsOpen((o) => !o)}
                    aria-expanded={toolsOpen}
                    aria-label={devToolsEnabled ? 'Developer preview tools' : 'Preview tools'}
                  >
                    <SlidersHorizontal size={14} />
                    <span>{isCentralAdmin ? 'Preview Tools' : 'Dev Previews'}</span>
                  </button>

                  {toolsOpen && (
                    <div className="proto-popover" role="region" aria-label="Prototype and developer preview tools">
                      {isCentralAdmin && (
                        <div>
                          <div className="proto-popover-title">
                            <span>Central Admin Dashboard Preview</span>
                            <Badge variant="info">RBAC</Badge>
                          </div>
                          <select
                            id="role-select"
                            className="select"
                            style={{ width: '100%' }}
                            value={roleKey}
                            onChange={(e) => handleRoleSwitch(e.target.value as RoleKey)}
                          >
                            {(Object.keys(ROLE_PROFILES) as RoleKey[]).map((k) => (
                              <option key={k} value={k}>{ROLE_PROFILES[k].label}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      {devToolsEnabled && (
                        <div>
                          <div className="proto-popover-title">
                            <span>DEV STATE PREVIEWS</span>
                            <Badge variant="pending">DEV ONLY</Badge>
                          </div>
                          <div className="proto-state-grid">
                            <button type="button" className="btn btn-sm" onClick={() => goState('/login')}>
                              <LogIn size={13} /> Login
                            </button>
                            <button type="button" className="btn btn-sm" onClick={() => goState('/403')}>
                              403 Denied
                            </button>
                            <button type="button" className="btn btn-sm" onClick={() => goState('/404')}>
                              404 Missing
                            </button>
                            <button type="button" className="btn btn-sm" onClick={() => goState('/500')}>
                              500 Error
                            </button>
                            <button type="button" className="btn btn-sm" onClick={triggerSessionExpiredPreview}>
                              Session Exp.
                            </button>
                            <button type="button" className="btn btn-sm" onClick={() => goState('/conflict')}>
                              409 Conflict
                            </button>
                            <button type="button" className="btn btn-sm" onClick={() => goState('/locked')}>
                              423 Locked
                            </button>
                            <button type="button" className="btn btn-sm" onClick={triggerOfflinePreview}>
                              <WifiOff size={13} /> Offline (0)
                            </button>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            style={{ width: '100%', marginTop: 8 }}
                            onClick={() => {
                              setToolsOpen(false);
                              setTriggerCrash(true);
                            }}
                          >
                            <Bug size={13} /> Trigger 500 Render Crash
                          </button>
                        </div>
                      )}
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
                {unreadCount > 0 && <span className="notif-dot">{unreadCount}</span>}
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
                  <span className="profile-avatar">{initials || 'DP'}</span>
                  <span className="profile-meta">
                    <span className="profile-name">
                      {roleKey === 'OPERATOR_PREVIEW' ? 'Operator Preview (Demo)' : (session?.fullName ?? 'Demo User')}
                    </span>
                    <span className="profile-role">
                      {roleKey === 'OPERATOR_PREVIEW' ? 'PROVISIONAL / PENDING APPROVAL' : (session?.roleKey ?? role.shortLabel)}
                    </span>
                  </span>
                  <ChevronDown size={14} style={{ color: 'var(--text-soft)', flexShrink: 0 }} aria-hidden="true" />
                </button>

                {profileOpen && (
                  <div className="profile-dropdown" role="menu" aria-label="Account and session menu">
                    <div className="profile-dropdown-header">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>
                          {session?.fullName ?? 'Demo User'}
                        </strong>
                        <Badge variant="info">{role.shortLabel}</Badge>
                      </div>
                      {roleKey === 'OPERATOR_PREVIEW' && (
                        <div>
                          <Badge variant="pending">
                            <ShieldAlert size={11} /> [PROVISIONAL / PENDING APPROVAL]
                          </Badge>
                        </div>
                      )}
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
                        <span>Change Password (Preview)</span>
                      </button>
                      {isPreviewingOtherRole && (
                        <button
                          type="button"
                          role="menuitem"
                          className="profile-dropdown-item"
                          onClick={() => handleRoleSwitch('CENTRAL_ADMIN')}
                        >
                          <ArrowLeft size={15} />
                          <span>Exit Preview → Central Admin</span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        className="profile-dropdown-item danger"
                        onClick={() => {
                          setProfileOpen(false);
                          logoutDemo('Signed out of prototype demo session.');
                          navigate('/login?reason=logout');
                        }}
                      >
                        <LogOut size={15} />
                        <span>Sign Out (Demo)</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  logoutDemo('Signed out of prototype demo session.');
                  navigate('/login?reason=logout');
                }}
                aria-label="Sign out"
                title="Sign out (Demo)"
              >
                <LogOut size={16} />
              </button>
            </div>
          </header>

          <main className="page-content">
            {triggerCrash ? (
              <RenderCrashTrigger />
            ) : (
              <div
                key={location.pathname}
                className="page-transition"
                style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
              >
                {children}
              </div>
            )}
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
