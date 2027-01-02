import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Inbox,
  X,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { useApp } from '../AppContext';
import type { AuditStreamStatus, BackendConnectionState, ModuleApiStatus } from '../types';

export const THEME_COLORS = {
  navy: '#17365C',
  deepTeal: '#17365C',
  emerald: '#15803d',
  gold: '#D6AA62',
  primary: '#3478C8',
  white: '#FFFFFF',
  softMint: '#F2F5F9',
  surfaceAlt: '#E8EEF6',
  accent: '#D6E5F7',
  darkSlate: '#26384D',
  paleGreen: '#E8EEF6',
  border: '#DCE4EE',
  muted: '#68788D',
  neutral: '#52647A',
  success: '#15803d',
  warning: '#9a5b08',
  danger: '#b42318',
  info: '#3478C8',
};

export const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  background: THEME_COLORS.white,
  border: `1px solid ${THEME_COLORS.border}`,
  borderRadius: 8,
  boxShadow: '0 8px 20px rgba(23, 54, 92, 0.14)',
  fontSize: 12.5,
  padding: '8px 11px',
  color: THEME_COLORS.darkSlate,
};

export interface ChartTheme {
  grid: string;
  axisText: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  tooltipStyle: React.CSSProperties;
  primary: string;
  secondary: string;
  teal: string;
  emerald: string;
  gold: string;
  warning: string;
  danger: string;
  info: string;
  neutral: string;
  series: string[];
}

export function useChartTheme(): ChartTheme {
  const { isDark } = useApp();
  return useMemo(() => {
    if (isDark) {
      const tooltipBg = '#213A59';
      const tooltipBorder = '#30465E';
      const tooltipText = '#EDF3FA';
      return {
        grid: '#29466A',
        axisText: '#A9B8CA',
        tooltipBg,
        tooltipBorder,
        tooltipText,
        tooltipStyle: {
          background: tooltipBg,
          border: `1px solid ${tooltipBorder}`,
          borderRadius: 8,
          boxShadow: '0 10px 24px rgba(0, 0, 0, 0.45)',
          fontSize: 12.5,
          padding: '8px 11px',
          color: tooltipText,
        },
        primary: '#75A8EB',
        secondary: '#D6AA62',
        teal: '#75A8EB',
        emerald: '#4ade80',
        gold: '#D6AA62',
        warning: '#fbbf24',
        danger: '#f87171',
        info: '#75A8EB',
        neutral: '#A9B8CA',
        series: ['#75A8EB', '#D6AA62', '#4ade80', '#fbbf24', '#f87171', '#A9B8CA'],
      };
    }
    const tooltipBg = '#FFFFFF';
    const tooltipBorder = '#DCE4EE';
    const tooltipText = '#26384D';
    return {
      grid: '#E8EEF6',
      axisText: '#68788D',
      tooltipBg,
      tooltipBorder,
      tooltipText,
      tooltipStyle: {
        background: tooltipBg,
        border: `1px solid ${tooltipBorder}`,
        borderRadius: 8,
        boxShadow: '0 8px 20px rgba(23, 54, 92, 0.14)',
        fontSize: 12.5,
        padding: '8px 11px',
        color: tooltipText,
      },
      primary: '#3478C8',
      secondary: '#17365C',
      teal: '#17365C',
      emerald: '#15803d',
      gold: '#D6AA62',
      warning: '#9a5b08',
      danger: '#b42318',
      info: '#3478C8',
      neutral: '#52647A',
      series: ['#3478C8', '#17365C', '#D6AA62', '#15803d', '#b42318', '#52647A'],
    };
  }, [isDark]);
}

export const Badge: React.FC<{
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'pending' | 'neutral';
  children: React.ReactNode;
}> = ({ variant = 'neutral', children }) => <span className={`badge ${variant}`}>{children}</span>;

export const PendingTag: React.FC<{ label?: string }> = ({ label = 'PENDING APPROVAL' }) => (
  <span className="badge pending">[{label}]</span>
);

