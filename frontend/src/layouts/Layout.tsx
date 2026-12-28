import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, Upload, MessageSquareWarning, CheckSquare, Bell,
  BarChart3, CalendarCheck, GitCompareArrows, Landmark, Package, FolderKanban,
  Settings, ScrollText, Menu, ChevronLeft, Shield, LogOut,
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
  const { roleKey, setRoleKey, role, unreadCount, toasts, notify } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  const visibleNav = NAV_ITEMS.filter((item) => role.allowedNav.includes(item.key));

  const handleRoleSwitch = (nextRole: RoleKey) => {
    setRoleKey(nextRole);
    notify(`Demo preview switched to ${ROLE_PROFILES[nextRole].shortLabel} (not real auth).`);
    navigate('/dashboard');
  };

  return (
    <>
      <div className="demo-banner">
        <span>REVIEW-ONLY PROTOTYPE · DEMO DATA — NOT LIVE GOVERNMENT DATA · No backend / DB / real auth connected</span>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <NavLink to="/login" style={{ color: '#594300', fontWeight: 700 }}>Login Preview</NavLink>
          <NavLink to="/states/403" style={{ color: '#594300' }}>403</NavLink>
          <NavLink to="/states/404" style={{ color: '#594300' }}>404</NavLink>
          <NavLink to="/states/500" style={{ color: '#594300' }}>500</NavLink>
          <NavLink to="/states/session-expired" style={{ color: '#594300' }}>Session</NavLink>
          <NavLink to="/states/conflict" style={{ color: '#594300' }}>409/423</NavLink>
        </div>
      </div>

      <div className="app-shell">
        {mobileOpen && <div className="drawer-backdrop" onClick={() => setMobileOpen(false)} />}

        <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
          <div className="sidebar-brand">
            <div className="brand-mark">BP</div>
            <div className="brand-text">
              <div className="brand-title">BFMS PACS</div>
              <div className="brand-sub">Cooperative Portal</div>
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
              <div>Prototype v0.1 (Review Only)</div>
              <div style={{ marginTop: 3 }}>Menu filtered by active role</div>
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
              >
                {collapsed ? <Menu size={17} /> : <ChevronLeft size={17} />}
              </button>
              <span className="scope-chip">
                <Shield size={13} />
                <span>{role.shortLabel} · {role.scopeBadge}</span>
              </span>
            </div>

            <div className="topbar-right">
              <div className="role-switcher-bar" title="Developer-only role preview switcher">
                <label htmlFor="role-select" style={{ fontWeight: 600, color: 'var(--text-muted)' }}>
                  DEV ROLE PREVIEW:
                </label>
                <select
                  id="role-select"
                  className="select"
                  style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }}
                  value={roleKey}
                  onChange={(e) => handleRoleSwitch(e.target.value as RoleKey)}
                >
                  {(Object.keys(ROLE_PROFILES) as RoleKey[]).map((k) => (
                    <option key={k} value={k}>
                      {ROLE_PROFILES[k].label}
                    </option>
                  ))}
                </select>
              </div>

              <button className="icon-btn" onClick={() => navigate('/notifications')} aria-label="Notifications">
                <Bell size={17} />
                {unreadCount > 0 && <span className="notif-dot">{unreadCount}</span>}
              </button>

              <button className="icon-btn" onClick={() => navigate('/profile/security')} aria-label="Profile security" title="Profile & Security">
                <LogOut size={16} />
              </button>
            </div>
          </header>

          <main className="page-content">{children}</main>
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
