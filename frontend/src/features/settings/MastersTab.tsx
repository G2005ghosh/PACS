import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Edit3,
  Eye,
  Landmark,
  Layers,
  MapPin,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { ApiClientError } from '../../services/apiClient';
import {
  mastersApi,
  type DepartmentDto,
  type DepartmentLevel,
  type DistrictDto,
  type MasterStatus,
  type PacsDto,
  type SocietyDto,
} from '../../services/mastersApi';
import {
  Badge,
  DetailDrawer,
  EmptyState,
  Modal,
  Notice,
  PaginationBar,
  SkeletonBlock,
  statusVariant,
} from '../../components/UI';
import { formatAuditTimestampDisplay } from '../../utils/dateTime';

type MasterKind = 'DISTRICTS' | 'SOCIETIES' | 'PACS' | 'DEPARTMENTS';
type AnyMaster = DistrictDto | SocietyDto | PacsDto | DepartmentDto;

const LEVELS: DepartmentLevel[] = ['CENTRAL', 'DISTRICT', 'SOCIETY', 'PACS'];

export const MastersTab: React.FC = () => {
  const { hasPerm, isCentralAdmin, notify } = useApp();
  const canCreate = isCentralAdmin || hasPerm('masters:create');
  const canUpdate = isCentralAdmin || hasPerm('masters:update');
  const canUpdatePacs = isCentralAdmin || hasPerm('pacs:update_profile');
  const canChangePacsStatus = isCentralAdmin || hasPerm('pacs:change_status');

  const [kind, setKind] = useState<MasterKind>('DISTRICTS');
  const [page, setPage] = useState(1);
  const limit = 10;

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MasterStatus>('ALL');
  const [districtFilter, setDistrictFilter] = useState('');
  const [societyFilter, setSocietyFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | DepartmentLevel>('ALL');

  const [districts, setDistricts] = useState<DistrictDto[]>([]);
  const [societies, setSocieties] = useState<SocietyDto[]>([]);
  const [pacsList, setPacsList] = useState<PacsDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [total, setTotal] = useState(0);

  // Reference lists for dropdowns & name lookup
  const [allDistricts, setAllDistricts] = useState<DistrictDto[]>([]);
  const [allSocieties, setAllSocieties] = useState<SocietyDto[]>([]);
  const [allPacs, setAllPacs] = useState<PacsDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Drawer
  const [detailItem, setDetailItem] = useState<AnyMaster | null>(null);

  // Create / Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AnyMaster | null>(null);
  const [fCode, setFCode] = useState('');
  const [fName, setFName] = useState('');
  const [fStateCode, setFStateCode] = useState('');
  const [fRegNo, setFRegNo] = useState('');
  const [fDescription, setFDescription] = useState('');
  const [fLevel, setFLevel] = useState<DepartmentLevel>('CENTRAL');
  const [fDistrictId, setFDistrictId] = useState('');
  const [fSocietyId, setFSocietyId] = useState('');
  const [fPacsId, setFPacsId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Status Change Modal
  const [statusTarget, setStatusTarget] = useState<AnyMaster | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [changingStatus, setChangingStatus] = useState(false);

  const districtNameMap = useMemo(
    () => new Map(allDistricts.map((d) => [d.id, `${d.name} (${d.code})`])),
    [allDistricts],
  );
  const societyNameMap = useMemo(
    () => new Map(allSocieties.map((s) => [s.id, `${s.name} (${s.code})`])),
    [allSocieties],
  );

  const activeDistricts = useMemo(
    () => allDistricts.filter((d) => d.status === 'ACTIVE'),
    [allDistricts],
  );
  const societiesForFormDistrict = useMemo(
    () =>
      allSocieties.filter(
        (s) => s.status === 'ACTIVE' && (!fDistrictId || s.districtId === fDistrictId),
      ),
    [allSocieties, fDistrictId],
  );
  const pacsForFormSociety = useMemo(
    () =>
      allPacs.filter(
        (p) => p.status === 'ACTIVE' && (!fSocietyId || p.societyId === fSocietyId),
      ),
    [allPacs, fSocietyId],
  );
  const societiesForFilterDistrict = useMemo(
    () =>
      allSocieties.filter((s) => !districtFilter || s.districtId === districtFilter),
    [allSocieties, districtFilter],
  );

  const loadRefs = useCallback(async () => {
    try {
      const [dRes, sRes, pRes] = await Promise.all([
        mastersApi.listDistricts({ page: 1, limit: 100 }),
        mastersApi.listSocieties({ page: 1, limit: 100 }),
        mastersApi.listPacs({ page: 1, limit: 100 }),
      ]);
      setAllDistricts(dRes.districts);
      setAllSocieties(sRes.societies);
      setAllPacs(pRes.pacs);
    } catch {
      // Non-fatal: main table loader reports primary error
    }
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const common = {
        page,
        limit,
        search: searchQuery || undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
      };
      if (kind === 'DISTRICTS') {
        const res = await mastersApi.listDistricts(common);
        setDistricts(res.districts);
        setTotal(res.meta.total ?? res.districts.length);
      } else if (kind === 'SOCIETIES') {
        const res = await mastersApi.listSocieties({
          ...common,
          districtId: districtFilter || undefined,
        });
        setSocieties(res.societies);
        setTotal(res.meta.total ?? res.societies.length);
      } else if (kind === 'PACS') {
        const res = await mastersApi.listPacs({
          ...common,
          districtId: districtFilter || undefined,
          societyId: societyFilter || undefined,
        });
        setPacsList(res.pacs);
        setTotal(res.meta.total ?? res.pacs.length);
      } else {
        const res = await mastersApi.listDepartments({
          ...common,
          districtId: districtFilter || undefined,
          level: levelFilter !== 'ALL' ? levelFilter : undefined,
        });
        setDepartments(res.departments);
        setTotal(res.meta.total ?? res.departments.length);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Unable to load master registry data from backend.',
      );
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [districtFilter, kind, levelFilter, page, searchQuery, societyFilter, statusFilter]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const switchKind = (next: MasterKind) => {
    setKind(next);
    setPage(1);
    setSearchInput('');
    setSearchQuery('');
    setStatusFilter('ALL');
    setDistrictFilter('');
    setSocietyFilter('');
    setLevelFilter('ALL');
    setDetailItem(null);
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearchQuery('');
    setStatusFilter('ALL');
    setDistrictFilter('');
    setSocietyFilter('');
    setLevelFilter('ALL');
    setPage(1);
  };

  const openCreate = () => {
    setEditingItem(null);
    setFCode('');
    setFName('');
    setFStateCode('');
    setFRegNo('');
    setFDescription('');
    setFLevel('CENTRAL');
    setFDistrictId('');
    setFSocietyId('');
    setFPacsId('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (item: AnyMaster) => {
    setEditingItem(item);
    setFCode(item.code);
    setFName(item.name);
    setFStateCode('stateCode' in item ? (item.stateCode ?? '') : '');
    setFRegNo('registrationNumber' in item ? (item.registrationNumber ?? '') : '');
    setFDescription('description' in item ? item.description : '');
    setFLevel('level' in item ? item.level : 'CENTRAL');
    setFDistrictId('districtId' in item && item.districtId ? item.districtId : '');
    setFSocietyId('societyId' in item && item.societyId ? item.societyId : '');
    setFPacsId('pacsId' in item && item.pacsId ? item.pacsId : '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const code = fCode.trim().toUpperCase();
      const name = fName.trim();
      if (kind === 'DISTRICTS') {
        if (editingItem) {
          await mastersApi.updateDistrict(editingItem.id, {
            code,
            name,
            stateCode: fStateCode.trim().toUpperCase() || null,
            expectedVersion: editingItem.version,
          });
          notify(`Updated district "${code}".`);
        } else {
          await mastersApi.createDistrict({
            code,
            name,
            ...(fStateCode.trim() ? { stateCode: fStateCode.trim().toUpperCase() } : {}),
          });
          notify(`Created district "${code}".`);
        }
      } else if (kind === 'SOCIETIES') {
        if (!fDistrictId) {
          setFormError('Select an active District.');
          setSaving(false);
          return;
        }
        if (editingItem) {
          await mastersApi.updateSociety(editingItem.id, {
            code,
            name,
            registrationNumber: fRegNo.trim() || null,
            districtId: fDistrictId,
            expectedVersion: editingItem.version,
          });
          notify(`Updated society "${code}".`);
        } else {
          await mastersApi.createSociety({
            code,
            name,
            districtId: fDistrictId,
            ...(fRegNo.trim() ? { registrationNumber: fRegNo.trim() } : {}),
          });
          notify(`Created society "${code}".`);
        }
      } else if (kind === 'PACS') {
        if (!fDistrictId || !fSocietyId) {
          setFormError('Select both an active District and an active Society.');
          setSaving(false);
          return;
        }
        if (editingItem) {
          await mastersApi.updatePacsProfile(editingItem.id, {
            code,
            name,
            registrationNumber: fRegNo.trim() || null,
            districtId: fDistrictId,
            societyId: fSocietyId,
            expectedVersion: editingItem.version,
          });
          notify(`Updated PACS profile "${code}".`);
        } else {
          await mastersApi.createPacs({
            code,
            name,
            districtId: fDistrictId,
            societyId: fSocietyId,
            ...(fRegNo.trim() ? { registrationNumber: fRegNo.trim() } : {}),
          });
          notify(`Created PACS "${code}".`);
        }
      } else {
        if (editingItem) {
          await mastersApi.updateDepartment(editingItem.id, {
            code,
            name,
            description: fDescription.trim(),
            level: fLevel,
            districtId: fDistrictId || null,
            societyId: fSocietyId || null,
            pacsId: fPacsId || null,
            expectedVersion: editingItem.version,
          });
          notify(`Updated department "${code}".`);
        } else {
          await mastersApi.createDepartment({
            code,
            name,
            description: fDescription.trim(),
            level: fLevel,
            districtId: fDistrictId || null,
            societyId: fSocietyId || null,
            pacsId: fPacsId || null,
          });
          notify(`Created department "${code}".`);
        }
      }
      setFormOpen(false);
      await Promise.all([loadRefs(), loadList()]);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to save master record.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusTarget) return;
    setStatusError(null);
    setChangingStatus(true);
    const nextStatus: MasterStatus = statusTarget.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      const payload = {
        status: nextStatus,
        reason: statusReason.trim() || undefined,
        expectedVersion: statusTarget.version,
      };
      if (kind === 'DISTRICTS') {
        await mastersApi.updateDistrictStatus(statusTarget.id, payload);
      } else if (kind === 'SOCIETIES') {
        await mastersApi.updateSocietyStatus(statusTarget.id, payload);
      } else if (kind === 'PACS') {
        await mastersApi.updatePacsStatus(statusTarget.id, payload);
      } else {
        await mastersApi.updateDepartmentStatus(statusTarget.id, payload);
      }
      notify(`Changed "${statusTarget.code}" status to ${nextStatus}.`);
      setStatusTarget(null);
      setStatusReason('');
      await Promise.all([loadRefs(), loadList()]);
    } catch (err) {
      setStatusError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to update status. Check active references.',
      );
    } finally {
      setChangingStatus(false);
    }
  };

  const singularLabel =
    kind === 'DISTRICTS' ? 'District' : kind === 'SOCIETIES' ? 'Society' : kind === 'PACS' ? 'PACS' : 'Department';

  const currentRows: AnyMaster[] =
    kind === 'DISTRICTS'
      ? districts
      : kind === 'SOCIETIES'
        ? societies
        : kind === 'PACS'
          ? pacsList
          : departments;

  const canEditRow = kind === 'PACS' ? canUpdatePacs : canUpdate;
  const canToggleRow = kind === 'PACS' ? canChangePacsStatus : canUpdate;

  return (
    <div className="card">
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${kind === 'DISTRICTS' ? 'btn-primary' : ''}`}
            onClick={() => switchKind('DISTRICTS')}
          >
            <MapPin size={14} /> Districts
          </button>
          <button
            type="button"
            className={`btn btn-sm ${kind === 'SOCIETIES' ? 'btn-primary' : ''}`}
            onClick={() => switchKind('SOCIETIES')}
          >
            <Building2 size={14} /> Societies
          </button>
          <button
            type="button"
            className={`btn btn-sm ${kind === 'PACS' ? 'btn-primary' : ''}`}
            onClick={() => switchKind('PACS')}
          >
            <Landmark size={14} /> PACS
          </button>
          <button
            type="button"
            className={`btn btn-sm ${kind === 'DEPARTMENTS' ? 'btn-primary' : ''}`}
            onClick={() => switchKind('DEPARTMENTS')}
          >
            <Layers size={14} /> Departments
          </button>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void Promise.all([loadRefs(), loadList()])}
            disabled={loading}
          >
            <RefreshCw size={14} /> Refresh
          </button>
          {canCreate && (
            <button type="button" className="btn btn-sm btn-primary" onClick={openCreate}>
              <Plus size={14} /> Add {singularLabel}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div style={{ marginBottom: 12 }}>
          <Notice variant="danger">{errorMsg}</Notice>
        </div>
      )}

      <form
        className="filter-bar"
        style={{ marginBottom: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          setSearchQuery(searchInput.trim());
          setPage(1);
        }}
      >
        <input
          className="input"
          placeholder={`Search ${singularLabel.toLowerCase()} code or name...`}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          style={{ minWidth: 200, flex: 1, maxWidth: 280 }}
        />
        <button type="submit" className="btn btn-sm">Search</button>
        <select
          className="select"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value as 'ALL' | MasterStatus); setPage(1); }}
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="INACTIVE">INACTIVE</option>
        </select>
        {(kind === 'SOCIETIES' || kind === 'PACS' || kind === 'DEPARTMENTS') && (
          <select
            className="select"
            value={districtFilter}
            onChange={(e) => { setDistrictFilter(e.target.value); setSocietyFilter(''); setPage(1); }}
          >
            <option value="">All Districts</option>
            {allDistricts.map((d) => (
              <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
            ))}
          </select>
        )}
        {kind === 'PACS' && (
          <select
            className="select"
            value={societyFilter}
            onChange={(e) => { setSocietyFilter(e.target.value); setPage(1); }}
          >
            <option value="">All Societies</option>
            {societiesForFilterDistrict.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
            ))}
          </select>
        )}
        {kind === 'DEPARTMENTS' && (
          <select
            className="select"
            value={levelFilter}
            onChange={(e) => { setLevelFilter(e.target.value as 'ALL' | DepartmentLevel); setPage(1); }}
          >
            <option value="ALL">All Levels</option>
            {LEVELS.map((lv) => (
              <option key={lv} value={lv}>{lv}</option>
            ))}
          </select>
        )}
        {(searchQuery || searchInput || statusFilter !== 'ALL' || districtFilter || societyFilter || levelFilter !== 'ALL') && (
          <button type="button" className="btn btn-sm" onClick={resetFilters}>
            <RotateCcw size={13} /> Reset
          </button>
        )}
      </form>

      {loading ? (
        <SkeletonBlock rows={5} />
      ) : currentRows.length === 0 ? (
        <EmptyState
          title={`No ${kind.toLowerCase()} found`}
          description={`No ${singularLabel.toLowerCase()} records exist yet in MongoDB Atlas for the current filter.`}
          action={
            canCreate ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={openCreate}>
                <Plus size={14} /> Add First {singularLabel}
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  {kind === 'DISTRICTS' && <th>State Code</th>}
                  {kind === 'SOCIETIES' && <th>District</th>}
                  {kind === 'PACS' && (
                    <>
                      <th>District</th>
                      <th>Society</th>
                    </>
                  )}
                  {kind === 'DEPARTMENTS' && (
                    <>
                      <th>Level</th>
                      <th>District</th>
                    </>
                  )}
                  <th>Status</th>
                  <th>Version</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {currentRows.map((row) => (
                  <tr key={row.id}>
                    <td><code>{row.code}</code></td>
                    <td><strong>{row.name}</strong></td>
                    {kind === 'DISTRICTS' && <td>{(row as DistrictDto).stateCode ?? '—'}</td>}
                    {kind === 'SOCIETIES' && (
                      <td>{districtNameMap.get((row as SocietyDto).districtId) ?? (row as SocietyDto).districtId}</td>
                    )}
                    {kind === 'PACS' && (
                      <>
                        <td>{districtNameMap.get((row as PacsDto).districtId) ?? (row as PacsDto).districtId}</td>
                        <td>{societyNameMap.get((row as PacsDto).societyId) ?? (row as PacsDto).societyId}</td>
                      </>
                    )}
                    {kind === 'DEPARTMENTS' && (
                      <>
                        <td><Badge variant="info">{(row as DepartmentDto).level}</Badge></td>
                        <td>
                          {(row as DepartmentDto).districtId
                            ? (districtNameMap.get((row as DepartmentDto).districtId!) ?? (row as DepartmentDto).districtId)
                            : '—'}
                        </td>
                      </>
                    )}
                    <td><Badge variant={statusVariant(row.status)}>{row.status}</Badge></td>
                    <td><code>v{row.version}</code></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-sm" onClick={() => setDetailItem(row)}>
                          <Eye size={13} /> View
                        </button>
                        {canEditRow && (
                          <button type="button" className="btn btn-sm" onClick={() => openEdit(row)}>
                            <Edit3 size={13} /> Edit
                          </button>
                        )}
                        {canToggleRow && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => { setStatusTarget(row); setStatusReason(''); setStatusError(null); }}
                          >
                            <Power size={13} /> {row.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar page={page} pageSize={limit} total={total} onPageChange={setPage} />
        </>
      )}

      {/* Detail Drawer */}
      <DetailDrawer
        open={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title={detailItem?.name ?? `${singularLabel} Details`}
        subtitle={detailItem ? `${detailItem.code} · v${detailItem.version}` : undefined}
        badge={detailItem ? <Badge variant={statusVariant(detailItem.status)}>{detailItem.status}</Badge> : undefined}
      >
        {detailItem && (
          <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
            <div><strong>ID:</strong> <code>{detailItem.id}</code></div>
            <div><strong>Code:</strong> <code>{detailItem.code}</code></div>
            <div><strong>Name:</strong> {detailItem.name}</div>
            {'stateCode' in detailItem && (
              <div><strong>State Code:</strong> {detailItem.stateCode ?? '—'}</div>
            )}
            {'registrationNumber' in detailItem && (
              <div><strong>Registration No.:</strong> {detailItem.registrationNumber ?? '—'}</div>
            )}
            {'level' in detailItem && (
              <div><strong>Level:</strong> <Badge variant="info">{detailItem.level}</Badge></div>
            )}
            {'description' in detailItem && (
              <div><strong>Description:</strong> {detailItem.description || '—'}</div>
            )}
            {'districtId' in detailItem && detailItem.districtId && (
              <div><strong>District:</strong> {districtNameMap.get(detailItem.districtId) ?? detailItem.districtId}</div>
            )}
            {'societyId' in detailItem && detailItem.societyId && (
              <div><strong>Society:</strong> {societyNameMap.get(detailItem.societyId) ?? detailItem.societyId}</div>
            )}
            <div><strong>Created:</strong> {formatAuditTimestampDisplay(detailItem.createdAt).displayDateTime}</div>
            <div><strong>Updated:</strong> {formatAuditTimestampDisplay(detailItem.updatedAt).displayDateTime}</div>
          </div>
        )}
      </DetailDrawer>

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        title={editingItem ? `Edit ${singularLabel} — ${editingItem.code}` : `Create ${singularLabel}`}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</button>
            <button type="submit" form="master-crud-form" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : editingItem ? `Save Changes (v${editingItem.version})` : `Create ${singularLabel}`}
            </button>
          </>
        }
      >
        <form id="master-crud-form" onSubmit={(e) => void handleSave(e)} className="form-grid">
          {formError && (
            <div className="form-field full">
              <Notice variant="danger">{formError}</Notice>
            </div>
          )}
          <div className="form-field">
            <label className="form-label" htmlFor="m-code">Code (auto-uppercased) *</label>
            <input id="m-code" className="input" required minLength={2} maxLength={32} value={fCode} onChange={(e) => setFCode(e.target.value)} disabled={saving} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="m-name">Name *</label>
            <input id="m-name" className="input" required minLength={2} maxLength={150} value={fName} onChange={(e) => setFName(e.target.value)} disabled={saving} />
          </div>
          {kind === 'DISTRICTS' && (
            <div className="form-field">
              <label className="form-label" htmlFor="m-state">State Code (optional)</label>
              <input id="m-state" className="input" maxLength={16} value={fStateCode} onChange={(e) => setFStateCode(e.target.value)} disabled={saving} />
            </div>
          )}
          {(kind === 'SOCIETIES' || kind === 'PACS') && (
            <div className="form-field">
              <label className="form-label" htmlFor="m-reg">Registration Number</label>
              <input id="m-reg" className="input" maxLength={64} value={fRegNo} onChange={(e) => setFRegNo(e.target.value)} disabled={saving} />
            </div>
          )}
          {kind === 'DEPARTMENTS' && (
            <>
              <div className="form-field">
                <label className="form-label" htmlFor="m-level">Department Level *</label>
                <select id="m-level" className="select" value={fLevel} onChange={(e) => setFLevel(e.target.value as DepartmentLevel)} disabled={saving}>
                  {LEVELS.map((lv) => (
                    <option key={lv} value={lv}>{lv}</option>
                  ))}
                </select>
              </div>
              <div className="form-field full">
                <label className="form-label" htmlFor="m-desc">Description</label>
                <input id="m-desc" className="input" maxLength={500} value={fDescription} onChange={(e) => setFDescription(e.target.value)} disabled={saving} />
              </div>
            </>
          )}
          {(kind === 'SOCIETIES' || kind === 'PACS' || kind === 'DEPARTMENTS') && (
            <div className="form-field">
              <label className="form-label" htmlFor="m-dist">
                District{kind !== 'DEPARTMENTS' ? ' *' : ' (optional)'}
              </label>
              <select
                id="m-dist"
                className="select"
                required={kind !== 'DEPARTMENTS'}
                value={fDistrictId}
                onChange={(e) => { setFDistrictId(e.target.value); setFSocietyId(''); setFPacsId(''); }}
                disabled={saving}
              >
                <option value="">{activeDistricts.length === 0 ? 'No active districts available' : 'Select district...'}</option>
                {activeDistricts.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                ))}
              </select>
            </div>
          )}
          {(kind === 'PACS' || kind === 'DEPARTMENTS') && (
            <div className="form-field">
              <label className="form-label" htmlFor="m-soc">
                Society{kind === 'PACS' ? ' *' : ' (optional)'}
              </label>
              <select
                id="m-soc"
                className="select"
                required={kind === 'PACS'}
                value={fSocietyId}
                onChange={(e) => { setFSocietyId(e.target.value); setFPacsId(''); }}
                disabled={saving || (kind === 'PACS' && !fDistrictId)}
              >
                <option value="">
                  {kind === 'PACS' && !fDistrictId
                    ? 'Select district first...'
                    : societiesForFormDistrict.length === 0
                      ? 'No active societies in selection'
                      : 'Select society...'}
                </option>
                {societiesForFormDistrict.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                ))}
              </select>
            </div>
          )}
          {kind === 'DEPARTMENTS' && (
            <div className="form-field">
              <label className="form-label" htmlFor="m-pacs">PACS (optional)</label>
              <select id="m-pacs" className="select" value={fPacsId} onChange={(e) => setFPacsId(e.target.value)} disabled={saving}>
                <option value="">None</option>
                {pacsForFormSociety.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                ))}
              </select>
            </div>
          )}
        </form>
      </Modal>

      {/* Status Confirmation Modal */}
      <Modal
        open={Boolean(statusTarget)}
        onClose={() => !changingStatus && setStatusTarget(null)}
        title={statusTarget ? `${statusTarget.status === 'ACTIVE' ? 'Deactivate' : 'Activate'} ${singularLabel} — ${statusTarget.code}` : 'Change Status'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setStatusTarget(null)} disabled={changingStatus}>Cancel</button>
            <button type="submit" form="master-status-form" className="btn btn-primary" disabled={changingStatus}>
              {changingStatus ? 'Updating...' : 'Confirm Status Change'}
            </button>
          </>
        }
      >
        {statusTarget && (
          <form id="master-status-form" onSubmit={(e) => void handleConfirmStatus(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {statusError && <Notice variant="danger">{statusError}</Notice>}
            <Notice variant="warning">
              {statusTarget.status === 'ACTIVE'
                ? 'Deactivation is blocked (409) if any active child records or user assignments reference this record.'
                : 'Reactivating this record makes it selectable again for new assignments and child records.'}
            </Notice>
            <label className="form-field">
              <span className="form-label">Reason (recorded in audit log)</span>
              <input
                className="input"
                maxLength={300}
                placeholder="Optional administrative remark"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                disabled={changingStatus}
              />
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};