export const statusVariant = (status: string): 'success' | 'warning' | 'danger' | 'info' | 'pending' | 'neutral' => {
  const s = status.toUpperCase();
  if (['ACTIVE', 'COMPLETED', 'MATCHED', 'VERIFIED', 'CLOSED', 'PRESENT', 'IMPORTED', 'VALID', 'APPROVED', 'SUCCESS', 'CLEAN'].includes(s)) return 'success';
  if (['PENDING', 'PARTIAL', 'DELAYED', 'FORWARDED', 'TRANSFERRED', 'NEEDS_ACTION', 'IN_PROCESS', 'SOLUTION_SUBMITTED', 'UNDER_PROCESS', 'ASSIGNED', 'VALIDATING', 'SCANNING'].includes(s)) return 'warning';
  if (['INACTIVE', 'DEACTIVATED', 'API_UNAVAILABLE', 'MISSING', 'MISSING_BANK_RECORD', 'NOT_FOUND'].includes(s)) return 'neutral';
  if (['FAILED', 'MISMATCH', 'REJECTED', 'REJECTED_REWORK', 'LOCKED', 'DISPOSED', 'DAMAGED', 'ESCALATED', 'DENIED', 'CRITICAL', 'HIGH', 'SUSPENDED', 'INFECTED'].includes(s)) return 'danger';
  if (['REGISTERED', 'RECEIVED', 'RETURNED', 'MEDIUM', 'IN_APP', 'ALLOCATED'].includes(s)) return 'info';
  return 'neutral';
};

export const LiveStatusBadge: React.FC<{
  status: AuditStreamStatus;
  label?: string;
}> = ({ status, label }) => {
  const cls =
    status === 'LIVE'
      ? 'live-dot-badge'
      : status === 'ERROR'
        ? 'live-dot-badge error'
        : 'live-dot-badge disconnected';
  const text =
    label ??
    (status === 'LIVE'
      ? 'CONNECTED'
      : status === 'ERROR'
        ? 'UNAVAILABLE'
        : 'QUERY API PENDING');
  return (
    <span className={cls} role="status" aria-live="polite">
      <span className="live-dot" aria-hidden="true" />
      {text}
    </span>
  );
};

export const ModuleStatusBadge: React.FC<{
  status: ModuleApiStatus;
  title?: string;
}> = ({ status, title }) => {
  const variant =
    status === 'LIVE'
      ? 'success'
      : status === 'UNAVAILABLE'
        ? 'danger'
        : status === 'EMPTY'
          ? 'neutral'
          : 'pending';
  return (
    <span className={`badge ${variant}`} title={title}>
      {status}
    </span>
  );
};

export const BackendStatusBar: React.FC<{
  health: BackendConnectionState;
  isAuthenticated: boolean;
  loginId?: string;
  roleLabel?: string;
  rightSlot?: React.ReactNode;
}> = ({ health, isAuthenticated, loginId, roleLabel, rightSlot }) => {
  const barClass =
    health.status === 'degraded'
      ? 'connection-status-bar degraded'
      : health.status === 'offline'
        ? 'connection-status-bar offline'
        : 'connection-status-bar';

  const dotClass =
    health.status === 'ready'
      ? 'status-dot ready'
      : health.status === 'degraded'
        ? 'status-dot degraded'
        : health.status === 'offline'
          ? 'status-dot offline'
          : 'status-dot';

  const healthText =
    health.status === 'ready'
      ? 'BACKEND CONNECTED · Atlas DB & Redis Ready'
      : health.status === 'degraded'
        ? 'BACKEND DEGRADED · Required Dependency Unavailable'
        : health.status === 'offline'
          ? 'BACKEND OFFLINE · API Unreachable'
          : 'CHECKING BACKEND READINESS...';

  const authText = isAuthenticated
    ? `Authenticated (${loginId ?? 'session'}${roleLabel ? ` · ${roleLabel}` : ''})`
    : 'Not Signed In';

  return (
    <div className={barClass} role="status" aria-live="polite">
      <span>
        <span className={dotClass} aria-hidden="true" />
        <strong>{healthText}</strong> · {authText} · Business APIs Marked Individually
      </span>
      {rightSlot && <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{rightSlot}</div>}
    </div>
  );
};

