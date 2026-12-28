import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { Eye, Plus, Landmark, Layers, CheckCircle2, Shield } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_BANK_ACCOUNTS } from '../../data/demoData';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  PendingTag, statusVariant, THEME_COLORS,
} from '../../components/UI';

export const LoansBanksPage: React.FC = () => {
  const { loanTypes, setLoanTypes, hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'loans' | 'accounts' | 'report'>('accounts');
  const [search, setSearch] = useState('');
  const [revealAcct, setRevealAcct] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [addLoanOpen, setAddLoanOpen] = useState(false);
  const [loanName, setLoanName] = useState('');

  const totalLinked = loanTypes.reduce((s, l) => s + l.accountCount, 0);
  const activeAccts = DEMO_BANK_ACCOUNTS.filter((b) => b.status === 'ACTIVE').length;

  const acctStatusPie = useMemo(() => ([
    { name: 'ACTIVE', value: activeAccts, color: THEME_COLORS.emerald },
    { name: 'INACTIVE', value: DEMO_BANK_ACCOUNTS.filter((b) => b.status !== 'ACTIVE').length, color: THEME_COLORS.warning },
  ].filter((d) => d.value > 0)), [activeAccts]);

  const filteredAccts = DEMO_BANK_ACCOUNTS.filter((b) => `${b.ownerName} ${b.bankName} ${b.ifsc} ${b.loanType}`.toLowerCase().includes(search.toLowerCase()));

  const addLoan = () => {
    if (!loanName.trim()) return;
    setLoanTypes((prev) => [
      ...prev,
      { id: `lt-${Date.now()}`, code: `LT-${prev.length + 1}`, name: loanName, category: 'Configurable', description: 'Added in demo preview.', status: 'ACTIVE', accountCount: 0 },
    ]);
    setLoanName('');
    setAddLoanOpen(false);
    notify('Simulated: Loan category added (no hardcoded loan master data).');
  };

  return (
    <>
      <PageHeader
        title="Loan Type & Bank Account Management"
        subtitle="FR-050–FR-056 · Encrypted/masked accounts & configurable loan categories · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={hasPerm('masters:configure') ? <button className="btn btn-primary btn-sm" onClick={() => setAddLoanOpen(true)}><Plus size={14} /> Add Loan Type</button> : undefined}
      />

      <Notice variant="info">
        Full bank account numbers are <strong>masked by default</strong> (`XXXX-XXXX-4821`). Unmasking authorization &amp; MFA rules remain provisional <PendingTag label="PENDING APPROVAL — UQ-10" />. Zero real account numbers are used.
      </Notice>

      <div className="kpi-grid">
        <KpiCard label="Total Loan Types" value={loanTypes.length} meta="Configurable categories" icon={<Layers size={18} />} accent={THEME_COLORS.deepTeal} />
        <KpiCard label="Linked Records" value={totalLinked} meta="Across demo categories" icon={<Landmark size={18} />} accent={THEME_COLORS.emerald} />
        <KpiCard label="Active Demo Accts" value={activeAccts} meta={`of ${DEMO_BANK_ACCOUNTS.length} sample accounts`} icon={<CheckCircle2 size={18} />} accent={THEME_COLORS.success} />
        <KpiCard label="Protected (Masked)" value={DEMO_BANK_ACCOUNTS.length} meta="AES-256-GCM + AAD in prod" icon={<Shield size={18} />} accent={THEME_COLORS.info} />
      </div>

      <div className="grid-2">
        <ChartCard title="Accounts by Loan Category" subtitle="Configurable loan master distribution" height={225}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={loanTypes}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="code" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
              <YAxis tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="accountCount" name="Accounts" fill={THEME_COLORS.emerald} radius={[5, 5, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Sample Bank Account Status" subtitle="Masked demo records only" height={225}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={acctStatusPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={46} outerRadius={80} paddingAngle={3} isAnimationActive>
                {acctStatusPie.map((e) => <Cell key={e.name} fill={e.color} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'accounts' ? 'active' : ''}`} onClick={() => setTab('accounts')}>Bank Accounts (`UI-LON-02`)</button>
          <button className={`tab-btn ${tab === 'loans' ? 'active' : ''}`} onClick={() => setTab('loans')}>Loan Types (`UI-LON-01`)</button>
          <button className={`tab-btn ${tab === 'report' ? 'active' : ''}`} onClick={() => setTab('report')}>Loan-Type Report (`UI-LON-03`)</button>
        </div>

        {tab === 'accounts' && (
          <>
            <div className="filter-bar" style={{ marginBottom: 12 }}>
              <input className="input" placeholder="Search owner, bank, IFSC, loan type..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, maxWidth: 320 }} />
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Owner</th><th>Type</th><th>District</th><th>Bank / IFSC</th><th>Account (Masked)</th><th>Loan Type</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {filteredAccts.map((b) => (
                    <tr key={b.id}>
                      <td><strong>{b.ownerName}</strong></td>
                      <td>{b.ownerType}</td>
                      <td>{b.district}</td>
                      <td>{b.bankName}<div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{b.branchName} · <code>{b.ifsc}</code></div></td>
                      <td><code>{b.accountMasked}</code></td>
                      <td>{b.loanType}</td>
                      <td><Badge variant={statusVariant(b.status)}>{b.status}</Badge></td>
                      <td>
                        {hasPerm('bank_accounts:reveal_sensitive') ? (
                          <button className="btn btn-sm" onClick={() => setRevealAcct(b.accountMasked)}><Eye size={13} /> Reveal [UQ-10]</button>
                        ) : <span style={{ fontSize: 12, color: 'var(--text-soft)' }}>Masked</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'loans' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Code</th><th>Name</th><th>Category</th><th>Linked Accounts</th><th>Status</th></tr></thead>
              <tbody>{loanTypes.map((l) => <tr key={l.id}><td><code>{l.code}</code></td><td><strong>{l.name}</strong></td><td>{l.category}</td><td>{l.accountCount}</td><td><Badge variant={statusVariant(l.status)}>{l.status}</Badge></td></tr>)}</tbody>
            </table>
          </div>
        )}

        {tab === 'report' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Loan Type</th><th>Category</th><th>Accounts (Demo)</th><th>Status</th></tr></thead>
              <tbody>{loanTypes.map((l) => <tr key={l.id}><td><strong>{l.name}</strong></td><td>{l.category}</td><td>{l.accountCount}</td><td><Badge variant={statusVariant(l.status)}>{l.status}</Badge></td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={Boolean(revealAcct)} onClose={() => { setRevealAcct(null); setReason(''); }} title="Audited Bank Account Reveal [PENDING UQ-10]" footer={<><button className="btn" onClick={() => { setRevealAcct(null); setReason(''); }}>Cancel</button><button className="btn btn-primary" disabled={!reason.trim()} onClick={() => { notify('Simulated: Reveal denied in demo — no real account numbers exist. Real reveal writes audit_logs.'); setRevealAcct(null); setReason(''); }}>Simulate Audited Reveal</button></>}>
        <Notice variant="warning">In production, decrypting AES-256-GCM+AAD requires <code>bank_accounts:reveal_sensitive</code>, mandatory reason, rate limit, optional MFA [UQ-10], and an immutable <code>audit_logs</code> entry.</Notice>
        <div className="form-field"><label className="form-label">Mandatory Business Reason *</label><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="State audit or verification purpose..." /></div>
      </Modal>

      <Modal open={addLoanOpen} onClose={() => setAddLoanOpen(false)} title="Add Configurable Loan Type (Demo)" footer={<><button className="btn" onClick={() => setAddLoanOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={addLoan}>Add (Simulated)</button></>}>
        <div className="form-field"><label className="form-label">Loan Type Name *</label><input className="input" value={loanName} onChange={(e) => setLoanName(e.target.value)} placeholder="e.g. Dairy Development Loan" /></div>
      </Modal>
    </>
  );
};
