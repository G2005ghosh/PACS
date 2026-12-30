import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  Trash2,
  ArrowRightLeft,
  Package,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  MapPin,
  Search,
  FilterX,
  Eye,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoAsset } from '../../types';
import { DEMO_DISTRICTS } from '../../data/demoData';
import {
  Badge,
  ChartCard,
  DemoDataBanner,
  DetailDrawer,
  EmptyState,
  FieldError,
  KpiCard,
  Modal,
  Notice,
  PageHeader,
  PaginationBar,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import { ForbiddenPage, NotFoundPage } from '../system/SystemStatePages';
import { filterRecordsByScope } from '../../utils/rbac';

const PAGE_SIZE = 5;

export const AssetsPage: React.FC = () => {
  const {
    assets,
    setAssets,
    hasPerm,
    notify,
    session,
    recordAuditDemo,
    effectiveScope,
    roleKey,
    role,
    canAccessRecord,
  } = useApp();
  const chart = useChartTheme();
  const [searchParams] = useSearchParams();
  const recordParam = searchParams.get('record')?.trim() || '';
  const loggedBlockedRef = useRef<string>('');

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const scopedAssets = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, assets, (a) => ({
        module: 'assets',
        district: a.district,
        society: a.society,
        pacs: a.pacs,
      })),
    [assets, scopeSubject],
  );

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [districtFilter, setDistrictFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<string>('assetId');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState<number>(1);

  const [selected, setSelected] = useState<DemoAsset | null>(null);
  const [activeActionTab, setActiveActionTab] = useState<'overview' | 'transfer' | 'status'>('overview');

  // Allocate / Transfer form state (assets:forward)
  const [transferToLocation, setTransferToLocation] = useState<string>('');
  const [transferToOfficer, setTransferToOfficer] = useState<string>('');
  const [transferMode, setTransferMode] = useState<'ALLOCATED' | 'TRANSFERRED'>('TRANSFERRED');
  const [transferRemarks, setTransferRemarks] = useState<string>('');
  const [transferErrors, setTransferErrors] = useState<Record<string, string>>({});

  // Ordinary Status Update state (assets:update -> ACTIVE / ALLOCATED / DAMAGED only)
  const [statusChoice, setStatusChoice] = useState<'ACTIVE' | 'ALLOCATED' | 'DAMAGED'>('DAMAGED');
  const [statusRemarks, setStatusRemarks] = useState<string>('');
  const [statusErrors, setStatusErrors] = useState<Record<string, string>>({});

  // Privileged Disposal Modal state (assets:dispose -> strictly isolated)
  const [disposeTarget, setDisposeTarget] = useState<DemoAsset | null>(null);
  const [disposeReason, setDisposeReason] = useState<string>('');
  const [disposeOrderRef, setDisposeOrderRef] = useState<string>('');
  const [disposeErrors, setDisposeErrors] = useState<Record<string, string>>({});

  // ?record=<id> lookup check across full dataset + cross-scope 403 guard
  const matchedRecord = useMemo(() => {
    if (!recordParam) return undefined;
    return assets.find(
      (a) => a.id.toLowerCase() === recordParam.toLowerCase() || a.assetId.toLowerCase() === recordParam.toLowerCase(),
    );
  }, [assets, recordParam]);

  const isRecordAuthorized = useMemo(() => {
    if (!matchedRecord) return true;
    return canAccessRecord({
      module: 'assets',
      district: matchedRecord.district,
      society: matchedRecord.society,
      pacs: matchedRecord.pacs,
    });
  }, [canAccessRecord, matchedRecord]);

  useEffect(() => {
    if (recordParam && matchedRecord && !isRecordAuthorized && session) {
      const dedupKey = `${recordParam}:${session.loginId}:${session.sessionRef ?? ''}`;
      if (loggedBlockedRef.current !== dedupKey) {
        loggedBlockedRef.current = dedupKey;
        recordAuditDemo({
          actor: session.fullName,
          actorUserId: session.loginId,
          loginId: session.loginId,
          role: session.roleKey,
          eventType: 'ACCESS_DENIED',
          module: 'Asset Inventory',
          action: 'DEMO_UNAUTHORIZED_RECORD',
          recordRef: matchedRecord.assetId,
          outcome: 'DENIED',
          sessionRef: session.sessionRef,
          previousValue: 'authorized_only',
          updatedValue: '403_CROSS_SCOPE_BLOCKED',
        });
      }
    }
  }, [isRecordAuthorized, matchedRecord, recordAuditDemo, recordParam, session]);

  useEffect(() => {
    if (matchedRecord && isRecordAuthorized) {
      setSelected(matchedRecord);
      setActiveActionTab('overview');
    } else if (recordParam && !isRecordAuthorized) {
      setSelected(null);
    }
  }, [isRecordAuthorized, matchedRecord, recordParam]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, districtFilter, categoryFilter, search]);

  const statusColorMap: Record<string, string> = useMemo(
    () => ({
      ACTIVE: chart.emerald,
      ALLOCATED: chart.info,
      TRANSFERRED: chart.teal,
      DAMAGED: chart.warning,
      DISPOSED: chart.danger,
    }),
    [chart],
  );

  const counts = useMemo(
    () => ({
      active: scopedAssets.filter((a) => a.status === 'ACTIVE').length,
      allocated: scopedAssets.filter((a) => a.status === 'ALLOCATED').length,
      transferred: scopedAssets.filter((a) => a.status === 'TRANSFERRED').length,
      damaged: scopedAssets.filter((a) => a.status === 'DAMAGED').length,
      disposed: scopedAssets.filter((a) => a.status === 'DISPOSED').length,
    }),
    [scopedAssets],
  );

  const districts = useMemo(() => {
    const fromMaster = DEMO_DISTRICTS.map((d) => d.name.replace(' (Demo)', '')).filter((dist) =>
      scopedAssets.some((a) => a.district === dist),
    );
    const fromAssets = scopedAssets.map((a) => a.district);
    return Array.from(new Set([...fromMaster, ...fromAssets]));
  }, [scopedAssets]);

  const categories = useMemo(
    () => Array.from(new Set(scopedAssets.map((a) => a.category))),
    [scopedAssets],
  );

  const statusPie = useMemo(
    () =>
      [
        { name: 'ACTIVE', value: counts.active },
        { name: 'ALLOCATED', value: counts.allocated },
        { name: 'TRANSFERRED', value: counts.transferred },
        { name: 'DAMAGED', value: counts.damaged },
        { name: 'DISPOSED', value: counts.disposed },
      ].filter((d) => d.value > 0),
    [counts],
  );

  const byCategory = useMemo(() => {
    const map: Record<string, number> = {};
    scopedAssets.forEach((a) => {
      map[a.category] = (map[a.category] || 0) + a.quantity;
    });
    return Object.entries(map).map(([category, qty]) => ({ category, qty }));
  }, [scopedAssets]);

  const byLocation = useMemo(() => {
    const map: Record<string, { district: string; units: number; records: number }> = {};
    scopedAssets.forEach((a) => {
      if (!map[a.district]) {
        map[a.district] = { district: a.district, units: 0, records: 0 };
      }
      map[a.district].units += a.quantity;
      map[a.district].records += 1;
    });
    return Object.values(map);
  }, [scopedAssets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedAssets.filter((a) => {
      const sOk = statusFilter === 'ALL' || a.status === statusFilter;
      const dOk = districtFilter === 'ALL' || a.district === districtFilter;
      const cOk = categoryFilter === 'ALL' || a.category === categoryFilter;
      const tOk =
        !q ||
        `${a.assetId} ${a.name} ${a.category} ${a.location} ${a.district} ${a.pacs} ${a.assignedTo}`
          .toLowerCase()
          .includes(q);
      return sOk && dOk && cOk && tOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortKey === 'quantity') {
        return sortDir === 'asc' ? a.quantity - b.quantity : b.quantity - a.quantity;
      }
      const va = String(a[sortKey as keyof DemoAsset] ?? '').toLowerCase();
      const vb = String(b[sortKey as keyof DemoAsset] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedAssets, statusFilter, districtFilter, categoryFilter, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );

  if (recordParam && !matchedRecord) {
    return <NotFoundPage recordRef={recordParam} moduleLabel="Asset Inventory" moduleListPath="/assets" />;
  }
  if (recordParam && matchedRecord && !isRecordAuthorized) {
    return <ForbiddenPage />;
  }

  const handleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const openManageDrawer = (asset: DemoAsset) => {
    setSelected(asset);
    setActiveActionTab('overview');
    setTransferToLocation('');
    setTransferToOfficer('');
    setTransferRemarks('');
    setTransferErrors({});
    setStatusChoice(asset.status === 'DAMAGED' ? 'ACTIVE' : 'DAMAGED');
    setStatusRemarks('');
    setStatusErrors({});
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (!transferToLocation.trim()) errs.location = 'Target location / unit is required.';
    if (!transferToOfficer.trim()) errs.officer = 'Receiving officer name is required.';
    if (!transferRemarks.trim()) errs.remarks = 'Movement remarks are required for audit tracking.';
    setTransferErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const actor = session?.fullName || 'Current Demo User';
    const now = new Date().toISOString().slice(0, 10);
    const updatedAsset: DemoAsset = {
      ...selected,
      location: transferToLocation.trim(),
      assignedTo: transferToOfficer.trim(),
      status: transferMode,
      remarks: transferRemarks.trim(),
      movements: [
        ...selected.movements,
        {
          at: now,
          type: transferMode === 'ALLOCATED' ? 'ALLOCATION' : 'TRANSFER',
          from: selected.location,
          to: `${transferToLocation.trim()} (${transferToOfficer.trim()})`,
          by: actor,
          remarks: transferRemarks.trim(),
        },
      ],
    };

    setAssets((prev) => prev.map((a) => (a.id === selected.id ? updatedAsset : a)));
    recordAuditDemo({
      actor,
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'Asset Inventory',
      action: transferMode === 'ALLOCATED' ? 'ASSET_ALLOCATED' : 'ASSET_TRANSFERRED',
      recordRef: selected.assetId,
      outcome: 'SUCCESS',
      previousValue: `${selected.location} (${selected.status})`,
      updatedValue: `${transferToLocation.trim()} (${transferMode})`,
    });
    setSelected(updatedAsset);
    setActiveActionTab('overview');
    setTransferToLocation('');
    setTransferToOfficer('');
    setTransferRemarks('');
    notify(`Simulated: ${selected.assetId} ${transferMode.toLowerCase()} to ${transferToLocation.trim()} (assets:forward).`);
  };

  const handleStatusUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (!statusRemarks.trim()) {
      errs.remarks = 'Please provide operational remarks explaining the status change.';
    } else if (statusChoice === selected.status) {
      errs.status = `Asset is already in ${selected.status} status. Select a different operational status.`;
    }
    setStatusErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const actor = session?.fullName || 'Current Demo User';
    const now = new Date().toISOString().slice(0, 10);
    const updatedAsset: DemoAsset = {
      ...selected,
      status: statusChoice,
      remarks: statusRemarks.trim(),
      movements: [
        ...selected.movements,
        {
          at: now,
          type: 'STATUS_CHANGE',
          from: selected.status,
          to: statusChoice,
          by: actor,
          remarks: statusRemarks.trim(),
        },
      ],
    };

    setAssets((prev) => prev.map((a) => (a.id === selected.id ? updatedAsset : a)));
    recordAuditDemo({
      actor,
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'Asset Inventory',
      action: 'ASSET_STATUS_UPDATED',
      recordRef: selected.assetId,
      outcome: 'SUCCESS',
      previousValue: selected.status,
      updatedValue: statusChoice,
    });
    setSelected(updatedAsset);
    setActiveActionTab('overview');
    setStatusRemarks('');
    notify(`Simulated: ${selected.assetId} updated to ${statusChoice} (assets:update — excludes DISPOSED).`);
  };

  const handleDisposeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!disposeTarget) return;
    const errs: Record<string, string> = {};
    if (!disposeOrderRef.trim()) {
      errs.orderRef = 'Condemnation / approval order reference is required.';
    }
    if (!disposeReason.trim() || disposeReason.trim().length < 8) {
      errs.reason = 'Mandatory disposal condemnation reason must be at least 8 characters.';
    }
    setDisposeErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const actor = session?.fullName || 'Current Demo User';
    const now = new Date().toISOString().slice(0, 10);
    const fullRemark = `[${disposeOrderRef.trim()}] ${disposeReason.trim()}`;
    const disposedAsset: DemoAsset = {
      ...disposeTarget,
      status: 'DISPOSED',
      remarks: `Disposed: ${fullRemark}`,
      movements: [
        ...disposeTarget.movements,
        {
          at: now,
          type: 'DISPOSAL',
          from: disposeTarget.status,
          to: 'DISPOSED',
          by: actor,
          remarks: fullRemark,
        },
      ],
    };

    setAssets((prev) => prev.map((a) => (a.id === disposeTarget.id ? disposedAsset : a)));
    recordAuditDemo({
      actor,
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'Asset Inventory',
      action: 'ASSET_DISPOSED_PRIVILEGED',
      recordRef: disposeTarget.assetId,
      outcome: 'SUCCESS',
      previousValue: disposeTarget.status,
      updatedValue: `DISPOSED (${disposeOrderRef.trim()})`,
    });
    notify(`Simulated: Privileged disposal executed for ${disposeTarget.assetId} (assets:dispose + audit_logs).`);
    setDisposeTarget(null);
    setDisposeReason('');
    setDisposeOrderRef('');
    setDisposeErrors({});
    setSelected(disposedAsset);
  };

  const clearAllFilters = () => {
    setStatusFilter('ALL');
    setDistrictFilter('ALL');
    setCategoryFilter('ALL');
    setSearch('');
  };

  const hasActiveFilters =
    statusFilter !== 'ALL' || districtFilter !== 'ALL' || categoryFilter !== 'ALL' || search.trim() !== '';

  return (
    <>
      <PageHeader
        title="Asset Lifecycle, Custody & Disposal Workspace"
        subtitle="FR-057–FR-064 · Allocation, movement & isolated privileged disposal (CNF-04)"
        actions={<DemoDataBanner />}
      />

      <Notice variant="info">
        <strong>Governance (CNF-04):</strong> Ordinary status updates (<code>assets:update</code>) only permit{' '}
        <code>ACTIVE</code>, <code>ALLOCATED</code>, or <code>DAMAGED</code>. Asset disposal requires the isolated{' '}
        <strong><code>assets:dispose</code></strong> modal, mandatory condemnation justification, and immutable audit logging.
      </Notice>

      <div className="kpi-grid cols-3">
        <KpiCard
          label="Total Asset Lots"
          value={scopedAssets.length}
          meta={`${scopedAssets.reduce((acc, a) => acc + a.quantity, 0)} total units · Click to show all`}
          icon={<Package size={18} />}
          accent={chart.teal}
          active={statusFilter === 'ALL'}
          onClick={() => setStatusFilter('ALL')}
        />
        <KpiCard
          label="Active"
          value={counts.active}
          meta="Operational units"
          icon={<CheckCircle2 size={18} />}
          accent={chart.emerald}
          active={statusFilter === 'ACTIVE'}
          onClick={() => setStatusFilter(statusFilter === 'ACTIVE' ? 'ALL' : 'ACTIVE')}
        />
        <KpiCard
          label="Allocated"
          value={counts.allocated}
          meta="Assigned to desks/PACS"
          icon={<UserCheck size={18} />}
          accent={chart.info}
          active={statusFilter === 'ALLOCATED'}
          onClick={() => setStatusFilter(statusFilter === 'ALLOCATED' ? 'ALL' : 'ALLOCATED')}
        />
        <KpiCard
          label="Transferred"
          value={counts.transferred}
          meta="Moved across locations"
          icon={<ArrowRightLeft size={18} />}
          accent={chart.primary}
          active={statusFilter === 'TRANSFERRED'}
          onClick={() => setStatusFilter(statusFilter === 'TRANSFERRED' ? 'ALL' : 'TRANSFERRED')}
        />
        <KpiCard
          label="Damaged"
          value={counts.damaged}
          meta="Pending repair / review"
          icon={<AlertTriangle size={18} />}
          accent={chart.warning}
          active={statusFilter === 'DAMAGED'}
          onClick={() => setStatusFilter(statusFilter === 'DAMAGED' ? 'ALL' : 'DAMAGED')}
        />
        <KpiCard
          label="Disposed"
          value={counts.disposed}
          meta="Condemned via assets:dispose"
          icon={<Trash2 size={18} />}
          accent={chart.danger}
          active={statusFilter === 'DISPOSED'}
          onClick={() => setStatusFilter(statusFilter === 'DISPOSED' ? 'ALL' : 'DISPOSED')}
        />
      </div>

      {/* 3-Chart Lifecycle & Category Analytical Strip */}
      <div className="grid-3">
        <ChartCard title="Asset Lifecycle Mix" subtitle="Click slice to filter status" height={225}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={statusPie}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="48%"
                innerRadius={44}
                outerRadius={74}
                paddingAngle={3}
                onClick={(d) => setStatusFilter((prev) => (prev === d.name ? 'ALL' : d.name))}
                style={{ cursor: 'pointer' }}
                isAnimationActive
              >
                {statusPie.map((e) => (
                  <Cell key={e.name} fill={statusColorMap[e.name] || chart.primary} />
                ))}
              </Pie>
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11.5 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Quantity by Category" subtitle="Click bar to filter category" height={225}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byCategory}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="category" tick={{ fill: chart.axisText, fontSize: 11.5 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11.5 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Bar
                dataKey="qty"
                name="Units"
                fill={chart.emerald}
                radius={[5, 5, 0, 0]}
                style={{ cursor: 'pointer' }}
                onClick={(data) => {
                  const cat = data?.category as string | undefined;
                  if (cat) setCategoryFilter((prev) => (prev === cat ? 'ALL' : cat));
                }}
                isAnimationActive
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Custody by District" subtitle="Click district bar to drill down" height={225}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byLocation}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="district" tick={{ fill: chart.axisText, fontSize: 11.5 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11.5 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11.5 }} />
              <Bar
                dataKey="units"
                name="Total Units"
                fill={chart.primary}
                radius={[5, 5, 0, 0]}
                style={{ cursor: 'pointer' }}
                onClick={(data) => {
                  const dist = data?.district as string | undefined;
                  if (dist) setDistrictFilter((prev) => (prev === dist ? 'ALL' : dist));
                }}
                isAnimationActive
              />
              <Bar dataKey="records" name="Asset Lots" fill={chart.teal} radius={[5, 5, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Inventory Register Card */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <h3 className="card-title">Asset Register &amp; Custody Ledger</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
              Showing {filtered.length} of {scopedAssets.length} scoped asset records
            </div>
          </div>
          {hasActiveFilters && (
            <button type="button" className="btn btn-sm" onClick={clearAllFilters}>
              <FilterX size={13} /> Clear Filters
            </button>
          )}
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 320 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }}
              aria-hidden="true"
            />
            <input
              className="input"
              style={{ paddingLeft: 30, width: '100%' }}
              placeholder="Search asset ID, name, location, custodian..."
              aria-label="Search assets"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="ALLOCATED">Allocated</option>
            <option value="TRANSFERRED">Transferred</option>
            <option value="DAMAGED">Damaged</option>
            <option value="DISPOSED">Disposed</option>
          </select>

          <select
            className="select"
            aria-label="Filter by district"
            value={districtFilter}
            onChange={(e) => setDistrictFilter(e.target.value)}
          >
            <option value="ALL">All Districts</option>
            {districts.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        {paginated.length === 0 ? (
          <EmptyState
            title="No matching assets found"
            description="Adjust your search query or reset status, district, and category filters."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={clearAllFilters}>
                Reset All Filters
              </button>
            }
          />
        ) : (
          <>
            <div className="desktop-table-wrap table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label="Asset ID" sortKey="assetId" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Asset Name" sortKey="name" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Category" sortKey="category" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Qty" sortKey="quantity" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Location & District" sortKey="district" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Assigned Custodian" sortKey="assignedTo" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Status" sortKey="status" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.map((a) => (
                    <tr key={a.id}>
                      <td><strong><code>{a.assetId}</code></strong></td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{a.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Purchased {a.purchaseDate}</div>
                      </td>
                      <td>{a.category}</td>
                      <td>{a.quantity}</td>
                      <td>
                        <div>{a.location}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{a.district} · {a.pacs}</div>
                      </td>
                      <td>{a.assignedTo}</td>
                      <td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-sm" onClick={() => openManageDrawer(a)}>
                            <Eye size={13} /> Inspect
                          </button>
                          {a.status !== 'DISPOSED' && hasPerm('assets:dispose') && (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => {
                                setDisposeTarget(a);
                                setDisposeReason('');
                                setDisposeOrderRef('');
                                setDisposeErrors({});
                              }}
                            >
                              <Trash2 size={13} /> Dispose
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {paginated.map((a) => (
                <div className="mobile-data-card" key={a.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong><code>{a.assetId}</code></strong>
                    <Badge variant={statusVariant(a.status)}>{a.status}</Badge>
                  </div>
                  <div style={{ fontWeight: 600 }}>{a.name} · Qty {a.quantity}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <MapPin size={12} /> {a.location} ({a.district})
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>Custodian: {a.assignedTo}</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                    <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => openManageDrawer(a)}>
                      <Eye size={13} /> Inspect / Manage
                    </button>
                    {a.status !== 'DISPOSED' && hasPerm('assets:dispose') && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          setDisposeTarget(a);
                          setDisposeReason('');
                          setDisposeOrderRef('');
                          setDisposeErrors({});
                        }}
                      >
                        <Trash2 size={13} /> Dispose
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Asset Lifecycle, Custody, Transfer & Ordinary Status Update Slide-Over DetailDrawer */}
      <DetailDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        wide
        title={selected ? `${selected.assetId} — ${selected.name}` : ''}
        subtitle={selected ? `${selected.category} · ${selected.quantity} units · Purchased ${selected.purchaseDate}` : undefined}
        badge={selected ? <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge> : undefined}
        footer={
          selected ? (
            <>
              {selected.status !== 'DISPOSED' && hasPerm('assets:dispose') && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    setDisposeTarget(selected);
                    setDisposeReason('');
                    setDisposeOrderRef('');
                    setDisposeErrors({});
                  }}
                >
                  <ShieldAlert size={13} /> Privileged Disposal (assets:dispose)
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>
                Close
              </button>
            </>
          ) : undefined
        }
      >
        {selected && (
          <>
            <div className="error-diff-grid">
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Location &amp; Jurisdiction
                </div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>{selected.location}</div>
                <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                  {selected.district} · {selected.society} · {selected.pacs}
                </div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Custody &amp; Remarks
                </div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>{selected.assignedTo}</div>
                <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>{selected.remarks}</div>
              </div>
            </div>

            {selected.status !== 'DISPOSED' && (
              <>
                <div className="tabs" style={{ marginBottom: 4 }}>
                  <button
                    type="button"
                    className={`tab-btn ${activeActionTab === 'overview' ? 'active' : ''}`}
                    onClick={() => setActiveActionTab('overview')}
                  >
                    Movement History ({selected.movements.length})
                  </button>
                  {hasPerm('assets:forward') && (
                    <button
                      type="button"
                      className={`tab-btn ${activeActionTab === 'transfer' ? 'active' : ''}`}
                      onClick={() => setActiveActionTab('transfer')}
                    >
                      Transfer (assets:forward)
                    </button>
                  )}
                  {hasPerm('assets:update') && (
                    <button
                      type="button"
                      className={`tab-btn ${activeActionTab === 'status' ? 'active' : ''}`}
                      onClick={() => setActiveActionTab('status')}
                    >
                      Update Status (No Dispose)
                    </button>
                  )}
                </div>

                {activeActionTab === 'transfer' && hasPerm('assets:forward') && (
                  <form onSubmit={handleTransferSubmit} className="form-grid" noValidate>
                    <div className="form-field">
                      <label className="form-label" htmlFor="ast-transfer-mode">Movement Type *</label>
                      <select
                        id="ast-transfer-mode"
                        className="select"
                        value={transferMode}
                        onChange={(e) => setTransferMode(e.target.value as 'ALLOCATED' | 'TRANSFERRED')}
                      >
                        <option value="ALLOCATED">Allocate to Desk / PACS (ALLOCATED)</option>
                        <option value="TRANSFERRED">Transfer Location (TRANSFERRED)</option>
                      </select>
                    </div>
                    <div className="form-field">
                      <label className="form-label" htmlFor="ast-transfer-loc">Destination Location / Unit *</label>
                      <input
                        id="ast-transfer-loc"
                        className={`input ${transferErrors.location ? 'input-invalid' : ''}`}
                        value={transferToLocation}
                        onChange={(e) => {
                          setTransferToLocation(e.target.value);
                          setTransferErrors((prev) => ({ ...prev, location: '' }));
                        }}
                        placeholder="e.g., Greenfield PACS-101 Reception"
                      />
                      <FieldError error={transferErrors.location} />
                    </div>
                    <div className="form-field">
                      <label className="form-label" htmlFor="ast-transfer-off">Receiving Officer / Custodian *</label>
                      <input
                        id="ast-transfer-off"
                        className={`input ${transferErrors.officer ? 'input-invalid' : ''}`}
                        value={transferToOfficer}
                        onChange={(e) => {
                          setTransferToOfficer(e.target.value);
                          setTransferErrors((prev) => ({ ...prev, officer: '' }));
                        }}
                        placeholder="e.g., Suresh Verma (Demo)"
                      />
                      <FieldError error={transferErrors.officer} />
                    </div>
                    <div className="form-field">
                      <label className="form-label" htmlFor="ast-transfer-rem">Movement Remarks *</label>
                      <input
                        id="ast-transfer-rem"
                        className={`input ${transferErrors.remarks ? 'input-invalid' : ''}`}
                        value={transferRemarks}
                        onChange={(e) => {
                          setTransferRemarks(e.target.value);
                          setTransferErrors((prev) => ({ ...prev, remarks: '' }));
                        }}
                        placeholder="Handover reference or reason..."
                      />
                      <FieldError error={transferErrors.remarks} />
                    </div>
                    <div className="form-field full">
                      <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                        <ArrowRightLeft size={14} /> Confirm {transferMode === 'ALLOCATED' ? 'Allocation' : 'Transfer'}
                      </button>
                    </div>
                  </form>
                )}

                {activeActionTab === 'status' && hasPerm('assets:update') && (
                  <form onSubmit={handleStatusUpdate} className="form-grid" noValidate>
                    <Notice variant="warning">
                      <code>assets:update</code> strictly excludes <code>DISPOSED</code>. To condemn/dispose an asset, use the separate Privileged Disposal button below.
                    </Notice>
                    <div className="form-field">
                      <label className="form-label" htmlFor="ast-status-choice">Operational Status *</label>
                      <select
                        id="ast-status-choice"
                        className={`select ${statusErrors.status ? 'input-invalid' : ''}`}
                        value={statusChoice}
                        onChange={(e) => {
                          setStatusChoice(e.target.value as 'ACTIVE' | 'ALLOCATED' | 'DAMAGED');
                          setStatusErrors((prev) => ({ ...prev, status: '' }));
                        }}
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="ALLOCATED">ALLOCATED</option>
                        <option value="DAMAGED">DAMAGED</option>
                      </select>
                      <FieldError error={statusErrors.status} />
                    </div>
                    <div className="form-field">
                      <label className="form-label" htmlFor="ast-status-rem">Status Change Remarks *</label>
                      <input
                        id="ast-status-rem"
                        className={`input ${statusErrors.remarks ? 'input-invalid' : ''}`}
                        value={statusRemarks}
                        onChange={(e) => {
                          setStatusRemarks(e.target.value);
                          setStatusErrors((prev) => ({ ...prev, remarks: '' }));
                        }}
                        placeholder="Inspection note or repair reference..."
                      />
                      <FieldError error={statusErrors.remarks} />
                    </div>
                    <div className="form-field full">
                      <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                        Save Operational Status
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}

            {(activeActionTab === 'overview' || selected.status === 'DISPOSED') && (
              <div>
                <h4 style={{ margin: '6px 0 10px' }}>Movement &amp; Custody Timeline</h4>
                <div className="timeline">
                  {selected.movements.map((m, i) => (
                    <div className="timeline-item" key={i}>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                        {m.type} · {m.from} → {m.to}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {m.at} · {m.by} — {m.remarks}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </DetailDrawer>

      {/* Isolated Privileged Disposal Modal (CNF-04 / assets:dispose) */}
      <Modal
        open={Boolean(disposeTarget)}
        onClose={() => {
          setDisposeTarget(null);
          setDisposeReason('');
          setDisposeOrderRef('');
          setDisposeErrors({});
        }}
        title={disposeTarget ? `Privileged Asset Disposal — ${disposeTarget.assetId}` : 'Privileged Asset Disposal'}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDisposeTarget(null);
                setDisposeReason('');
                setDisposeOrderRef('');
                setDisposeErrors({});
              }}
            >
              Cancel
            </button>
            <button type="submit" form="asset-dispose-form" className="btn btn-danger">
              <Trash2 size={14} /> Confirm Disposal (assets:dispose)
            </button>
          </>
        }
      >
        <Notice variant="danger">
          <strong>Separated Privileged Operation (CNF-04):</strong> Executing <code>assets:dispose</code> permanently marks{' '}
          <code>{disposeTarget?.assetId}</code> as <code>DISPOSED</code>, appends a <code>DISPOSAL</code> movement, and writes an immutable audit log.
        </Notice>
        <form id="asset-dispose-form" onSubmit={handleDisposeSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="dispose-order-ref">Approval / Condemnation Order Reference *</label>
            <input
              id="dispose-order-ref"
              className={`input ${disposeErrors.orderRef ? 'input-invalid' : ''}`}
              value={disposeOrderRef}
              onChange={(e) => {
                setDisposeOrderRef(e.target.value);
                setDisposeErrors((prev) => ({ ...prev, orderRef: '' }));
              }}
              placeholder="e.g., COND-2026-EP-09"
            />
            <FieldError error={disposeErrors.orderRef} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="dispose-reason">Mandatory Condemnation Reason *</label>
            <textarea
              id="dispose-reason"
              className={`textarea ${disposeErrors.reason ? 'input-invalid' : ''}`}
              value={disposeReason}
              onChange={(e) => {
                setDisposeReason(e.target.value);
                setDisposeErrors((prev) => ({ ...prev, reason: '' }));
              }}
              placeholder="Enter technical board condemnation finding / unserviceable justification..."
            />
            <FieldError error={disposeErrors.reason} />
          </div>
        </form>
      </Modal>
    </>
  );
};