export const PendingApiModuleCard: React.FC<{
  moduleName: string;
  endpointHint: string;
  description: string;
  scopeSummary?: string;
  extraNote?: string;
}> = ({ moduleName, endpointHint, description, scopeSummary, extraNote }) => (
  <div className="card">
    <div className="card-header">
      <div>
        <h3 className="card-title">{moduleName}</h3>
        <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
          Target endpoint: <code>{endpointHint}</code>
        </div>
      </div>
      <ModuleStatusBadge status="API PENDING" />
    </div>
    <Notice variant="info">
      <div>
        <strong>Backend API Implementation Pending:</strong> {description} No fabricated rows, KPIs, or charts are displayed while this backend route is pending implementation.
      </div>
    </Notice>
    {(scopeSummary || extraNote) && (
      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: 'var(--text-muted)' }}>
        {scopeSummary && (
          <div>
            <strong>Authorized Scope:</strong> {scopeSummary}
          </div>
        )}
        {extraNote && <div>{extraNote}</div>}
      </div>
    )}
  </div>
);

export const Breadcrumbs: React.FC<{
  items: { label: string; to?: string }[];
}> = ({ items }) => (
  <nav className="breadcrumbs" aria-label="Breadcrumb">
    {items.map((item, idx) => {
      const isLast = idx === items.length - 1;
      return (
        <React.Fragment key={`${item.label}-${idx}`}>
          {idx > 0 && <span className="breadcrumb-sep" aria-hidden="true">/</span>}
          {item.to && !isLast ? (
            <Link to={item.to} className="breadcrumb-link">{item.label}</Link>
          ) : (
            <span className={isLast ? 'breadcrumb-current' : 'breadcrumb-link'} aria-current={isLast ? 'page' : undefined}>
              {item.label}
            </span>
          )}
        </React.Fragment>
      );
    })}
  </nav>
);

export const FieldError: React.FC<{ error?: string; id?: string }> = ({ error, id }) => {
  if (!error) return null;
  return (
    <span id={id} className="field-error" role="alert">
      <AlertCircle size={13} aria-hidden="true" />
      <span>{error}</span>
    </span>
  );
};

export const SortableTh: React.FC<{
  label: string;
  sortKey: string;
  activeKey: string;
  sortDir: 'asc' | 'desc';
  onSort: (key: string) => void;
}> = ({ label, sortKey, activeKey, sortDir, onSort }) => {
  const active = activeKey === sortKey;
  return (
    <th aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sortable-th-btn" onClick={() => onSort(sortKey)}>
        <span>{label}</span>
        {active ? (
          sortDir === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />
        ) : (
          <ArrowUpDown size={12} style={{ opacity: 0.45 }} aria-hidden="true" />
        )}
      </button>
    </th>
  );
};

function useCountUp(target: number | null, durationMs = 460): number {
  const [display, setDisplay] = useState<number>(target ?? 0);

  useEffect(() => {
    if (target === null) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || target === 0) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min((now - start) / durationMs, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(target * eased));
      if (progress < 1) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return display;
}

export const MiniSparkline: React.FC<{ data: number[]; color?: string }> = ({ data, color = 'var(--primary)' }) => {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const w = 88;
  const h = 24;
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - 3 - ((v - min) / range) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ flexShrink: 0 }}>
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
};

