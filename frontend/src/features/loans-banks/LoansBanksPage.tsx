import React, { useState } from 'react';
import { Eye, Plus } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_BANK_ACCOUNTS } from '../../data/demoData';
import { Badge, Modal, Notice, PageHeader, PendingTag, statusVariant } from '../../components/UI';

export const LoansBanksPage: React.FC = () => {
  const { loanTypes, setLoanTypes, hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'loans' | 'accounts' | 'report'>('accounts');
  const [revealAcct, setRevealAcct] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [addLoanOpen, setAddLoanOpen] = useState(false);
  const [loanName, setLoanName] = useState('');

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
        subtitle="FR-050–FR-056 · Encrypted/masked accounts & configurable loan types · DEMO DATA"
        actions={hasPerm('masters:configure') ? <button className="btn btn-primary btn-sm" onClick={() => setAddLoanOpen(true)}><Plus size={14} /> Add Loan Type</button> : undefined}
      />

      <Notice variant="info">
        Full bank account numbers are <strong>masked by default</strong> (`XXXX-XXXX-4821`). Unmasking authorization &amp; MFA rules remain provisional <PendingTag label="PENDING APPROVAL — UQ-10" />. Zero real account numbers are used.
      </Notice>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'accounts' ? 'active' : ''}`} onClick={() => setTab('accounts')}>Bank Accounts (`UI-LON-02`)</button>
          <button className={`tab-btn ${tab === 'loans' ? 'active' : ''}`} onClick={() => setTab('loans')}>Loan Types (`UI-LON-01`)</button>
          <button className={`tab-btn ${tab === 'report' ? 'active' : ''}`} onClick={() => setTab('report')}>Loan-Type Report (`UI-LON-03`)</button>
        </div>

        {tab === 'accounts' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Owner</th><th>Type</th><th>District</th><th>Bank / IFSC</th><th>Account (Masked)</th><th>Loan Type</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {DEMO_BANK_ACCOUNTS.map((b) => (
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
        )}

        {tab === 'loans' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Code</th><th>Name</th><th>Category</th><th>Linked Accounts</th><th>Status</th></tr></thead>
              <tbody>
                {loanTypes.map((l) => (
                  <tr key={l.id}>
                    <td><code>{l.code}</code></td><td><strong>{l.name}</strong></td><td>{l.category}</td>
                    <td>{l.accountCount}</td><td><Badge variant={statusVariant(l.status)}>{l.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'report' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Loan Type</th><th>Category</th><th>Accounts (Demo)</th><th>Status</th></tr></thead>
              <tbody>
                {loanTypes.map((l) => (
                  <tr key={l.id}><td>{l.name}</td><td>{l.category}</td><td>{l.accountCount}</td><td><Badge variant={statusVariant(l.status)}>{l.status}</Badge></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audited Reveal Modal */}
      <Modal
        open={Boolean(revealAcct)}
        onClose={() => { setRevealAcct(null); setReason(''); }}
        title="Audited Bank Account Reveal [PENDING UQ-10]"
        footer={
          <>
            <button className="btn" onClick={() => { setRevealAcct(null); setReason(''); }}>Cancel</button>
            <button className="btn btn-primary" disabled={!reason.trim()} onClick={() => { notify('Simulated: Reveal denied in demo — no real account numbers exist. Real reveal writes audit_logs.'); setRevealAcct(null); setReason(''); }}>
              Simulate Audited Reveal
            </button>
          </>
        }
      >
        <Notice variant="warning">In production, decrypting AES-256-GCM+AAD requires <code>bank_accounts:reveal_sensitive</code>, mandatory reason, rate limit, optional MFA [UQ-10], and an immutable <code>audit_logs</code> entry.</Notice>
        <div className="form-field">
          <label className="form-label">Mandatory Business Reason *</label>
          <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="State audit or verification purpose..." />
        </div>
      </Modal>

      <Modal
        open={addLoanOpen}
        onClose={() => setAddLoanOpen(false)}
        title="Add Configurable Loan Type (Demo)"
        footer={<><button className="btn" onClick={() => setAddLoanOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={addLoan}>Add (Simulated)</button></>}
      >
        <div className="form-field"><label className="form-label">Loan Type Name *</label><input className="input" value={loanName} onChange={(e) => setLoanName(e.target.value)} placeholder="e.g. Dairy Development Loan" /></div>
      </Modal>
    </>
  );
};
