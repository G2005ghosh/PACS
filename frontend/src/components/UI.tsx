import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Inbox, X, ChevronLeft, ChevronRight } from 'lucide-react';

export const THEME_COLORS = {
  deepTeal: '#123B3A',
  emerald: '#159B78',
  white: '#FFFFFF',
  softMint: '#F2F7F5',
  darkSlate: '#263746',
  paleGreen: '#DCEFE8',
  border: '#B9CFC7',
  muted: '#465B6B',
  success: '#15803d',
  warning: '#d97706',
  danger: '#b42318',
  info: '#1d5d8c',
};

export const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  background: THEME_COLORS.white,
  border: `1px solid ${THEME_COLORS.border}`,
  borderRadius: 8,
  boxShadow: '0 8px 20px rgba(18, 59, 58, 0.14)',
  fontSize: 12.5,
  padding: '8px 11px',
  color: THEME_COLORS.darkSlate,
};

export const Badge: React.FC<{
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'pending' | 'neutral';
  children: React.ReactNode;
}> = ({ variant = 'neutral', children }) => <span className={`badge ${variant}`}>{children}</span>;

export const PendingTag: React.FC<{ label?: string }> = ({ label = 'PENDING APPROVAL' }) => (
  <span className="badge pending">[{label}]</span>
);

export const statusVariant = (status: string): 'success' | 'warning' | 'danger' | 'info' | 'pending' | 'neutral' => {
  const s = status.toUpperCase();
  if (['ACTIVE', 'COMPLETED', 'MATCHED', 'VERIFIED', 'CLOSED', 'PRESENT', 'IMPORTED', 'VALID', 'APPROVED', 'SUCCESS'].includes(s)) return 'success';
  if (['PENDING', 'PARTIAL', 'DELAYED', 'FORWARDED', 'TRANSFERRED', 'NEEDS_ACTION', 'IN_PROCESS', 'SOLUTION_SUBMITTED', 'UNDER_PROCESS', 'ASSIGNED', 'VALIDATING'].includes(s)) return 'warning';
  if (['FAILED', 'MISMATCH', 'REJECTED', 'REJECTED_REWORK', 'LOCKED', 'DISPOSED', 'DAMAGED', 'ESCALATED', 'DENIED', 'MISSING', 'MISSING_BANK_RECORD', 'API_UNAVAILABLE', 'CRITICAL', 'HIGH'].includes(s)) return 'danger';
  if (['REGISTERED', 'RECEIVED', 'RETURNED', 'MEDIUM', 'IN_APP'].includes(s)) return 'info';
  return 'neutral';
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

export const MiniSparkline: React.FC<{ data: number[]; color?: string }> = ({ data, color = THEME_COLORS.emerald }) => {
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
}> = ({ label, value, meta, icon, accent = THEME_COLORS.emerald, progress, sparkline, active, onClick }) => {
  const numericVal = typeof value === 'number' ? value : null;
  const animated = useCountUp(numericVal);
  const shown = numericVal !== null ? animated : value;

  const content = (
    <>
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        {icon && (
          <span className="kpi-icon" style={{ background: `${accent}16`, color: accent }}>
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
}> = ({ title, subtitle, badge = 'DEMO DATA', height = 240, children }) => (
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
        <button className="btn btn-sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">
          <ChevronLeft size={14} /> Prev
        </button>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Page {page} / {totalPages}</span>
        <button className="btn btn-sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Next page">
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
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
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