export const KpiCard: React.FC<{
  label: string;
  value: string | number;
  meta?: string;
  icon?: React.ReactNode;
  accent?: string;
  progress?: number;
  sparkline?: number[];
  active?: boolean;
  onClick?: () => void;
}> = ({ label, value, meta, icon, accent = 'var(--primary)', progress, sparkline, active, onClick }) => {
  const numericVal = typeof value === 'number' ? value : null;
  const animated = useCountUp(numericVal);
  const shown = numericVal !== null ? animated : value;

  const content = (
    <>
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        {icon && (
          <span className="kpi-icon" style={accent.startsWith('#') ? { background: `${accent}1A`, color: accent } : undefined}>
            {icon}
          </span>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
        <div className="kpi-value">{shown}</div>
        {sparkline && <MiniSparkline data={sparkline} color={accent} />}
      </div>
      {meta && <div className="kpi-meta">{meta}</div>}
      {typeof progress === 'number' && (
        <div className="kpi-bar-track" aria-hidden="true">
          <div className="kpi-bar-fill" style={{ width: `${Math.max(4, Math.min(100, progress))}%`, background: accent }} />
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={`kpi-card kpi-interactive ${active ? 'kpi-active' : ''}`}
        style={{ ['--kpi-accent' as string]: accent }}
        onClick={onClick}
        aria-pressed={Boolean(active)}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="kpi-card" style={{ ['--kpi-accent' as string]: accent }}>
      {content}
    </div>
  );
};

export const ChartCard: React.FC<{
  title: string;
  subtitle?: string;
  badge?: string;
  height?: number;
  children: React.ReactNode;
}> = ({ title, subtitle, badge, height = 240, children }) => (
  <div className="card">
    <div className="card-header">
      <div>
        <h3 className="card-title">{title}</h3>
        {subtitle && <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>{subtitle}</div>}
      </div>
      {badge && <Badge variant="neutral">{badge}</Badge>}
    </div>
    <div style={{ width: '100%', height }}>{children}</div>
  </div>
);

export const PendingChartPlaceholder: React.FC<{
  endpointHint: string;
  message?: string;
}> = ({ endpointHint, message = 'No live analytics data available yet. Chart will populate once the backend endpoint is implemented.' }) => (
  <div
    style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      padding: 20,
      textAlign: 'center',
      borderRadius: 8,
      border: '1px dashed var(--border)',
      background: 'var(--surface-alt)',
      color: 'var(--text-muted)',
      fontSize: 12.5,
    }}
  >
    <ModuleStatusBadge status="API PENDING" />
    <span style={{ maxWidth: 340 }}>{message}</span>
    <code style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{endpointHint}</code>
  </div>
);

export const PaginationBar: React.FC<{
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (p: number) => void;
}> = ({ page, pageSize, total, onPageChange }) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="pagination">
      <span>Showing <strong>{start}–{end}</strong> of <strong>{total}</strong> records</span>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">
          <ChevronLeft size={14} /> Prev
        </button>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Page {page} / {totalPages}</span>
        <button type="button" className="btn btn-sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Next page">
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
};

export const Notice: React.FC<{
  variant?: 'info' | 'warning' | 'danger' | 'success';
  children: React.ReactNode;
}> = ({ variant = 'info', children }) => {
  const icon =
    variant === 'warning' || variant === 'danger' ? <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> :
    variant === 'success' ? <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} /> :
    <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />;
  return (
    <div className={`notice ${variant}`} role="status">
      {icon}
      <div>{children}</div>
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="empty-state">
    <Inbox size={36} strokeWidth={1.4} style={{ color: 'var(--text-soft)' }} />
    <strong style={{ color: 'var(--text)', fontSize: 15 }}>{title}</strong>
    {description && <span style={{ maxWidth: 440 }}>{description}</span>}
    {action}
  </div>
);

export const SkeletonBlock: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 0' }}>
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="skeleton" style={{ width: i % 2 === 0 ? '100%' : '82%', height: 18 }} />
    ))}
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, wide, footer, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
};

export const DetailDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  wide?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, badge, wide, footer, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="detail-drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <aside className={`detail-drawer-panel ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="detail-drawer-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 className="modal-title" style={{ margin: 0 }}>{title}</h3>
              {badge}
            </div>
            {subtitle && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{subtitle}</div>
            )}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close drawer">
            <X size={16} />
          </button>
        </div>
        <div className="detail-drawer-body">{children}</div>
        {footer && <div className="detail-drawer-footer">{footer}</div>}
      </aside>
    </div>
  );
};

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="page-header">
    <div>
      <h1 className="page-title">{title}</h1>
      {subtitle && <p className="page-subtitle">{subtitle}</p>}
    </div>
    {actions && <div className="quick-actions">{actions}</div>}
  </div>
);
