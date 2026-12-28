import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Inbox, X } from 'lucide-react';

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

function useCountUp(target: number | null, durationMs = 480): number {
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

export const KpiCard: React.FC<{
  label: string;
  value: string | number;
  meta?: string;
  icon?: React.ReactNode;
  accent?: string;
  progress?: number;
}> = ({ label, value, meta, icon, accent = '#159B78', progress }) => {
  const numericVal = typeof value === 'number' ? value : null;
  const animated = useCountUp(numericVal);
  const shown = numericVal !== null ? animated : value;

  return (
    <div className="kpi-card" style={{ ['--kpi-accent' as string]: accent }}>
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        {icon && (
          <span className="kpi-icon" style={{ background: `${accent}15`, color: accent }}>
            {icon}
          </span>
        )}
      </div>
      <div className="kpi-value">{shown}</div>
      {meta && <div className="kpi-meta">{meta}</div>}
      {typeof progress === 'number' && (
        <div className="kpi-bar-track" aria-hidden="true">
          <div
            className="kpi-bar-fill"
            style={{ width: `${Math.max(4, Math.min(100, progress))}%`, background: accent }}
          />
        </div>
      )}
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
