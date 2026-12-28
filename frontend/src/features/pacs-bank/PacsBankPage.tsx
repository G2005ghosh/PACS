import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { GitCompareArrows, Upload, CheckCircle2, AlertTriangle, HelpCircle, Clock, Layers } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoPacsBankStatus } from '../../types';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  PendingTag, statusVariant, THEME_COLORS,
} from '../../components/UI';

const RES_COLORS: Record<string, string> = {
  MATCHED: THEME_COLORS.emerald,
  MISMATCH: THEME_COLORS.danger,
  MISSING_BANK_RECORD: THEME_COLORS.warning,
};

export const PacsBankPage: React.FC = () => {
  const { pacsBank, setPacsBank, hasPerm, notify } = useApp();
  const [filter, setFilter] = useState('ALL');
  const [selected, setSelected] = useState<DemoPacsBankStatus | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [vStatus, setVStatus] = useState<DemoPacsBankStatus['verificationStatus']>('VERIFIED');

  const matched = pacsBank.filter((p) => p.result === 'MATCHED').length;
  const mismatched = pacsBank.filter((p) => p.result === 'MISMATCH').length;
  const missing = pacsBank.filter((p) => p.result === 'MISSING_BANK_RECORD').length;
  const pendingVer = pacsBank.filter((p) => p.verificationStatus === 'PENDING' || p.verificationStatus === 'NEEDS_ACTION').length;

  const pieData = useMemo(() => ([
    { name: 'MATCHED', label: 'Matched', value: matched },
    { name: 'MISMATCH', label: 'Mismatch', value: mismatched },
    { name: 'MISSING_BANK_RECORD', label: 'Missing Bank', value: missing },
  ].filter((d) => d.value > 0)), [matched, mismatched, missing]);

  const byDistrict = useMemo(() => {
    const map: Record<string, { district: string; matched: number; mismatch: number; missing: number }> = {};
    pacsBank.forEach((p) => {
      if (!map[p.district]) map[p.district] = { district: p.district, matched: 0, mismatch: 0, missing: 0 };
      if (p.result === 'MATCHED') map[p.district].matched += 1;
      else if (p.result === 'MISMATCH') map[p.district].mismatch += 1;
      else map[p.district].missing += 1;
    });
    return Object.values(map);
  }, [pacsBank]);

  const visible = pacsBank.filter((p) => {
    if (filter === 'ALL') return true;
    if (filter === 'PENDING_VER') return p.verificationStatus === 'PENDING' || p.verificationStatus === 'NEEDS_ACTION';
    return p.result === filter;
  });

  const handleVerify = () => {
    if (!selected || !remarks.trim()) return;
    setPacsBank((prev) => prev.map((p) => (p.id === selected.id ? { ...p, verificationStatus: vStatus, remarks, verifiedAt: '2026-12-28 (demo)' } : p)));
    notify(`Simulated: Verification remark saved for ${selected.pacsCode}. Master PACS & bank statuses were NOT changed.`);
    setSelected(null);
    setRemarks('');
  };

  return (
    <>
      <PageHeader
        title="PACS & Bank Account Status Comparison"
        subtitle="FR-042–FR-049 · Reconciliation analytics & manual verification only · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={
          <>
            {hasPerm('pacs_bank_status:compare') && (
              <button className="btn btn-primary btn-sm" onClick={() => notify('Simulated: Comparison batch executed (no status auto-mutation).')}>
                <GitCompareArrows size={13} /> Run Comparison
              </button>
            )}
            <button className="btn btn-sm" onClick={() => setImportOpen(true)}>
              <Upload size={13} /> Manual Import Fallback [UQ-08]
            </button>
          </>
        }
      />

      <Notice variant="warning">
        <strong>Governance Rule (SRS §3.7, EX-05/EX-06):</strong> Comparison <strong>never automatically changes</strong> PACS status or bank account status. Discrepancies require separate authorized manual verification.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Compared" value={pacsBank.length} meta="All demo records" icon={<Layers size={18} />} accent={THEME_COLORS.deepTeal} active={filter === 'ALL'} onClick={() => setFilter('ALL')} />
        <KpiCard label="Matched" value={matched} meta="Click to filter" icon={<CheckCircle2 size={18} />} accent={THEME_COLORS.emerald} progress={(matched / Math.max(1, pacsBank.length)) * 100} active={filter === 'MATCHED'} onClick={() => setFilter('MATCHED')} />
        <KpiCard label="Mismatched" value={mismatched} meta="Status discrepancy" icon={<AlertTriangle size={18} />} accent={THEME_COLORS.danger} active={filter === 'MISMATCH'} onClick={() => setFilter('MISMATCH')} />
        <KpiCard label="Missing Bank" value={missing} meta="No linked account" icon={<HelpCircle size={18} />} accent={THEME_COLORS.warning} active={filter === 'MISSING_BANK_RECORD'} onClick={() => setFilter('MISSING_BANK_RECORD')} />
        <KpiCard label="Pending Review" value={pendingVer} meta="Awaiting remark" icon={<Clock size={18} />} accent={THEME_COLORS.info} active={filter === 'PENDING_VER'} onClick={() => setFilter('PENDING_VER')} />
      </div>

      <div className="grid-2">
        <ChartCard title="Match vs. Mismatch Breakdown" subtitle="Click slice to filter table" height={225}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pieData} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={48} outerRadius={80} paddingAngle={3} onClick={(d) => setFilter(d.name)} style={{ cursor: 'pointer' }} isAnimationActive>
                {pieData.map((e) => <Cell key={e.name} fill={RES_COLORS[e.name]} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="District Reconciliation Status" subtitle="Computed from current demo dataset" height={225}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byDistrict}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="district" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="matched" stackId="a" name="Matched" fill={THEME_COLORS.emerald} isAnimationActive />
              <Bar dataKey="mismatch" stackId="a" name="Mismatch" fill={THEME_COLORS.danger} isAnimationActive />
              <Bar dataKey="missing" stackId="a" name="Missing" fill={THEME_COLORS.warning} radius={[4, 4, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead><tr><th>PACS</th><th>District</th><th>Account (Masked)</th><th>PACS Status</th><th>Bank Status</th><th>Result</th><th>Verification</th><th>Action</th></tr></thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.pacsName}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{p.pacsCode}</div></td>
                  <td>{p.district}</td>
                  <td><code>{p.accountMasked}</code></td>
                  <td><Badge variant={statusVariant(p.pacsStatus)}>{p.pacsStatus}</Badge></td>
                  <td><Badge variant={statusVariant(p.bankStatus)}>{p.bankStatus}</Badge></td>
                  <td><Badge variant={statusVariant(p.result)}>{p.result}</Badge></td>
                  <td><Badge variant={statusVariant(p.verificationStatus)}>{p.verificationStatus}</Badge></td>
                  <td><button className="btn btn-sm" onClick={() => { setSelected(p); setRemarks(p.remarks); }}>Inspect / Verify</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mobile-cards">
          {visible.map((p) => (
            <div className="mobile-data-card" key={p.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>{p.pacsName}</strong><Badge variant={statusVariant(p.result)}>{p.result}</Badge></div>
              <div style={{ fontSize: 12 }}>PACS: <strong>{p.pacsStatus}</strong> · Bank: <strong>{p.bankStatus}</strong></div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Acct: <code>{p.accountMasked}</code> · Ver: {p.verificationStatus}</div>
              <button className="btn btn-sm" onClick={() => { setSelected(p); setRemarks(p.remarks); }}>Inspect / Verify</button>
            </div>
          ))}
        </div>
      </div>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} wide title={selected ? `Comparison Detail — ${selected.pacsName} (UI-BNK-03)` : ''} footer={selected && hasPerm('pacs_bank_status:verify') ? <><button className="btn" onClick={() => setSelected(null)}>Cancel</button><button className="btn btn-primary" disabled={!remarks.trim()} onClick={handleVerify}>Save Verification (Demo)</button></> : <button className="btn" onClick={() => setSelected(null)}>Close</button>}>
        {selected && (
          <>
            <div className="grid-2">
              <div className="card" style={{ background: 'var(--soft-mint)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 700 }}>PACS MASTER SNAPSHOT</div>
                <strong style={{ fontSize: 15 }}>{selected.pacsName}</strong>
                <div style={{ marginTop: 6 }}><Badge variant={statusVariant(selected.pacsStatus)}>{selected.pacsStatus}</Badge></div>
              </div>
              <div className="card" style={{ background: 'var(--soft-mint)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 700 }}>BANK ACCOUNT SNAPSHOT</div>
                <strong style={{ fontSize: 15 }}>{selected.bankName}</strong>
                <div style={{ marginTop: 4 }}><code>{selected.accountMasked}</code></div>
                <div style={{ marginTop: 6 }}><Badge variant={statusVariant(selected.bankStatus)}>{selected.bankStatus}</Badge></div>
              </div>
            </div>
            <Notice variant="info">Result: <strong>{selected.result}</strong> — Recording remarks below does <strong>not</strong> mutate master statuses.</Notice>
            <div className="form-field">
              <label className="form-label">Verification Status</label>
              <select className="select" value={vStatus} onChange={(e) => setVStatus(e.target.value as DemoPacsBankStatus['verificationStatus'])}>
                <option value="VERIFIED">VERIFIED</option><option value="NEEDS_ACTION">NEEDS_ACTION</option><option value="REJECTED">REJECTED</option>
              </select>
            </div>
            <div className="form-field"><label className="form-label">Mandatory Remarks *</label><textarea className="textarea" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
          </>
        )}
      </Modal>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Manual Bank Data Import Fallback (UI-BNK-04)" footer={<button className="btn" onClick={() => setImportOpen(false)}>Close</button>}>
        <Notice variant="warning">
          <PendingTag label="PENDING APPROVAL — UQ-08" /> Per SRS §8, if a Bank Data API is unavailable, an authorized manual/file-based import process may be used subject to department approval.
        </Notice>
      </Modal>
    </>
  );
};
