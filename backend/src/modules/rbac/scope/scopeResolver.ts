import { Types } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import { ErrorCode, ForbiddenError, ServiceUnavailableError } from '../../../shared/errors.js';
import type { AuthenticatedPrincipal, ScopeType } from '../../../types/auth.js';
import type {
  CachedDepartmentMeta,
  DepartmentLevel,
  DepartmentStatus,
  ResolvedUserScope,
} from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { isOfficialRole, isStrictObjectId, isValidScopeType } from '../constants.js';

export interface DepartmentRecordLike {
  id?: string;
  _id?: Types.ObjectId | string;
  level: DepartmentLevel;
  districtId: Types.ObjectId | string | null;
  societyId: Types.ObjectId | string | null;
  pacsId: Types.ObjectId | string | null;
  status: DepartmentStatus;
}

export interface DepartmentLookupPort {
  findActiveById(departmentId: string): Promise<DepartmentRecordLike | null>;
  getCachedDepartment?(departmentId: string): Promise<CachedDepartmentMeta | null>;
  setCachedDepartment?(department: CachedDepartmentMeta): Promise<void>;
}

export interface ResolveUserScopeDeps {
  departmentLookup?: DepartmentLookupPort;
  logger?: AppLogger;
}

function assertValidRequiredObjectId(value: unknown, fieldName: string): string {
  if (!isStrictObjectId(value) || !Types.ObjectId.isValid(value)) {
    throw new ForbiddenError(
      `Missing or invalid required scope field: ${fieldName}`,
      ErrorCode.FORBIDDEN,
    );
  }
  return value;
}

function normalizeOptionalObjectId(value: unknown, fieldName: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!isStrictObjectId(value) || !Types.ObjectId.isValid(value)) {
    throw new ForbiddenError(`Invalid scope field: ${fieldName}`, ErrorCode.FORBIDDEN);
  }
  return value;
}

function normalizeObjectIdArray(values: unknown, fieldName: string): readonly string[] {
  if (!Array.isArray(values)) {
    throw new ForbiddenError(`Invalid scope allowlist: ${fieldName}`, ErrorCode.FORBIDDEN);
  }

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of values) {
    if (!isStrictObjectId(item) || !Types.ObjectId.isValid(item)) {
      throw new ForbiddenError(
        `Invalid ObjectId in scope allowlist: ${fieldName}`,
        ErrorCode.FORBIDDEN,
      );
    }
    if (!seen.has(item)) {
      seen.add(item);
      normalized.push(item);
    }
  }
  return normalized;
}

function toNullableIdString(value: Types.ObjectId | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const str = typeof value === 'string' ? value : value.toString();
  return isStrictObjectId(str) && Types.ObjectId.isValid(str) ? str : null;
}

function extractDepartmentId(record: DepartmentRecordLike): string | null {
  if (typeof record.id === 'string' && isStrictObjectId(record.id)) {
    return record.id;
  }
  if (record._id !== undefined) {
    const str = typeof record._id === 'string' ? record._id : record._id.toString();
    if (isStrictObjectId(str)) {
      return str;
    }
  }
  return null;
}

