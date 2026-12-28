import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, Upload, MessageSquareWarning, CheckSquare, Bell,
  BarChart3, CalendarCheck, GitCompareArrows, Landmark, Package, FolderKanban,
  Settings, ScrollText, Menu, ChevronLeft, Shield, SlidersHorizontal, LogIn, LogOut,
} from 'lucide-react';
import { useApp } from '../AppContext';
import { ROLE_PROFILES } from '../data/demoData';
import { NavKey, RoleKey } from '../types';

const NAV_ITEMS: { key: NavKey; label: string; to: string; icon: React.ReactNode }[] = [
  { key: 'dashboard', label: 'Dashboard', to: '/dashboard', icon: <LayoutDashboard size={17} /> },
  { key: 'users', label: 'User Management', to: '/users', icon: <Users size={17} /> },
  { key: 'uploads', label: 'Data Upload & Mgmt', to: '/uploads', icon: <Upload size={17} /> },
  { key: 'complaints', label: 'Complaint Management', to: '/complaints', icon: <MessageSquareWarning size={17} /> },
  { key: 'solutions', label: 'Solution Management', to: '/solutions', icon: <CheckSquare size={17} /> },
  { key: 'notifications', label: 'Notifications', to: '/notifications', icon: <Bell size={17} /> },
  { key: 'reports', label: 'Reports & Analytics', to: '/reports', icon: <BarChart3 size={17} /> },
  { key: 'attendance', label: 'Daily Attendance', to: '/attendance', icon: <CalendarCheck size={17} /> },
  { key: 'pacs-bank-status', label: 'PACS & Bank Status', to: '/pacs-bank-status', icon: <GitCompareArrows size={17} /> },
  { key: 'loans-banks', label: 'Loan Type & Bank Accts', to: '/loan-types', icon: <Landmark size={17} /> },
  { key: 'assets', label: 'Asset Inventory', to: '/assets', icon: <Package size={17} /> },
  { key: 'files', label: 'File Movement', to: '/files', icon: <FolderKanban size={17} /> },
  { key: 'settings', label: 'Settings & Masters', to: '/settings', icon: <Settings size={17} /> },
  { key: 'audit-logs', label: 'Audit Logs', to: '/audit-logs', icon: <ScrollText size={17} /> },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session, logoutDemo, roleKey, setRoleKey, role, unreadCount, toasts, notify } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const visibleNav = NAV_ITEMS.filter((item) => role.allowedNav.includes(item.key));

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
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleRoleSwitch = (nextRole: RoleKey) => {
    setRoleKey(nextRole);
    setToolsOpen(false);
    notify(`Demo preview switched to ${ROLE_PROFILES[nextRole].shortLabel} (not real auth).`);
    navigate('/dashboard');
  };

  const goState = (path: string) => {
    setToolsOpen(false);
    navigate(path);
  };

  return (
    <>
      <div className="demo-banner">
        <span>
          <span className="demo-banner-dot" aria-hidden="true" />
          REVIEW-ONLY PROTOTYPE · DEMO DATA — NOT LIVE GOVERNMENT DATA · No backend, DB or real auth connected
        </span>
        <span style={{ fontSize: 11, opacity: 0.85 }}>Use “Prototype Tools” in header to switch roles or preview error states</span>
      </div>

      <div className="app-shell">
        {mobileOpen && <div className="drawer-backdrop" onClick={() => setMobileOpen(false)} />}

        <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
          <div className="sidebar-brand">
            <div className="brand-mark">BP</div>
            <div className="brand-text">
              <div className="brand-title">BFMS PACS</div>
              <div className="brand-sub">Cooperative Admin Portal</div>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Main navigation">
            {visibleNav.map((item) => (
              <NavLink
                key={item.key}
                to={item.to}
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setMobileOpen(false)}
                title={item.label}
              >
                {item.icon}
                <span className="nav-label">{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="sidebar-footer">
            <div className="sidebar-footer-text">
              <div style={{ fontWeight: 600, color: '#cbd5e1' }}>BFMS PACS Prototype</div>
              <div style={{ marginTop: 2 }}>Review-Only · Role-Filtered Menu</div>
            </div>
          </div>
        </aside>

        <div className="main-area">
          <header className="topbar">
            <div className="topbar-left">
              <button
                className="icon-btn mobile-only"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu size={18} />
              </button>
              <button
                className="icon-btn desktop-only"
                onClick={() => setCollapsed((c) => !c)}
                aria-label="Toggle sidebar"
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {collapsed ? <Menu size={17} /> : <ChevronLeft size={17} />}
              </button>
              <span className="scope-chip" title="Active organizational scope (demo)">
                <Shield size={13} />
                <span>{role.scopeBadge}</span>
              </span>
            </div>

            <div className="topbar-right">
              {/* Collapsible Developer Prototype Tools Panel */}
              <div className="proto-tools-wrap" ref={toolsRef}>
                <button
                  className="btn btn-sm"
                  onClick={() => setToolsOpen((o) => !o)}
                  aria-expanded={toolsOpen}
                  aria-label="Prototype tools"
                >
                  <SlidersHorizontal size={14} />
                  <span>Prototype Tools</span>
                </button>

                {toolsOpen && (
                  <div className="proto-popover" role="region" aria-label="Developer prototype tools">
                    <div>
                      <div className="proto-popover-title">Dev Role Preview (Not Real Auth)</div>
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

                    <div>
                      <div className="proto-popover-title">Auth &amp; System State Previews</div>
                      <div className="proto-state-grid">
                        <button className="btn btn-sm" onClick={() => goState('/login')}><LogIn size={13} /> Login</button>
                        <button className="btn btn-sm" onClick={() => goState('/states/403')}>403 Denied</button>
                        <button className="btn btn-sm" onClick={() => goState('/states/404')}>404 Missing</button>
                        <button className="btn btn-sm" onClick={() => goState('/states/500')}>500 Error</button>
                        <button className="btn btn-sm" onClick={() => goState('/states/session-expired')}>Session Exp.</button>
                        <button className="btn btn-sm" onClick={() => goState('/states/conflict')}>409 / 423</button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <button
                className="icon-btn"
                onClick={() => navigate('/notifications')}
                aria-label="Notifications"
                title="Notifications"
              >
                <Bell size={17} />
                {unreadCount > 0 && <span className="notif-dot">{unreadCount}</span>}
              </button>

              <button
                className="profile-chip"
                onClick={() => navigate('/profile/security')}
                aria-label="Profile and session security"
                title="Profile & Security"
              >
                <span className="profile-avatar">{initials || 'DP'}</span>
                <span className="profile-meta">
                  <span className="profile-name">{session?.fullName ?? 'Demo User'}</span>
                  <span className="profile-role">{role.shortLabel}</span>
                </span>
              </button>

              <button
                className="icon-btn"
                onClick={() => { logoutDemo('Signed out of prototype demo session.'); navigate('/login?reason=logout'); }}
                aria-label="Sign out"
                title="Sign out (Demo)"
              >
                <LogOut size={16} />
              </button>
            </div>
          </header>

          <main className="page-content">
            <div key={location.pathname} className="page-transition" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {children}
            </div>
          </main>
        </div>
      </div>

      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
