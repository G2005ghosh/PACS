import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { Trash2, ArrowRightLeft, Package, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoAsset } from '../../types';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  statusVariant, THEME_COLORS,
} from '../../components/UI';

const AST_COLORS: Record<string, string> = {
  ACTIVE: THEME_COLORS.emerald,
  TRANSFERRED: THEME_COLORS.info,
  DAMAGED: THEME_COLORS.warning,
  DISPOSED: THEME_COLORS.danger,
};

export const AssetsPage: React.FC = () => {
  const { assets, setAssets, hasPerm, notify } = useApp();
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<DemoAsset | null>(null);
  const [disposeTarget, setDisposeTarget] = useState<DemoAsset | null>(null);
  const [disposeReason, setDisposeReason] = useState('');
  const [statusChoice, setStatusChoice] = useState<'ACTIVE' | 'DAMAGED'>('DAMAGED');

  const counts = useMemo(() => ({
    active: assets.filter((a) => a.status === 'ACTIVE').length,
    transferred: assets.filter((a) => a.status === 'TRANSFERRED').length,
    damaged: assets.filter((a) => a.status === 'DAMAGED').length,
    disposed: assets.filter((a) => a.status === 'DISPOSED').length,
  }), [assets]);

  const statusPie = useMemo(() => (
    Object.entries(counts)
      .map(([k, v]) => ({ name: k.toUpperCase(), value: v }))
      .filter((d) => d.value > 0)
  ), [counts]);

  const byCategory = useMemo(() => {
    const map: Record<string, number> = {};
    assets.forEach((a) => { map[a.category] = (map[a.category] || 0) + a.quantity; });
    return Object.entries(map).map(([category, qty]) => ({ category, qty }));
  }, [assets]);

  const visible = assets.filter((a) => {
    const sOk = filter === 'ALL' || a.status === filter;
    const tOk = `${a.assetId} ${a.name} ${a.category} ${a.location} ${a.assignedTo}`.toLowerCase().includes(search.toLowerCase());
    return sOk && tOk;
  });

  const handleStatusUpdate = (asset: DemoAsset) => {
    setAssets((prev) => prev.map((a) => (a.id === asset.id ? {
      ...a,
      status: statusChoice,
      movements: [...a.movements, { at: '2026-12-28', type: 'STATUS_CHANGE', from: a.status, to: statusChoice, by: 'Current Demo User', remarks: 'Ordinary status update (excludes DISPOSED).' }],
    } : a)));
    notify(`Simulated: ${asset.assetId} updated to ${statusChoice}. Ordinary update cannot dispose assets.`);
    setSelected(null);
  };

  const handleDispose = () => {
    if (!disposeTarget || !disposeReason.trim()) return;
    setAssets((prev) => prev.map((a) => (a.id === disposeTarget.id ? {
      ...a,
      status: 'DISPOSED',
      remarks: `Disposed: ${disposeReason}`,
      movements: [...a.movements, { at: '2026-12-28', type: 'DISPOSAL', from: a.status, to: 'DISPOSED', by: 'Current Demo User', remarks: disposeReason }],
    } : a)));
    notify(`Simulated: Privileged disposal executed for ${disposeTarget.assetId} (assets:dispose + audit_logs).`);
    setDisposeTarget(null);
    setDisposeReason('');
    setSelected(null);
  };

  return (
    <>
      <PageHeader title="Asset Inventory & Tracking" subtitle="FR-057–FR-064 · Allocation, movement & separate privileged disposal (`CNF-04`) · DEMO DATA" />
      <Notice variant="info">
        <strong>Governance (`CNF-04`):</strong> Ordinary status updates (<code>assets:update</code>) only permit <code>ACTIVE</code> / <code>DAMAGED</code>. Asset disposal requires separate <strong><code>assets:dispose</code></strong> permission, confirmation, mandatory remarks, and audit logging.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Assets" value={assets.length} meta="Click to view all" icon={<Package size={18} />} accent={THEME_COLORS.deepTeal} active={filter === 'ALL'} onClick={() => setFilter('ALL')} />
        <KpiCard label="Active" value={counts.active} meta="Operational" icon={<CheckCircle2 size={18} />} accent={THEME_COLORS.emerald} active={filter === 'ACTIVE'} onClick={() => setFilter('ACTIVE')} />
        <KpiCard label="Transferred" value={counts.transferred} meta="Moved units" icon={<ArrowRightLeft size={18} />} accent={THEME_COLORS.info} active={filter === 'TRANSFERRED'} onClick={() => setFilter('TRANSFERRED')} />
        <KpiCard label="Damaged" value={counts.damaged} meta="Needs repair" icon={<AlertTriangle size={18} />} accent={THEME_COLORS.warning} active={filter === 'DAMAGED'} onClick={() => setFilter('DAMAGED')} />
        <KpiCard label="Disposed" value={counts.disposed} meta="Privileged action" icon={<Trash2 size={18} />} accent={THEME_COLORS.danger} active={filter === 'DISPOSED'} onClick={() => setFilter('DISPOSED')} />
      </div>

      <div className="grid-2">
        <ChartCard title="Asset Status Distribution" subtitle="Click slice to filter" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={statusPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={46} outerRadius={78} paddingAngle={3} onClick={(d) => setFilter(d.name)} style={{ cursor: 'pointer' }} isAnimationActive>
                {statusPie.map((e) => <Cell key={e.name} fill={AST_COLORS[e.name]} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Quantity by Category" subtitle="Total units in register" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byCategory}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="category" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="qty" name="Units" fill={THEME_COLORS.emerald} radius={[5, 5, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <input className="input" placeholder="Search asset ID, name, location..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, maxWidth: 300 }} />
          <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="ALL">All Statuses</option><option value="ACTIVE">Active</option><option value="TRANSFERRED">Transferred</option><option value="DAMAGED">Damaged</option><option value="DISPOSED">Disposed</option>
          </select>
        </div>

        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead><tr><th>Asset ID</th><th>Name</th><th>Category</th><th>Qty</th><th>Location</th><th>Assigned To</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {visible.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.assetId}</strong></td><td>{a.name}</td><td>{a.category}</td><td>{a.quantity}</td>
                  <td>{a.location}</td><td>{a.assignedTo}</td><td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
                  <td><button className="btn btn-sm" onClick={() => setSelected(a)}>Manage</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mobile-cards">
          {visible.map((a) => (
            <div className="mobile-data-card" key={a.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>{a.assetId}</strong><Badge variant={statusVariant(a.status)}>{a.status}</Badge></div>
              <div>{a.name} (Qty: {a.quantity})</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.location}</div>
              <button className="btn btn-sm" onClick={() => setSelected(a)}>Manage</button>
            </div>
          ))}
        </div>
      </div>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} wide title={selected ? `${selected.assetId} — ${selected.name} (UI-AST-03)` : ''} footer={<button className="btn" onClick={() => setSelected(null)}>Close</button>}>
        {selected && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{selected.location} · Assigned: {selected.assignedTo}</span>
            </div>
            {selected.status !== 'DISPOSED' && (
              <div className="quick-actions" style={{ padding: '10px 0', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
                {hasPerm('assets:forward') && <button className="btn btn-sm" onClick={() => notify(`Simulated: Transfer modal triggered for ${selected.assetId} (assets:forward).`)}><ArrowRightLeft size={13} /> Allocate / Transfer</button>}
                {hasPerm('assets:update') && (
                  <>
                    <select className="select" style={{ minHeight: 30, padding: '2px 8px', fontSize: 12 }} value={statusChoice} onChange={(e) => setStatusChoice(e.target.value as 'ACTIVE' | 'DAMAGED')}>
                      <option value="ACTIVE">ACTIVE</option><option value="DAMAGED">DAMAGED</option>
                    </select>
                    <button className="btn btn-sm" onClick={() => handleStatusUpdate(selected)}>Update Status (No Dispose)</button>
                  </>
                )}
                {hasPerm('assets:dispose') && <button className="btn btn-sm btn-danger" onClick={() => setDisposeTarget(selected)}><Trash2 size={13} /> Dispose Asset (Privileged)</button>}
              </div>
            )}
            <h4 style={{ margin: '6px 0 2px' }}>Movement &amp; Status History</h4>
            <div className="timeline">
              {selected.movements.map((m, i) => (
                <div className="timeline-item" key={i}>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>{m.type} · {m.from} → {m.to}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{m.at} · {m.by} — {m.remarks}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </Modal>

      <Modal open={Boolean(disposeTarget)} onClose={() => { setDisposeTarget(null); setDisposeReason(''); }} title="Confirm Privileged Asset Disposal (assets:dispose)" footer={<><button className="btn" onClick={() => { setDisposeTarget(null); setDisposeReason(''); }}>Cancel</button><button className="btn btn-danger" disabled={!disposeReason.trim()} onClick={handleDispose}>Confirm Disposal (Demo)</button></>}>
        <Notice variant="danger">This is a <strong>separate privileged operation</strong> (`assets:dispose`). It records an irreversible <code>DISPOSAL</code> movement and immutable <code>audit_logs</code> entry.</Notice>
        <div className="form-field"><label className="form-label">Mandatory Disposal Reason / Approval Reference *</label><textarea className="textarea" value={disposeReason} onChange={(e) => setDisposeReason(e.target.value)} placeholder="Enter condemnation order / reason..." /></div>
      </Modal>
    </>
  );
};
