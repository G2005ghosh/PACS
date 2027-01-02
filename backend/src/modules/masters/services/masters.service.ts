import { Types } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import {
  AppError,
  ConflictError,
  ErrorCode,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../../shared/errors.js';
import type { AuthenticatedPrincipal } from '../../../types/auth.js';
import type { DepartmentLevel, ResolvedUserScope } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import type { AuthConnectionProvider } from '../../auth/models/index.js';
import type { AuthAuditRepository } from '../../auth/repositories/authAudit.repository.js';
import { requireMastersModels } from '../models/index.js';
import type { DistrictRecord, MasterStatus } from '../models/district.model.js';
import type { SocietyRecord } from '../models/society.model.js';
import type { PacsRecord } from '../models/pacs.model.js';
import type { DepartmentRecord } from '../../rbac/models/department.model.js';
import type {
  CreateDepartmentBody,
  CreateDistrictBody,
  CreatePacsBody,
  CreateSocietyBody,
  ListMastersQuery,
  UpdateDepartmentBody,
  UpdateDistrictBody,
  UpdateMasterStatusBody,
  UpdatePacsProfileBody,
  UpdateSocietyBody,
} from '../validators/masters.schemas.js';

export interface MasterRequestMeta {
  actor: AuthenticatedPrincipal;
  scope: ResolvedUserScope;
  requestId: string;
  ipAddress: string;
  userAgent: string;
}

export interface MasterPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  [key: string]: unknown;
}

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

export interface MastersServiceDeps {
  getDatabaseConnection: AuthConnectionProvider;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  logger: AppLogger;
}

const IF_MATCH_RE = /^(?:W\/)?"?(?:v)?([1-9]\d*)"?$/i;

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

function resolveVersion(bodyVer: number | undefined, ifMatch: string | string[] | undefined): number {
  const raw = Array.isArray(ifMatch) ? ifMatch[0] : ifMatch;
  let headerVer: number | undefined;
  if (typeof raw === 'string') {
    const m = IF_MATCH_RE.exec(raw.trim());
    if (!m || !m[1]) {
      throw new ValidationError('Invalid If-Match header format', [
        { field: 'If-Match', message: 'Use format "v<version>"' },
      ]);
    }
    headerVer = Number.parseInt(m[1], 10);
  }
  if (bodyVer !== undefined && headerVer !== undefined && bodyVer !== headerVer) {
    throw new ConflictError('Version mismatch between body and If-Match header', ErrorCode.CONFLICT_STALE_VERSION);
  }
  const resolved = bodyVer ?? headerVer;
  if (resolved === undefined) {
    throw new ValidationError('Concurrency version required', [
      { field: 'expectedVersion', message: 'Provide expectedVersion or If-Match header' },
    ]);
  }
  return resolved;
}

