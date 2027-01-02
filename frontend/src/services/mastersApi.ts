import { apiRequest, type ApiPaginationMeta } from './apiClient.ts';

export type MasterStatus = 'ACTIVE' | 'INACTIVE';
export type DepartmentLevel = 'CENTRAL' | 'DISTRICT' | 'SOCIETY' | 'PACS';

export interface DistrictDto {
  id: string;
  code: string;
  name: string;
  stateCode: string | null;
  status: MasterStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SocietyDto {
  id: string;
  code: string;
  name: string;
  registrationNumber: string | null;
  districtId: string;
  status: MasterStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PacsDto {
  id: string;
  code: string;
  name: string;
  registrationNumber: string | null;
  districtId: string;
  societyId: string;
  status: MasterStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentDto {
  id: string;
  code: string;
  name: string;
  description: string;
  level: DepartmentLevel;
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  status: MasterStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ListMastersParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: MasterStatus;
  districtId?: string;
  societyId?: string;
  level?: DepartmentLevel;
}

function buildQuery(params: ListMastersParams): string {
  const qs = new URLSearchParams();
  if (params.page !== undefined) qs.set('page', String(params.page));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.status) qs.set('status', params.status);
  if (params.districtId) qs.set('districtId', params.districtId);
  if (params.societyId) qs.set('societyId', params.societyId);
  if (params.level) qs.set('level', params.level);
  const s = qs.toString();
  return s ? `?${s}` : '';
}

function defaultMeta(params: ListMastersParams, count: number): ApiPaginationMeta {
  return {
    page: params.page ?? 1,
    limit: params.limit ?? 20,
    total: count,
    totalPages: 1,
  };
}

export const mastersApi = {
  // ── Districts ────────────────────────────────────────────────────────────
  async listDistricts(params: ListMastersParams = {}): Promise<{ districts: DistrictDto[]; meta: ApiPaginationMeta }> {
    const res = await apiRequest<{ districts: DistrictDto[] }>(`/masters/districts${buildQuery(params)}`, {
      method: 'GET',
      requiresAuth: true,
    });
    const list = res.data?.districts ?? [];
    return { districts: list, meta: res.meta ?? defaultMeta(params, list.length) };
  },
  async createDistrict(payload: { code: string; name: string; stateCode?: string }): Promise<DistrictDto> {
    const res = await apiRequest<{ district: DistrictDto }>('/masters/districts', {
      method: 'POST',
      body: payload,
      requiresAuth: true,
    });
    if (!res.data?.district) throw new Error('Malformed district create response.');
    return res.data.district;
  },
  async updateDistrict(
    id: string,
    payload: { code?: string; name?: string; stateCode?: string | null; expectedVersion: number },
  ): Promise<DistrictDto> {
    const res = await apiRequest<{ district: DistrictDto }>(`/masters/districts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.district) throw new Error('Malformed district update response.');
    return res.data.district;
  },
  async updateDistrictStatus(
    id: string,
    payload: { status: MasterStatus; reason?: string; expectedVersion: number },
  ): Promise<DistrictDto> {
    const res = await apiRequest<{ district: DistrictDto }>(`/masters/districts/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.district) throw new Error('Malformed district status response.');
    return res.data.district;
  },

  // ── Societies ────────────────────────────────────────────────────────────
  async listSocieties(params: ListMastersParams = {}): Promise<{ societies: SocietyDto[]; meta: ApiPaginationMeta }> {
    const res = await apiRequest<{ societies: SocietyDto[] }>(`/masters/societies${buildQuery(params)}`, {
      method: 'GET',
      requiresAuth: true,
    });
    const list = res.data?.societies ?? [];
    return { societies: list, meta: res.meta ?? defaultMeta(params, list.length) };
  },
  async createSociety(payload: {
    code: string;
    name: string;
    registrationNumber?: string;
    districtId: string;
  }): Promise<SocietyDto> {
    const res = await apiRequest<{ society: SocietyDto }>('/masters/societies', {
      method: 'POST',
      body: payload,
      requiresAuth: true,
    });
    if (!res.data?.society) throw new Error('Malformed society create response.');
    return res.data.society;
  },
  async updateSociety(
    id: string,
    payload: { code?: string; name?: string; registrationNumber?: string | null; districtId?: string; expectedVersion: number },
  ): Promise<SocietyDto> {
    const res = await apiRequest<{ society: SocietyDto }>(`/masters/societies/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.society) throw new Error('Malformed society update response.');
    return res.data.society;
  },
  async updateSocietyStatus(
    id: string,
    payload: { status: MasterStatus; reason?: string; expectedVersion: number },
  ): Promise<SocietyDto> {
    const res = await apiRequest<{ society: SocietyDto }>(`/masters/societies/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.society) throw new Error('Malformed society status response.');
    return res.data.society;
  },

  // ── PACS ─────────────────────────────────────────────────────────────────
  async listPacs(params: ListMastersParams = {}): Promise<{ pacs: PacsDto[]; meta: ApiPaginationMeta }> {
    const res = await apiRequest<{ pacs: PacsDto[] }>(`/masters/pacs${buildQuery(params)}`, {
      method: 'GET',
      requiresAuth: true,
    });
    const list = res.data?.pacs ?? [];
    return { pacs: list, meta: res.meta ?? defaultMeta(params, list.length) };
  },
  async createPacs(payload: {
    code: string;
    name: string;
    registrationNumber?: string;
    districtId: string;
    societyId: string;
  }): Promise<PacsDto> {
    const res = await apiRequest<{ pacs: PacsDto }>('/masters/pacs', {
      method: 'POST',
      body: payload,
      requiresAuth: true,
    });
    if (!res.data?.pacs) throw new Error('Malformed PACS create response.');
    return res.data.pacs;
  },
  async updatePacsProfile(
    id: string,
    payload: {
      code?: string;
      name?: string;
      registrationNumber?: string | null;
      districtId?: string;
      societyId?: string;
      expectedVersion: number;
    },
  ): Promise<PacsDto> {
    const res = await apiRequest<{ pacs: PacsDto }>(`/masters/pacs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.pacs) throw new Error('Malformed PACS profile update response.');
    return res.data.pacs;
  },
  async updatePacsStatus(
    id: string,
    payload: { status: MasterStatus; reason?: string; expectedVersion: number },
  ): Promise<PacsDto> {
    const res = await apiRequest<{ pacs: PacsDto }>(`/masters/pacs/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.pacs) throw new Error('Malformed PACS status response.');
    return res.data.pacs;
  },

  // ── Departments ──────────────────────────────────────────────────────────
  async listDepartments(params: ListMastersParams = {}): Promise<{ departments: DepartmentDto[]; meta: ApiPaginationMeta }> {
    const res = await apiRequest<{ departments: DepartmentDto[] }>(`/masters/departments${buildQuery(params)}`, {
      method: 'GET',
      requiresAuth: true,
    });
    const list = res.data?.departments ?? [];
    return { departments: list, meta: res.meta ?? defaultMeta(params, list.length) };
  },
  async createDepartment(payload: {
    code: string;
    name: string;
    description?: string;
    level: DepartmentLevel;
    districtId?: string | null;
    societyId?: string | null;
    pacsId?: string | null;
  }): Promise<DepartmentDto> {
    const res = await apiRequest<{ department: DepartmentDto }>('/masters/departments', {
      method: 'POST',
      body: payload,
      requiresAuth: true,
    });
    if (!res.data?.department) throw new Error('Malformed department create response.');
    return res.data.department;
  },
  async updateDepartment(
    id: string,
    payload: {
      code?: string;
      name?: string;
      description?: string;
      level?: DepartmentLevel;
      districtId?: string | null;
      societyId?: string | null;
      pacsId?: string | null;
      expectedVersion: number;
    },
  ): Promise<DepartmentDto> {
    const res = await apiRequest<{ department: DepartmentDto }>(`/masters/departments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.department) throw new Error('Malformed department update response.');
    return res.data.department;
  },
  async updateDepartmentStatus(
    id: string,
    payload: { status: MasterStatus; reason?: string; expectedVersion: number },
  ): Promise<DepartmentDto> {
    const res = await apiRequest<{ department: DepartmentDto }>(`/masters/departments/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: payload,
      headers: { 'If-Match': `"v${payload.expectedVersion}"` },
      requiresAuth: true,
    });
    if (!res.data?.department) throw new Error('Malformed department status response.');
    return res.data.department;
  },
};