async function resolveDepartmentMeta(
  departmentId: string,
  deps?: ResolveUserScopeDeps,
): Promise<CachedDepartmentMeta> {
  const lookup = deps?.departmentLookup;
  if (lookup === undefined) {
    throw new ServiceUnavailableError(
      'Department lookup service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  if (typeof lookup.getCachedDepartment === 'function') {
    try {
      const cached = await lookup.getCachedDepartment(departmentId);
      if (cached !== null && cached.id === departmentId) {
        if (cached.status !== 'ACTIVE') {
          throw new ForbiddenError('Assigned department is inactive', ErrorCode.FORBIDDEN);
        }
        return cached;
      }
    } catch (err) {
      if (err instanceof ForbiddenError) {
        throw err;
      }
      deps?.logger?.warn(
        { departmentId, err: sanitizeErrorForLog(err) },
        'Department cache lookup failed; falling back to MongoDB',
      );
    }
  }

  let department: DepartmentRecordLike | null;
  try {
    department = await lookup.findActiveById(departmentId);
  } catch (err) {
    if (err instanceof ServiceUnavailableError) {
      throw err;
    }
    deps?.logger?.error(
      { departmentId, err: sanitizeErrorForLog(err) },
      'Department lookup failed in MongoDB; failing closed',
    );
    throw new ServiceUnavailableError(
      'Department authorization lookup is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  if (department === null || department.status !== 'ACTIVE') {
    throw new ForbiddenError('Assigned department is missing or inactive', ErrorCode.FORBIDDEN);
  }

  const resolvedId = extractDepartmentId(department) ?? departmentId;
  const meta: CachedDepartmentMeta = {
    id: resolvedId,
    level: department.level,
    districtId: toNullableIdString(department.districtId),
    societyId: toNullableIdString(department.societyId),
    pacsId: toNullableIdString(department.pacsId),
    status: department.status,
  };

  if (typeof lookup.setCachedDepartment === 'function') {
    try {
      await lookup.setCachedDepartment(meta);
    } catch (err) {
      deps?.logger?.warn(
        { departmentId, err: sanitizeErrorForLog(err) },
        'Failed to cache department metadata',
      );
    }
  }

  return meta;
}

export async function resolveUserScope(
  principal: AuthenticatedPrincipal,
  deps?: ResolveUserScopeDeps,
): Promise<ResolvedUserScope> {
  if (typeof principal !== 'object' || principal === null) {
    throw new ForbiddenError('Authenticated principal is required', ErrorCode.FORBIDDEN);
  }

  const userId = assertValidRequiredObjectId(principal.userId, 'userId');

  if (typeof principal.roleCode !== 'string' || !isOfficialRole(principal.roleCode)) {
    throw new ForbiddenError('Invalid role for data-scope resolution', ErrorCode.FORBIDDEN);
  }

  const rawScope = principal.scope;
  if (typeof rawScope !== 'object' || rawScope === null || !isValidScopeType(rawScope.type)) {
    throw new ForbiddenError('Invalid or missing user scope configuration', ErrorCode.FORBIDDEN);
  }

  const scopeType: ScopeType = rawScope.type;

  const districtIds = normalizeObjectIdArray(rawScope.districtIds ?? [], 'districtIds');
  const societyIds = normalizeObjectIdArray(rawScope.societyIds ?? [], 'societyIds');
  const pacsIds = normalizeObjectIdArray(rawScope.pacsIds ?? [], 'pacsIds');
  const assignedCourseIds = normalizeObjectIdArray(
    rawScope.assignedCourseIds ?? [],
    'assignedCourseIds',
  );

  let districtId = normalizeOptionalObjectId(rawScope.districtId, 'districtId');
  let societyId = normalizeOptionalObjectId(rawScope.societyId, 'societyId');
  let pacsId = normalizeOptionalObjectId(rawScope.pacsId, 'pacsId');
  let departmentId = normalizeOptionalObjectId(rawScope.departmentId, 'departmentId');
  let departmentLevel: DepartmentLevel | null = null;

  switch (scopeType) {
    case 'ALL': {
      if (principal.roleCode !== 'CENTRAL_ADMIN') {
        throw new ForbiddenError(
          'Global ALL scope is restricted to CENTRAL_ADMIN',
          ErrorCode.FORBIDDEN,
        );
      }
      break;
    }

    case 'SOCIETY': {
      societyId = assertValidRequiredObjectId(rawScope.societyId, 'societyId');
      break;
    }

    case 'DISTRICT': {
      districtId = assertValidRequiredObjectId(rawScope.districtId, 'districtId');
      break;
    }

    case 'PACS': {
      pacsId = assertValidRequiredObjectId(rawScope.pacsId, 'pacsId');
      break;
    }

    case 'DEPARTMENT': {
      departmentId = assertValidRequiredObjectId(rawScope.departmentId, 'departmentId');
      const departmentMeta = await resolveDepartmentMeta(departmentId, deps);
      departmentLevel = departmentMeta.level;

      if (departmentLevel !== 'CENTRAL') {
        districtId = assertValidRequiredObjectId(rawScope.districtId, 'districtId');
      }
      break;
    }

    case 'COURSE_ONLY': {
      if (assignedCourseIds.length === 0) {
        throw new ForbiddenError(
          'COURSE_ONLY scope requires at least one assigned course',
          ErrorCode.SCOPE_EMPTY_DENIED,
        );
      }
      break;
    }

    case 'SELF': {
      break;
    }

    case 'CUSTOM': {
      if (districtIds.length === 0 && societyIds.length === 0 && pacsIds.length === 0) {
        throw new ForbiddenError(
          'CUSTOM scope requires at least one districtId, societyId, or pacsId',
          ErrorCode.SCOPE_EMPTY_DENIED,
        );
      }
      break;
    }
  }

  return {
    type: scopeType,
    userId,
    roleCode: principal.roleCode,
    districtId,
    societyId,
    pacsId,
    departmentId,
    departmentLevel,
    districtIds,
    societyIds,
    pacsIds,
    assignedCourseIds,
  };
}