function toDistrictDto(d: DistrictRecord): DistrictDto {
  return {
    id: d._id.toString(),
    code: d.code,
    name: d.name,
    stateCode: d.stateCode ?? null,
    status: d.status,
    version: d.version,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

function toSocietyDto(s: SocietyRecord): SocietyDto {
  return {
    id: s._id.toString(),
    code: s.code,
    name: s.name,
    registrationNumber: s.registrationNumber ?? null,
    districtId: s.districtId.toString(),
    status: s.status,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

function toPacsDto(p: PacsRecord): PacsDto {
  return {
    id: p._id.toString(),
    code: p.code,
    name: p.name,
    registrationNumber: p.registrationNumber ?? null,
    districtId: p.districtId.toString(),
    societyId: p.societyId.toString(),
    status: p.status,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function toDepartmentDto(d: DepartmentRecord): DepartmentDto {
  return {
    id: d._id.toString(),
    code: d.code,
    name: d.name,
    description: d.description ?? '',
    level: d.level,
    districtId: d.districtId ? d.districtId.toString() : null,
    societyId: d.societyId ? d.societyId.toString() : null,
    pacsId: d.pacsId ? d.pacsId.toString() : null,
    status: d.status,
    version: d.version,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

function buildSearchFilter(query: ListMastersQuery, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const filter: Record<string, unknown> = { isDeleted: false, ...extra };
  if (query.status !== undefined) filter['status'] = query.status;
  if (query.search) {
    const rx = escapeRegex(query.search);
    filter['$or'] = [
      { code: { $regex: rx, $options: 'i' } },
      { name: { $regex: rx, $options: 'i' } },
    ];
  }
  return filter;
}

export function createMastersService(deps: MastersServiceDeps) {
  const { getDatabaseConnection, authAuditRepository, logger } = deps;

  async function recordAudit(
    meta: MasterRequestMeta,
    action: string,
    moduleName: string,
    recordRef: string,
    recordId: string,
    previousValue: unknown,
    updatedValue: unknown,
    reason?: string,
    scopeIds?: { districtId?: string | null; societyId?: string | null; pacsId?: string | null },
  ): Promise<void> {
    await authAuditRepository.append({
      actorUserId: meta.actor.userId,
      actorLoginId: meta.actor.loginId,
      actorRole: meta.actor.roleCode,
      action,
      module: moduleName,
      recordRef,
      recordId,
      districtId: scopeIds?.districtId ?? null,
      societyId: scopeIds?.societyId ?? null,
      pacsId: scopeIds?.pacsId ?? null,
      previousValue,
      updatedValue,
      reason: reason ?? null,
      outcome: 'SUCCESS',
      severity: action.endsWith('STATUS_CHANGED') ? 'HIGH' : 'MEDIUM',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  function wrapError(operation: string, err: unknown, duplicateMsg?: string): never {
    if (err instanceof AppError) throw err;
    if (isDuplicateKeyError(err)) {
      throw new ConflictError(duplicateMsg ?? 'A master record with this code already exists', ErrorCode.CONFLICT_STALE_VERSION);
    }
    logger.error({ operation, err: sanitizeErrorForLog(err) }, 'Master data operation failed');
    throw new ServiceUnavailableError('Master data service is unavailable', ErrorCode.SERVICE_UNAVAILABLE);
  }

  return {
    // ── Districts ──────────────────────────────────────────────────────────
    async listDistricts(query: ListMastersQuery, scope: ResolvedUserScope) {
      try {
        const { District } = requireMastersModels(getDatabaseConnection);
        const extra: Record<string, unknown> = {};
        if (scope.type === 'DISTRICT' && scope.districtId) extra['_id'] = new Types.ObjectId(scope.districtId);
        const filter = buildSearchFilter(query, extra);
        const skip = (query.page - 1) * query.limit;
        const [docs, total] = await Promise.all([
          District.find(filter).sort({ name: 1, code: 1 }).skip(skip).limit(query.limit).lean<DistrictRecord[]>().exec(),
          District.countDocuments(filter).exec(),
        ]);
        return {
          districts: docs.map(toDistrictDto),
          meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
        };
      } catch (err) {
        wrapError('listDistricts', err);
      }
    },

    async getDistrictById(id: string): Promise<DistrictDto> {
      const { District } = requireMastersModels(getDatabaseConnection);
      const doc = await District.findOne({ _id: id, isDeleted: false }).lean<DistrictRecord | null>().exec();
      if (!doc) throw new NotFoundError('District not found');
      return toDistrictDto(doc);
    },

    async createDistrict(body: CreateDistrictBody, meta: MasterRequestMeta): Promise<DistrictDto> {
      try {
        const { District } = requireMastersModels(getDatabaseConnection);
        const exists = await District.findOne({ code: body.code, isDeleted: false }).exec();
        if (exists) throw new ConflictError(`District code "${body.code}" already exists`, ErrorCode.CONFLICT_STALE_VERSION);
        const created = await District.create({
          code: body.code,
          name: body.name,
          stateCode: body.stateCode ?? null,
          status: 'ACTIVE',
          isDeleted: false,
          version: 1,
          createdBy: new Types.ObjectId(meta.actor.userId),
          updatedBy: new Types.ObjectId(meta.actor.userId),
        });
        const dto = toDistrictDto(created);
        await recordAudit(meta, 'DISTRICT_CREATED', 'masters', dto.code, dto.id, null, dto, undefined, { districtId: dto.id });
        return dto;
      } catch (err) {
        wrapError('createDistrict', err, `District code "${body.code}" already exists`);
      }
    },

    async updateDistrict(id: string, body: UpdateDistrictBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<DistrictDto> {
      try {
        const { District } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await District.findOne({ _id: id, isDeleted: false }).lean<DistrictRecord | null>().exec();
        if (!current) throw new NotFoundError('District not found');
        const setFields: Record<string, unknown> = { updatedBy: new Types.ObjectId(meta.actor.userId) };
        if (body.code !== undefined) setFields['code'] = body.code;
        if (body.name !== undefined) setFields['name'] = body.name;
        if (body.stateCode !== undefined) setFields['stateCode'] = body.stateCode;
        const saved = await District.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: setFields, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<DistrictRecord | null>().exec();
        if (!saved) throw new ConflictError('District was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toDistrictDto(saved);
        await recordAudit(meta, 'DISTRICT_UPDATED', 'masters', dto.code, dto.id, toDistrictDto(current), dto, undefined, { districtId: dto.id });
        return dto;
      } catch (err) {
        wrapError('updateDistrict', err);
      }
    },

    async updateDistrictStatus(id: string, body: UpdateMasterStatusBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<DistrictDto> {
      try {
        const { District, Society, Pacs, Department, User } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await District.findOne({ _id: id, isDeleted: false }).lean<DistrictRecord | null>().exec();
        if (!current) throw new NotFoundError('District not found');
        if (body.status === 'INACTIVE') {
          const [activeSocieties, activePacs, activeDepts, activeUsers] = await Promise.all([
            Society.countDocuments({ districtId: id, status: 'ACTIVE', isDeleted: false }).exec(),
            Pacs.countDocuments({ districtId: id, status: 'ACTIVE', isDeleted: false }).exec(),
            Department.countDocuments({ districtId: id, status: 'ACTIVE', isDeleted: false }).exec(),
            User.countDocuments({ 'scope.districtId': id, status: 'ACTIVE', isDeleted: false }).exec(),
          ]);
          if (activeSocieties + activePacs + activeDepts + activeUsers > 0) {
            throw new ConflictError(
              `Cannot deactivate district with active references (${activeSocieties} societies, ${activePacs} PACS, ${activeDepts} departments, ${activeUsers} users)`,
              ErrorCode.MASTER_HAS_ACTIVE_REFERENCES,
            );
          }
        }
        const saved = await District.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: { status: body.status, updatedBy: new Types.ObjectId(meta.actor.userId) }, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<DistrictRecord | null>().exec();
        if (!saved) throw new ConflictError('District was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toDistrictDto(saved);
        await recordAudit(meta, 'DISTRICT_STATUS_CHANGED', 'masters', dto.code, dto.id, { status: current.status }, { status: dto.status }, body.reason, { districtId: dto.id });
        return dto;
      } catch (err) {
        wrapError('updateDistrictStatus', err);
      }
    },

    // ── Societies ──────────────────────────────────────────────────────────
    async listSocieties(query: ListMastersQuery, scope: ResolvedUserScope) {
      try {
        const { Society } = requireMastersModels(getDatabaseConnection);
        const extra: Record<string, unknown> = {};
        if (query.districtId) extra['districtId'] = new Types.ObjectId(query.districtId);
        if (scope.type === 'DISTRICT' && scope.districtId) extra['districtId'] = new Types.ObjectId(scope.districtId);
        if (scope.type === 'SOCIETY' && scope.societyId) extra['_id'] = new Types.ObjectId(scope.societyId);
        const filter = buildSearchFilter(query, extra);
        const skip = (query.page - 1) * query.limit;
        const [docs, total] = await Promise.all([
          Society.find(filter).sort({ name: 1, code: 1 }).skip(skip).limit(query.limit).lean<SocietyRecord[]>().exec(),
          Society.countDocuments(filter).exec(),
        ]);
        return {
          societies: docs.map(toSocietyDto),
          meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
        };
      } catch (err) {
        wrapError('listSocieties', err);
      }
    },

    async getSocietyById(id: string): Promise<SocietyDto> {
      const { Society } = requireMastersModels(getDatabaseConnection);
      const doc = await Society.findOne({ _id: id, isDeleted: false }).lean<SocietyRecord | null>().exec();
      if (!doc) throw new NotFoundError('Society not found');
      return toSocietyDto(doc);
    },

    async createSociety(body: CreateSocietyBody, meta: MasterRequestMeta): Promise<SocietyDto> {
      try {
        const { District, Society } = requireMastersModels(getDatabaseConnection);
        const district = await District.findOne({ _id: body.districtId, status: 'ACTIVE', isDeleted: false }).exec();
        if (!district) {
          throw new ValidationError('Referenced district does not exist or is inactive', [
            { field: 'districtId', message: 'Select an existing ACTIVE district' },
          ]);
        }
        const exists = await Society.findOne({ code: body.code, isDeleted: false }).exec();
        if (exists) throw new ConflictError(`Society code "${body.code}" already exists`, ErrorCode.CONFLICT_STALE_VERSION);
        const created = await Society.create({
          code: body.code,
          name: body.name,
          registrationNumber: body.registrationNumber ?? null,
          districtId: new Types.ObjectId(body.districtId),
          status: 'ACTIVE',
          isDeleted: false,
          version: 1,
          createdBy: new Types.ObjectId(meta.actor.userId),
          updatedBy: new Types.ObjectId(meta.actor.userId),
        });
        const dto = toSocietyDto(created);
        await recordAudit(meta, 'SOCIETY_CREATED', 'masters', dto.code, dto.id, null, dto, undefined, { districtId: dto.districtId, societyId: dto.id });
        return dto;
      } catch (err) {
        wrapError('createSociety', err, `Society code "${body.code}" already exists`);
      }
    },

    async updateSociety(id: string, body: UpdateSocietyBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<SocietyDto> {
      try {
        const { District, Society } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await Society.findOne({ _id: id, isDeleted: false }).lean<SocietyRecord | null>().exec();
        if (!current) throw new NotFoundError('Society not found');
        if (body.districtId !== undefined) {
          const district = await District.findOne({ _id: body.districtId, status: 'ACTIVE', isDeleted: false }).exec();
          if (!district) {
            throw new ValidationError('Referenced district does not exist or is inactive', [
              { field: 'districtId', message: 'Select an existing ACTIVE district' },
            ]);
          }
        }
        const setFields: Record<string, unknown> = { updatedBy: new Types.ObjectId(meta.actor.userId) };
        if (body.code !== undefined) setFields['code'] = body.code;
        if (body.name !== undefined) setFields['name'] = body.name;
        if (body.registrationNumber !== undefined) setFields['registrationNumber'] = body.registrationNumber;
        if (body.districtId !== undefined) setFields['districtId'] = new Types.ObjectId(body.districtId);
        const saved = await Society.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: setFields, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<SocietyRecord | null>().exec();
        if (!saved) throw new ConflictError('Society was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toSocietyDto(saved);
        await recordAudit(meta, 'SOCIETY_UPDATED', 'masters', dto.code, dto.id, toSocietyDto(current), dto, undefined, { districtId: dto.districtId, societyId: dto.id });
        return dto;
      } catch (err) {
        wrapError('updateSociety', err);
      }
    },

    async updateSocietyStatus(id: string, body: UpdateMasterStatusBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<SocietyDto> {
      try {
        const { Society, Pacs, Department, User } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await Society.findOne({ _id: id, isDeleted: false }).lean<SocietyRecord | null>().exec();
        if (!current) throw new NotFoundError('Society not found');
        if (body.status === 'INACTIVE') {
          const [activePacs, activeDepts, activeUsers] = await Promise.all([
            Pacs.countDocuments({ societyId: id, status: 'ACTIVE', isDeleted: false }).exec(),
            Department.countDocuments({ societyId: id, status: 'ACTIVE', isDeleted: false }).exec(),
            User.countDocuments({ 'scope.societyId': id, status: 'ACTIVE', isDeleted: false }).exec(),
          ]);
          if (activePacs + activeDepts + activeUsers > 0) {
            throw new ConflictError(
              `Cannot deactivate society with active references (${activePacs} PACS, ${activeDepts} departments, ${activeUsers} users)`,
              ErrorCode.MASTER_HAS_ACTIVE_REFERENCES,
            );
          }
        }
        const saved = await Society.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: { status: body.status, updatedBy: new Types.ObjectId(meta.actor.userId) }, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<SocietyRecord | null>().exec();
        if (!saved) throw new ConflictError('Society was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toSocietyDto(saved);
        await recordAudit(meta, 'SOCIETY_STATUS_CHANGED', 'masters', dto.code, dto.id, { status: current.status }, { status: dto.status }, body.reason, { districtId: dto.districtId, societyId: dto.id });
        return dto;
      } catch (err) {
        wrapError('updateSocietyStatus', err);
      }
    },

    // ── PACS ───────────────────────────────────────────────────────────────
    async listPacs(query: ListMastersQuery, scope: ResolvedUserScope) {
      try {
        const { Pacs } = requireMastersModels(getDatabaseConnection);
        const extra: Record<string, unknown> = {};
        if (query.districtId) extra['districtId'] = new Types.ObjectId(query.districtId);
        if (query.societyId) extra['societyId'] = new Types.ObjectId(query.societyId);
        if (scope.type === 'DISTRICT' && scope.districtId) extra['districtId'] = new Types.ObjectId(scope.districtId);
        if (scope.type === 'SOCIETY' && scope.societyId) extra['societyId'] = new Types.ObjectId(scope.societyId);
        if (scope.type === 'PACS' && scope.pacsId) extra['_id'] = new Types.ObjectId(scope.pacsId);
        const filter = buildSearchFilter(query, extra);
        const skip = (query.page - 1) * query.limit;
        const [docs, total] = await Promise.all([
          Pacs.find(filter).sort({ name: 1, code: 1 }).skip(skip).limit(query.limit).lean<PacsRecord[]>().exec(),
          Pacs.countDocuments(filter).exec(),
        ]);
        return {
          pacs: docs.map(toPacsDto),
          meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
        };
      } catch (err) {
        wrapError('listPacs', err);
      }
    },

    async getPacsById(id: string): Promise<PacsDto> {
      const { Pacs } = requireMastersModels(getDatabaseConnection);
      const doc = await Pacs.findOne({ _id: id, isDeleted: false }).lean<PacsRecord | null>().exec();
      if (!doc) throw new NotFoundError('PACS not found');
      return toPacsDto(doc);
    },

    async createPacs(body: CreatePacsBody, meta: MasterRequestMeta): Promise<PacsDto> {
      try {
        const { District, Society, Pacs } = requireMastersModels(getDatabaseConnection);
        const [district, society] = await Promise.all([
          District.findOne({ _id: body.districtId, status: 'ACTIVE', isDeleted: false }).exec(),
          Society.findOne({ _id: body.societyId, status: 'ACTIVE', isDeleted: false }).exec(),
        ]);
        if (!district) {
          throw new ValidationError('Referenced district does not exist or is inactive', [
            { field: 'districtId', message: 'Select an existing ACTIVE district' },
          ]);
        }
        if (!society) {
          throw new ValidationError('Referenced society does not exist or is inactive', [
            { field: 'societyId', message: 'Select an existing ACTIVE society' },
          ]);
        }
        if (society.districtId.toString() !== body.districtId) {
          throw new ValidationError('Selected society does not belong to the selected district', [
            { field: 'societyId', message: 'Society/District parent-child relationship mismatch' },
          ]);
        }
        const exists = await Pacs.findOne({ code: body.code, isDeleted: false }).exec();
        if (exists) throw new ConflictError(`PACS code "${body.code}" already exists`, ErrorCode.CONFLICT_STALE_VERSION);
        const created = await Pacs.create({
          code: body.code,
          name: body.name,
          registrationNumber: body.registrationNumber ?? null,
          districtId: new Types.ObjectId(body.districtId),
          societyId: new Types.ObjectId(body.societyId),
          status: 'ACTIVE',
          isDeleted: false,
          version: 1,
          createdBy: new Types.ObjectId(meta.actor.userId),
          updatedBy: new Types.ObjectId(meta.actor.userId),
        });
        const dto = toPacsDto(created);
        await recordAudit(meta, 'PACS_CREATED', 'masters', dto.code, dto.id, null, dto, undefined, { districtId: dto.districtId, societyId: dto.societyId, pacsId: dto.id });
        return dto;
      } catch (err) {
        wrapError('createPacs', err, `PACS code "${body.code}" already exists`);
      }
    },

    async updatePacsProfile(id: string, body: UpdatePacsProfileBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<PacsDto> {
      try {
        const { District, Society, Pacs } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await Pacs.findOne({ _id: id, isDeleted: false }).lean<PacsRecord | null>().exec();
        if (!current) throw new NotFoundError('PACS not found');
        const nextDistrictId = body.districtId ?? current.districtId.toString();
        const nextSocietyId = body.societyId ?? current.societyId.toString();
        if (body.districtId !== undefined || body.societyId !== undefined) {
          const [district, society] = await Promise.all([
            District.findOne({ _id: nextDistrictId, status: 'ACTIVE', isDeleted: false }).exec(),
            Society.findOne({ _id: nextSocietyId, status: 'ACTIVE', isDeleted: false }).exec(),
          ]);
          if (!district) throw new ValidationError('Referenced district does not exist or is inactive');
          if (!society) throw new ValidationError('Referenced society does not exist or is inactive');
          if (society.districtId.toString() !== nextDistrictId) {
            throw new ValidationError('Selected society does not belong to the selected district');
          }
        }
        const setFields: Record<string, unknown> = { updatedBy: new Types.ObjectId(meta.actor.userId) };
        if (body.code !== undefined) setFields['code'] = body.code;
        if (body.name !== undefined) setFields['name'] = body.name;
        if (body.registrationNumber !== undefined) setFields['registrationNumber'] = body.registrationNumber;
        if (body.districtId !== undefined) setFields['districtId'] = new Types.ObjectId(body.districtId);
        if (body.societyId !== undefined) setFields['societyId'] = new Types.ObjectId(body.societyId);
        const saved = await Pacs.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: setFields, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<PacsRecord | null>().exec();
        if (!saved) throw new ConflictError('PACS was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toPacsDto(saved);
        await recordAudit(meta, 'PACS_UPDATED', 'masters', dto.code, dto.id, toPacsDto(current), dto, undefined, { districtId: dto.districtId, societyId: dto.societyId, pacsId: dto.id });
        return dto;
      } catch (err) {
        wrapError('updatePacsProfile', err);
      }
    },

    async updatePacsStatus(id: string, body: UpdateMasterStatusBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<PacsDto> {
      try {
        const { Pacs, User } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await Pacs.findOne({ _id: id, isDeleted: false }).lean<PacsRecord | null>().exec();
        if (!current) throw new NotFoundError('PACS not found');
        if (body.status === 'INACTIVE') {
          const activeUsers = await User.countDocuments({ 'scope.pacsId': id, status: 'ACTIVE', isDeleted: false }).exec();
          if (activeUsers > 0) {
            throw new ConflictError(
              `Cannot deactivate PACS with ${activeUsers} active user assignment(s)`,
              ErrorCode.MASTER_HAS_ACTIVE_REFERENCES,
            );
          }
        }
        const saved = await Pacs.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: { status: body.status, updatedBy: new Types.ObjectId(meta.actor.userId) }, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<PacsRecord | null>().exec();
        if (!saved) throw new ConflictError('PACS was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toPacsDto(saved);
        await recordAudit(meta, 'PACS_STATUS_CHANGED', 'masters', dto.code, dto.id, { status: current.status }, { status: dto.status }, body.reason, { districtId: dto.districtId, societyId: dto.societyId, pacsId: dto.id });
        return dto;
      } catch (err) {
        wrapError('updatePacsStatus', err);
      }
    },

    // ── Departments (reuses rbac DepartmentSchema) ─────────────────────────
    async listDepartments(query: ListMastersQuery, scope: ResolvedUserScope) {
      try {
        const { Department } = requireMastersModels(getDatabaseConnection);
        const extra: Record<string, unknown> = {};
        if (query.level) extra['level'] = query.level;
        if (query.districtId) extra['districtId'] = new Types.ObjectId(query.districtId);
        if (scope.type === 'DISTRICT' && scope.districtId) extra['districtId'] = new Types.ObjectId(scope.districtId);
        const filter = buildSearchFilter(query, extra);
        const skip = (query.page - 1) * query.limit;
        const [docs, total] = await Promise.all([
          Department.find(filter).sort({ name: 1, code: 1 }).skip(skip).limit(query.limit).lean<DepartmentRecord[]>().exec(),
          Department.countDocuments(filter).exec(),
        ]);
        return {
          departments: docs.map(toDepartmentDto),
          meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
        };
      } catch (err) {
        wrapError('listDepartments', err);
      }
    },

    async getDepartmentById(id: string): Promise<DepartmentDto> {
      const { Department } = requireMastersModels(getDatabaseConnection);
      const doc = await Department.findOne({ _id: id, isDeleted: false }).lean<DepartmentRecord | null>().exec();
      if (!doc) throw new NotFoundError('Department not found');
      return toDepartmentDto(doc);
    },

    async createDepartment(body: CreateDepartmentBody, meta: MasterRequestMeta): Promise<DepartmentDto> {
      try {
        const { District, Society, Pacs, Department } = requireMastersModels(getDatabaseConnection);
        if (body.districtId) {
          const d = await District.findOne({ _id: body.districtId, status: 'ACTIVE', isDeleted: false }).exec();
          if (!d) throw new ValidationError('Referenced district does not exist or is inactive');
        }
        if (body.societyId) {
          const s = await Society.findOne({ _id: body.societyId, status: 'ACTIVE', isDeleted: false }).exec();
          if (!s) throw new ValidationError('Referenced society does not exist or is inactive');
        }
        if (body.pacsId) {
          const p = await Pacs.findOne({ _id: body.pacsId, status: 'ACTIVE', isDeleted: false }).exec();
          if (!p) throw new ValidationError('Referenced PACS does not exist or is inactive');
        }
        const exists = await Department.findOne({ code: body.code, isDeleted: false }).exec();
        if (exists) throw new ConflictError(`Department code "${body.code}" already exists`, ErrorCode.CONFLICT_STALE_VERSION);
        const created = await Department.create({
          code: body.code,
          name: body.name,
          description: body.description,
          level: body.level,
          districtId: body.districtId ? new Types.ObjectId(body.districtId) : null,
          societyId: body.societyId ? new Types.ObjectId(body.societyId) : null,
          pacsId: body.pacsId ? new Types.ObjectId(body.pacsId) : null,
          parentDepartmentId: null,
          status: 'ACTIVE',
          isDeleted: false,
          version: 1,
          schemaVersion: 1,
          createdBy: new Types.ObjectId(meta.actor.userId),
          updatedBy: new Types.ObjectId(meta.actor.userId),
        });
        const dto = toDepartmentDto(created);
        await recordAudit(meta, 'DEPARTMENT_CREATED', 'masters', dto.code, dto.id, null, dto, undefined, { districtId: dto.districtId, societyId: dto.societyId, pacsId: dto.pacsId });
        return dto;
      } catch (err) {
        wrapError('createDepartment', err, `Department code "${body.code}" already exists`);
      }
    },

    async updateDepartment(id: string, body: UpdateDepartmentBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<DepartmentDto> {
      try {
        const { Department } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await Department.findOne({ _id: id, isDeleted: false }).lean<DepartmentRecord | null>().exec();
        if (!current) throw new NotFoundError('Department not found');
        const setFields: Record<string, unknown> = { updatedBy: new Types.ObjectId(meta.actor.userId) };
        if (body.code !== undefined) setFields['code'] = body.code;
        if (body.name !== undefined) setFields['name'] = body.name;
        if (body.description !== undefined) setFields['description'] = body.description;
        if (body.level !== undefined) setFields['level'] = body.level;
        if (body.districtId !== undefined) setFields['districtId'] = body.districtId ? new Types.ObjectId(body.districtId) : null;
        if (body.societyId !== undefined) setFields['societyId'] = body.societyId ? new Types.ObjectId(body.societyId) : null;
        if (body.pacsId !== undefined) setFields['pacsId'] = body.pacsId ? new Types.ObjectId(body.pacsId) : null;
        const saved = await Department.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: setFields, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<DepartmentRecord | null>().exec();
        if (!saved) throw new ConflictError('Department was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toDepartmentDto(saved);
        await recordAudit(meta, 'DEPARTMENT_UPDATED', 'masters', dto.code, dto.id, toDepartmentDto(current), dto, undefined, { districtId: dto.districtId, societyId: dto.societyId, pacsId: dto.pacsId });
        return dto;
      } catch (err) {
        wrapError('updateDepartment', err);
      }
    },

    async updateDepartmentStatus(id: string, body: UpdateMasterStatusBody, ifMatch: string | string[] | undefined, meta: MasterRequestMeta): Promise<DepartmentDto> {
      try {
        const { Department, User } = requireMastersModels(getDatabaseConnection);
        const expectedVersion = resolveVersion(body.expectedVersion, ifMatch);
        const current = await Department.findOne({ _id: id, isDeleted: false }).lean<DepartmentRecord | null>().exec();
        if (!current) throw new NotFoundError('Department not found');
        if (body.status === 'INACTIVE') {
          const activeUsers = await User.countDocuments({ 'scope.departmentId': id, status: 'ACTIVE', isDeleted: false }).exec();
          if (activeUsers > 0) {
            throw new ConflictError(
              `Cannot deactivate department with ${activeUsers} active user assignment(s)`,
              ErrorCode.MASTER_HAS_ACTIVE_REFERENCES,
            );
          }
        }
        const saved = await Department.findOneAndUpdate(
          { _id: id, isDeleted: false, version: expectedVersion },
          { $set: { status: body.status, updatedBy: new Types.ObjectId(meta.actor.userId) }, $inc: { version: 1 } },
          { returnDocument: 'after', runValidators: true },
        ).lean<DepartmentRecord | null>().exec();
        if (!saved) throw new ConflictError('Department was modified by another administrator; refresh and retry', ErrorCode.CONFLICT_STALE_VERSION);
        const dto = toDepartmentDto(saved);
        await recordAudit(meta, 'DEPARTMENT_STATUS_CHANGED', 'masters', dto.code, dto.id, { status: current.status }, { status: dto.status }, body.reason, { districtId: dto.districtId, societyId: dto.societyId, pacsId: dto.pacsId });
        return dto;
      } catch (err) {
        wrapError('updateDepartmentStatus', err);
      }
    },
  };
}

export type MastersService = ReturnType<typeof createMastersService>;
