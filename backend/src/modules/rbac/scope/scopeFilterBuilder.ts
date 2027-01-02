import { Types } from 'mongoose';
import { ErrorCode, ForbiddenError, ValidationError } from '../../../shared/errors.js';
import type { AuthenticatedPrincipal, OfficialRole } from '../../../types/auth.js';
import type {
  BankAccountOwnerType,
  ResolvedUserScope,
  ScopedResourceType,
} from '../../../types/rbac.js';
import {
  BANK_ACCOUNT_SAFE_PROJECTION,
  CEO_DRC_USER_EXCLUDED_FIELDS,
  RBAC_AUDIT_ACTIONS,
  isStrictObjectId,
} from '../constants.js';

export { BANK_ACCOUNT_SAFE_PROJECTION, CEO_DRC_USER_EXCLUDED_FIELDS };

const DANGEROUS_FILTER_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '$where',
  '$function',
  '$accumulator',
]);

const FORBIDDEN_AGGREGATION_STAGES = new Set([
  '$out',
  '$merge',
  '$unionWith',
  '$collStats',
  '$currentOp',
  '$listSessions',
  '$documents',
]);

const DEFAULT_USER_DIRECTORY_EXCLUDED_FIELDS =
  '-passwordHash -passwordHistory -pepperVersion -failedLoginAttempts -lockUntil';

export interface BankAccountOwnerScopeInput {
  ownerType: BankAccountOwnerType;
  districtId?: string | Types.ObjectId | null;
  societyId?: string | Types.ObjectId | null;
  pacsId?: string | Types.ObjectId | null;
}

export interface ValidatedBankAccountOwnerScope {
  ownerType: BankAccountOwnerType;
  districtId: Types.ObjectId;
  societyId: Types.ObjectId | null;
  pacsId: Types.ObjectId | null;
}

export interface AuthorizeBankSensitiveRevealInput {
  principal: AuthenticatedPrincipal;
  effectivePermissions: readonly string[];
  bankAccountRecord: Record<string, unknown>;
  scopeContext: ResolvedUserScope;
  reason: string;
  mfaVerified?: boolean;
  requireStepUpMfa?: boolean;
}

export interface BankRevealAuditEventPayload {
  action: typeof RBAC_AUDIT_ACTIONS.BANK_ACCOUNT_REVEALED;
  module: 'bank_accounts';
  actorUserId: string;
  actorLoginId: string;
  actorRole: OfficialRole;
  recordRef: 'BankAccount';
  recordId: string | null;
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  outcome: 'SUCCESS';
  severity: 'HIGH';
  reason: string;
}

export interface AuthorizeBankSensitiveRevealResult {
  authorized: true;
  requiredHeaders: {
    readonly 'Cache-Control': 'no-store';
    readonly Pragma: 'no-cache';
  };
  auditEvent: BankRevealAuditEventPayload;
}

export interface ScopedAggregationOptions {
  lookupScopeFilters?: Readonly<Record<string, Record<string, unknown>>>;
  defaultLookupScopeFilter?: Record<string, unknown>;
}

function emptyFailClosedFilter(): Record<string, unknown> {
  return { _id: { $in: [] } };
}

function toRequiredObjectId(value: string | null, fieldName: string): Types.ObjectId {
  if (!isStrictObjectId(value) || !Types.ObjectId.isValid(value)) {
    throw new ForbiddenError(
      `Missing or invalid required scope identifier: ${fieldName}`,
      ErrorCode.FORBIDDEN,
    );
  }
  return new Types.ObjectId(value);
}

function toOptionalObjectId(value: string | null): Types.ObjectId | null {
  if (value === null) {
    return null;
  }
  if (!isStrictObjectId(value) || !Types.ObjectId.isValid(value)) {
    throw new ForbiddenError('Invalid scope identifier', ErrorCode.FORBIDDEN);
  }
  return new Types.ObjectId(value);
}

function toObjectIdArray(values: readonly string[], fieldName: string): Types.ObjectId[] {
  return values.map((val) => toRequiredObjectId(val, fieldName));
}

function assertAllAllowed(scopeContext: ResolvedUserScope): void {
  if (scopeContext.type === 'ALL' && scopeContext.roleCode !== 'CENTRAL_ADMIN') {
    throw new ForbiddenError(
      'Global ALL scope is restricted to CENTRAL_ADMIN',
      ErrorCode.FORBIDDEN,
    );
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function isAllowedQueryLeafObject(value: object): boolean {
  if (value instanceof Date || value instanceof RegExp || value instanceof Types.ObjectId) {
    return true;
  }
  if (ArrayBuffer.isView(value)) {
    return true;
  }
  const bsonType = (value as { _bsontype?: unknown })._bsontype;
  return typeof bsonType === 'string';
}

export function assertSafeFilterValue(
  value: unknown,
  contextLabel = 'query filter',
  seen = new WeakSet<object>(),
): void {
  if (value === null || value === undefined || typeof value !== 'object') {
    return;
  }

  if (seen.has(value)) {
    throw new ValidationError(`Circular reference detected in ${contextLabel}`);
  }

  if (Array.isArray(value)) {
    seen.add(value);
    try {
      for (const item of value) {
        assertSafeFilterValue(item, contextLabel, seen);
      }
    } finally {
      seen.delete(value);
    }
    return;
  }

  if (isAllowedQueryLeafObject(value)) {
    return;
  }

  if (!isPlainObject(value)) {
    throw new ValidationError(`Unsupported object type in ${contextLabel}`);
  }

  seen.add(value);
  try {
    for (const key of Object.getOwnPropertyNames(value)) {
      if (DANGEROUS_FILTER_KEYS.has(key)) {
        throw new ValidationError(`Forbidden key "${key}" in ${contextLabel}`, [
          { field: key, message: `Key "${key}" is not allowed in ${contextLabel}` },
        ]);
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor !== undefined) {
        assertSafeFilterValue(descriptor.value, contextLabel, seen);
      }
    }
  } finally {
    seen.delete(value);
  }
}

function buildFilesScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  if (scopeContext.type === 'ALL') {
    return {};
  }
  if (scopeContext.type === 'COURSE_ONLY') {
    return emptyFailClosedFilter();
  }

  const userObjId = toRequiredObjectId(scopeContext.userId, 'userId');
  const orClauses: Record<string, unknown>[] = [
    { currentHolderUserId: userObjId },
    { pendingReceiverUserId: userObjId },
    { participantUserIds: userObjId },
  ];

  switch (scopeContext.type) {
    case 'DISTRICT': {
      const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
      orClauses.push({ originDistrictId: districtObjId }, { currentDistrictId: districtObjId });
      break;
    }

    case 'SOCIETY': {
      const societyObjId = toRequiredObjectId(scopeContext.societyId, 'societyId');
      orClauses.push({ originSocietyId: societyObjId }, { currentSocietyId: societyObjId });
      break;
    }

    case 'PACS': {
      const pacsObjId = toRequiredObjectId(scopeContext.pacsId, 'pacsId');
      orClauses.push({ originPacsId: pacsObjId }, { currentPacsId: pacsObjId });
      break;
    }

    case 'DEPARTMENT': {
      const departmentObjId = toRequiredObjectId(scopeContext.departmentId, 'departmentId');
      if (scopeContext.departmentLevel === 'CENTRAL') {
        orClauses.push(
          { currentDepartmentId: departmentObjId },
          { pendingReceiverDepartmentId: departmentObjId },
        );
      } else {
        const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
        const societyObjId = toOptionalObjectId(scopeContext.societyId);
        const pacsObjId = toOptionalObjectId(scopeContext.pacsId);

        const currentDeptClause: Record<string, unknown> = {
          currentDepartmentId: departmentObjId,
          currentDistrictId: districtObjId,
        };
        if (societyObjId !== null) {
          currentDeptClause['currentSocietyId'] = societyObjId;
        }
        if (pacsObjId !== null) {
          currentDeptClause['currentPacsId'] = pacsObjId;
        }

        const pendingDeptClause: Record<string, unknown> = {
          pendingReceiverDepartmentId: departmentObjId,
          $or: [
            { pendingReceiverDistrictId: districtObjId },
            { pendingReceiverDistrictId: null, currentDistrictId: districtObjId },
          ],
        };
        if (societyObjId !== null) {
          pendingDeptClause['currentSocietyId'] = societyObjId;
        }
        if (pacsObjId !== null) {
          pendingDeptClause['currentPacsId'] = pacsObjId;
        }

        orClauses.push(currentDeptClause, pendingDeptClause);
      }
      break;
    }

    case 'CUSTOM': {
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      const societyObjIds = toObjectIdArray(scopeContext.societyIds, 'societyIds');
      const pacsObjIds = toObjectIdArray(scopeContext.pacsIds, 'pacsIds');

      if (districtObjIds.length === 0 && societyObjIds.length === 0 && pacsObjIds.length === 0) {
        return emptyFailClosedFilter();
      }

      if (districtObjIds.length > 0) {
        orClauses.push(
          { originDistrictId: { $in: districtObjIds } },
          { currentDistrictId: { $in: districtObjIds } },
        );
      }
      if (societyObjIds.length > 0) {
        orClauses.push(
          { originSocietyId: { $in: societyObjIds } },
          { currentSocietyId: { $in: societyObjIds } },
        );
      }
      if (pacsObjIds.length > 0) {
        orClauses.push(
          { originPacsId: { $in: pacsObjIds } },
          { currentPacsId: { $in: pacsObjIds } },
        );
      }
      break;
    }

    case 'SELF': {
      break;
    }
  }

  return { $or: orClauses };
}

function buildBankAccountsScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  switch (scopeContext.type) {
    case 'ALL':
      return {};

    case 'PACS': {
      const pacsObjId = toRequiredObjectId(scopeContext.pacsId, 'pacsId');
      return { ownerType: 'PACS', pacsId: pacsObjId };
    }

    case 'SOCIETY': {
      const societyObjId = toRequiredObjectId(scopeContext.societyId, 'societyId');
      return { societyId: societyObjId, ownerType: { $in: ['PACS', 'SOCIETY'] } };
    }

    case 'DISTRICT': {
      const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
      return { districtId: districtObjId };
    }

    case 'CUSTOM': {
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      const societyObjIds = toObjectIdArray(scopeContext.societyIds, 'societyIds');
      const pacsObjIds = toObjectIdArray(scopeContext.pacsIds, 'pacsIds');

      const orClauses: Record<string, unknown>[] = [];
      if (districtObjIds.length > 0) {
        orClauses.push({ districtId: { $in: districtObjIds } });
      }
      if (societyObjIds.length > 0) {
        orClauses.push({
          societyId: { $in: societyObjIds },
          ownerType: { $in: ['PACS', 'SOCIETY'] },
        });
      }
      if (pacsObjIds.length > 0) {
        orClauses.push({
          ownerType: 'PACS',
          pacsId: { $in: pacsObjIds },
        });
      }

      if (orClauses.length === 0) {
        return emptyFailClosedFilter();
      }
      return { $or: orClauses };
    }

    case 'DEPARTMENT':
    case 'COURSE_ONLY':
    case 'SELF':
      return emptyFailClosedFilter();
  }
}

function buildUsersScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  switch (scopeContext.type) {
    case 'ALL':
      return { isDeleted: false };

    case 'SOCIETY':
      return {
        'scope.societyId': toRequiredObjectId(scopeContext.societyId, 'societyId'),
        isDeleted: false,
      };

    case 'DISTRICT':
      return {
        'scope.districtId': toRequiredObjectId(scopeContext.districtId, 'districtId'),
        isDeleted: false,
      };

    case 'PACS':
      return {
        'scope.pacsId': toRequiredObjectId(scopeContext.pacsId, 'pacsId'),
        isDeleted: false,
      };

    case 'DEPARTMENT': {
      const departmentObjId = toRequiredObjectId(scopeContext.departmentId, 'departmentId');
      if (scopeContext.departmentLevel === 'CENTRAL') {
        return { 'scope.departmentId': departmentObjId, isDeleted: false };
      }
      const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
      return {
        'scope.departmentId': departmentObjId,
        'scope.districtId': districtObjId,
        isDeleted: false,
      };
    }

    case 'CUSTOM': {
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      const societyObjIds = toObjectIdArray(scopeContext.societyIds, 'societyIds');
      const pacsObjIds = toObjectIdArray(scopeContext.pacsIds, 'pacsIds');

      const orClauses: Record<string, unknown>[] = [];
      if (districtObjIds.length > 0) {
        orClauses.push({ 'scope.districtId': { $in: districtObjIds } });
      }
      if (societyObjIds.length > 0) {
        orClauses.push({ 'scope.societyId': { $in: societyObjIds } });
      }
      if (pacsObjIds.length > 0) {
        orClauses.push({ 'scope.pacsId': { $in: pacsObjIds } });
      }

      if (orClauses.length === 0) {
        return emptyFailClosedFilter();
      }
      return { $or: orClauses, isDeleted: false };
    }

    case 'COURSE_ONLY': {
      if (scopeContext.assignedCourseIds.length === 0) {
        return emptyFailClosedFilter();
      }
      return {
        _id: toRequiredObjectId(scopeContext.userId, 'userId'),
        isDeleted: false,
      };
    }

    case 'SELF':
      return {
        _id: toRequiredObjectId(scopeContext.userId, 'userId'),
        isDeleted: false,
      };
  }
}

function buildDistrictsScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  switch (scopeContext.type) {
    case 'ALL':
      return { isDeleted: false };

    case 'DISTRICT':
      return {
        _id: toRequiredObjectId(scopeContext.districtId, 'districtId'),
        isDeleted: false,
      };

    case 'SOCIETY':
    case 'PACS': {
      const districtObjId = toOptionalObjectId(scopeContext.districtId);
      if (districtObjId === null) {
        return emptyFailClosedFilter();
      }
      return { _id: districtObjId, isDeleted: false };
    }

    case 'DEPARTMENT': {
      if (scopeContext.departmentLevel === 'CENTRAL') {
        return emptyFailClosedFilter();
      }
      const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
      return { _id: districtObjId, isDeleted: false };
    }

    case 'CUSTOM': {
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      if (districtObjIds.length === 0) {
        return emptyFailClosedFilter();
      }
      return { _id: { $in: districtObjIds }, isDeleted: false };
    }

    case 'COURSE_ONLY':
    case 'SELF':
      return emptyFailClosedFilter();
  }
}

function buildSocietiesScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  switch (scopeContext.type) {
    case 'ALL':
      return { isDeleted: false };

    case 'SOCIETY':
      return {
        _id: toRequiredObjectId(scopeContext.societyId, 'societyId'),
        isDeleted: false,
      };

    case 'DISTRICT':
      return {
        districtId: toRequiredObjectId(scopeContext.districtId, 'districtId'),
        isDeleted: false,
      };

    case 'PACS': {
      const societyObjId = toOptionalObjectId(scopeContext.societyId);
      if (societyObjId !== null) {
        return { _id: societyObjId, isDeleted: false };
      }
      const districtObjId = toOptionalObjectId(scopeContext.districtId);
      if (districtObjId !== null) {
        return { districtId: districtObjId, isDeleted: false };
      }
      return emptyFailClosedFilter();
    }

    case 'DEPARTMENT': {
      if (scopeContext.departmentLevel === 'CENTRAL') {
        return emptyFailClosedFilter();
      }
      const societyObjId = toOptionalObjectId(scopeContext.societyId);
      if (societyObjId !== null) {
        return { _id: societyObjId, isDeleted: false };
      }
      const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
      return { districtId: districtObjId, isDeleted: false };
    }

    case 'CUSTOM': {
      const societyObjIds = toObjectIdArray(scopeContext.societyIds, 'societyIds');
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      const orClauses: Record<string, unknown>[] = [];
      if (societyObjIds.length > 0) {
        orClauses.push({ _id: { $in: societyObjIds } });
      }
      if (districtObjIds.length > 0) {
        orClauses.push({ districtId: { $in: districtObjIds } });
      }
      if (orClauses.length === 0) {
        return emptyFailClosedFilter();
      }
      return { $or: orClauses, isDeleted: false };
    }

    case 'COURSE_ONLY':
    case 'SELF':
      return emptyFailClosedFilter();
  }
}

function buildPacsScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  switch (scopeContext.type) {
    case 'ALL':
      return { isDeleted: false };

    case 'PACS':
      return {
        _id: toRequiredObjectId(scopeContext.pacsId, 'pacsId'),
        isDeleted: false,
      };

    case 'SOCIETY':
      return {
        societyId: toRequiredObjectId(scopeContext.societyId, 'societyId'),
        isDeleted: false,
      };

    case 'DISTRICT':
      return {
        districtId: toRequiredObjectId(scopeContext.districtId, 'districtId'),
        isDeleted: false,
      };

    case 'DEPARTMENT': {
      if (scopeContext.departmentLevel === 'CENTRAL') {
        return emptyFailClosedFilter();
      }
      const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
      const societyObjId = toOptionalObjectId(scopeContext.societyId);
      const pacsObjId = toOptionalObjectId(scopeContext.pacsId);
      return {
        ...(pacsObjId !== null ? { _id: pacsObjId } : {}),
        ...(societyObjId !== null ? { societyId: societyObjId } : {}),
        districtId: districtObjId,
        isDeleted: false,
      };
    }

    case 'CUSTOM': {
      const pacsObjIds = toObjectIdArray(scopeContext.pacsIds, 'pacsIds');
      const societyObjIds = toObjectIdArray(scopeContext.societyIds, 'societyIds');
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      const orClauses: Record<string, unknown>[] = [];
      if (pacsObjIds.length > 0) {
        orClauses.push({ _id: { $in: pacsObjIds } });
      }
      if (societyObjIds.length > 0) {
        orClauses.push({ societyId: { $in: societyObjIds } });
      }
      if (districtObjIds.length > 0) {
        orClauses.push({ districtId: { $in: districtObjIds } });
      }
      if (orClauses.length === 0) {
        return emptyFailClosedFilter();
      }
      return { $or: orClauses, isDeleted: false };
    }

    case 'COURSE_ONLY':
    case 'SELF':
      return emptyFailClosedFilter();
  }
}

function buildDepartmentsScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  switch (scopeContext.type) {
    case 'ALL':
      return { isDeleted: false };

    case 'DEPARTMENT':
      return {
        _id: toRequiredObjectId(scopeContext.departmentId, 'departmentId'),
        isDeleted: false,
      };

    case 'DISTRICT':
      return {
        districtId: toRequiredObjectId(scopeContext.districtId, 'districtId'),
        isDeleted: false,
      };

    case 'SOCIETY':
      return {
        societyId: toRequiredObjectId(scopeContext.societyId, 'societyId'),
        isDeleted: false,
      };

    case 'PACS':
      return {
        pacsId: toRequiredObjectId(scopeContext.pacsId, 'pacsId'),
        isDeleted: false,
      };

    case 'CUSTOM': {
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      const societyObjIds = toObjectIdArray(scopeContext.societyIds, 'societyIds');
      const pacsObjIds = toObjectIdArray(scopeContext.pacsIds, 'pacsIds');
      const orClauses: Record<string, unknown>[] = [];
      if (districtObjIds.length > 0) {
        orClauses.push({ districtId: { $in: districtObjIds } });
      }
      if (societyObjIds.length > 0) {
        orClauses.push({ societyId: { $in: societyObjIds } });
      }
      if (pacsObjIds.length > 0) {
        orClauses.push({ pacsId: { $in: pacsObjIds } });
      }
      if (orClauses.length === 0) {
        return emptyFailClosedFilter();
      }
      return { $or: orClauses, isDeleted: false };
    }

    case 'COURSE_ONLY':
    case 'SELF':
      return emptyFailClosedFilter();
  }
}

function buildCoursesScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  if (scopeContext.type === 'ALL') {
    return { isDeleted: false };
  }
  if (scopeContext.type === 'COURSE_ONLY') {
    const courseObjIds = toObjectIdArray(scopeContext.assignedCourseIds, 'assignedCourseIds');
    if (courseObjIds.length === 0) {
      return emptyFailClosedFilter();
    }
    return {
      _id: { $in: courseObjIds },
      isDeleted: false,
    };
  }
  return emptyFailClosedFilter();
}

function buildDefaultScopeFilter(scopeContext: ResolvedUserScope): Record<string, unknown> {
  switch (scopeContext.type) {
    case 'ALL':
      return {};

    case 'SOCIETY':
      return { societyId: toRequiredObjectId(scopeContext.societyId, 'societyId') };

    case 'DISTRICT':
      return { districtId: toRequiredObjectId(scopeContext.districtId, 'districtId') };

    case 'PACS':
      return { pacsId: toRequiredObjectId(scopeContext.pacsId, 'pacsId') };

    case 'DEPARTMENT': {
      const departmentObjId = toRequiredObjectId(scopeContext.departmentId, 'departmentId');
      if (scopeContext.departmentLevel === 'CENTRAL') {
        return { departmentId: departmentObjId };
      }
      const districtObjId = toRequiredObjectId(scopeContext.districtId, 'districtId');
      const societyObjId = toOptionalObjectId(scopeContext.societyId);
      const pacsObjId = toOptionalObjectId(scopeContext.pacsId);
      const clauses: Record<string, unknown>[] = [
        { departmentId: departmentObjId },
        { districtId: districtObjId },
      ];
      if (societyObjId !== null) {
        clauses.push({ societyId: societyObjId });
      }
      if (pacsObjId !== null) {
        clauses.push({ pacsId: pacsObjId });
      }
      return { $and: clauses };
    }

    case 'COURSE_ONLY': {
      const courseObjIds = toObjectIdArray(scopeContext.assignedCourseIds, 'assignedCourseIds');
      if (courseObjIds.length === 0) {
        return emptyFailClosedFilter();
      }
      return { courseId: { $in: courseObjIds } };
    }

    case 'SELF': {
      const userObjId = toRequiredObjectId(scopeContext.userId, 'userId');
      return { $or: [{ createdBy: userObjId }, { assignedTo: userObjId }] };
    }

    case 'CUSTOM': {
      const districtObjIds = toObjectIdArray(scopeContext.districtIds, 'districtIds');
      const societyObjIds = toObjectIdArray(scopeContext.societyIds, 'societyIds');
      const pacsObjIds = toObjectIdArray(scopeContext.pacsIds, 'pacsIds');
      const orClauses: Record<string, unknown>[] = [];
      if (districtObjIds.length > 0) {
        orClauses.push({ districtId: { $in: districtObjIds } });
      }
      if (societyObjIds.length > 0) {
        orClauses.push({ societyId: { $in: societyObjIds } });
      }
      if (pacsObjIds.length > 0) {
        orClauses.push({ pacsId: { $in: pacsObjIds } });
      }
      if (orClauses.length === 0) {
        return emptyFailClosedFilter();
      }
      return { $or: orClauses };
    }
  }
}

export function buildScopeFilter(
  scopeContext: ResolvedUserScope,
  resource: ScopedResourceType = 'default',
): Record<string, unknown> {
  assertAllAllowed(scopeContext);

  switch (resource) {
    case 'notifications':
      return {
        recipientUserId: toRequiredObjectId(scopeContext.userId, 'userId'),
      };

    case 'roles':
      return scopeContext.type === 'ALL' ? { isDeleted: false } : emptyFailClosedFilter();

    case 'courses':
      return buildCoursesScopeFilter(scopeContext);

    case 'files':
      return buildFilesScopeFilter(scopeContext);

    case 'bank_accounts':
      return buildBankAccountsScopeFilter(scopeContext);

    case 'users':
      return buildUsersScopeFilter(scopeContext);

    case 'districts':
      return buildDistrictsScopeFilter(scopeContext);

    case 'societies':
      return buildSocietiesScopeFilter(scopeContext);

    case 'pacs':
      return buildPacsScopeFilter(scopeContext);

    case 'departments':
      return buildDepartmentsScopeFilter(scopeContext);

    case 'audit_logs':
      if (scopeContext.type === 'ALL' && scopeContext.roleCode === 'CENTRAL_ADMIN') {
        return {};
      }
      if (scopeContext.type === 'DISTRICT' && scopeContext.districtId !== null) {
        return { districtId: toRequiredObjectId(scopeContext.districtId, 'districtId') };
      }
      if (scopeContext.type === 'SOCIETY' && scopeContext.societyId !== null) {
        return { societyId: toRequiredObjectId(scopeContext.societyId, 'societyId') };
      }
      if (scopeContext.type === 'PACS' && scopeContext.pacsId !== null) {
        return { pacsId: toRequiredObjectId(scopeContext.pacsId, 'pacsId') };
      }
      return { actorUserId: toRequiredObjectId(scopeContext.userId, 'userId') };

    case 'default':
      return buildDefaultScopeFilter(scopeContext);
  }
}

export function mergeScopeFilter(
  scopeFilter: Record<string, unknown>,
  userFilter: Record<string, unknown> = {},
): Record<string, unknown> {
  if (!isPlainObject(scopeFilter)) {
    throw new ValidationError('scopeFilter must be a plain object');
  }
  assertSafeFilterValue(scopeFilter, 'scopeFilter');

  if (!isPlainObject(userFilter)) {
    throw new ValidationError('userFilter must be a plain object');
  }
  assertSafeFilterValue(userFilter, 'userFilter');

  const scopeKeys = Object.keys(scopeFilter);
  const userKeys = Object.keys(userFilter);

  if (userKeys.length === 0) {
    return { ...scopeFilter };
  }
  if (scopeKeys.length === 0) {
    return { ...userFilter };
  }

  return {
    $and: [{ ...scopeFilter }, { ...userFilter }],
  };
}

function normalizeComparableValue(value: unknown): unknown {
  if (value instanceof Types.ObjectId) {
    return value.toString();
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { _bsontype?: unknown })._bsontype === 'string' &&
    typeof (value as { toString?: () => string }).toString === 'function'
  ) {
    return (value as { toString: () => string }).toString();
  }
  return value;
}

function getValuesAtDotPath(doc: Record<string, unknown>, path: string): unknown[] {
  const segments = path.split('.');
  let currentValues: unknown[] = [doc];

  for (const segment of segments) {
    const nextValues: unknown[] = [];
    for (const current of currentValues) {
      if (current === null || current === undefined) {
        continue;
      }
      if (Array.isArray(current)) {
        for (const item of current) {
          if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
            nextValues.push((item as Record<string, unknown>)[segment]);
          }
        }
      } else if (typeof current === 'object') {
        nextValues.push((current as Record<string, unknown>)[segment]);
      }
    }
    currentValues = nextValues;
  }

  return currentValues;
}

function matchesFieldCondition(
  doc: Record<string, unknown>,
  fieldPath: string,
  condition: unknown,
): boolean {
  const rawValues = getValuesAtDotPath(doc, fieldPath);

  if (fieldPath === 'isDeleted' && condition === false) {
    if (rawValues.length === 0 || rawValues[0] === undefined) {
      return true;
    }
  }

  if (condition === null) {
    return rawValues.length === 0 || rawValues.some((v) => v === null || v === undefined);
  }

  if (isPlainObject(condition)) {
    const ops = Object.entries(condition);
    for (const [op, opArg] of ops) {
      if (op === '$in') {
        if (!Array.isArray(opArg) || opArg.length === 0) {
          return false;
        }
        const allowed = new Set(opArg.map((entry) => normalizeComparableValue(entry)));
        const matched = rawValues.some((v) => {
          if (Array.isArray(v)) {
            return v.some((el) => allowed.has(normalizeComparableValue(el)));
          }
          return allowed.has(normalizeComparableValue(v));
        });
        if (!matched) {
          return false;
        }
      } else if (op === '$exists') {
        const exists = rawValues.length > 0 && rawValues.some((v) => v !== undefined);
        if (Boolean(opArg) !== exists) {
          return false;
        }
      } else {
        return false;
      }
    }
    return true;
  }

  const target = normalizeComparableValue(condition);
  return rawValues.some((v) => {
    if (Array.isArray(v)) {
      return v.some((el) => normalizeComparableValue(el) === target);
    }
    return normalizeComparableValue(v) === target;
  });
}

function matchesScopeFilter(
  document: Record<string, unknown>,
  filter: Record<string, unknown>,
): boolean {
  for (const [key, value] of Object.entries(filter)) {
    if (key === '$and') {
      if (!Array.isArray(value)) {
        return false;
      }
      for (const subFilter of value) {
        if (!isPlainObject(subFilter) || !matchesScopeFilter(document, subFilter)) {
          return false;
        }
      }
      continue;
    }

    if (key === '$or') {
      if (!Array.isArray(value) || value.length === 0) {
        return false;
      }
      const anyMatched = value.some(
        (subFilter) => isPlainObject(subFilter) && matchesScopeFilter(document, subFilter),
      );
      if (!anyMatched) {
        return false;
      }
      continue;
    }

    if (!matchesFieldCondition(document, key, value)) {
      return false;
    }
  }

  return true;
}

export function isDocumentInScope(
  document: Record<string, unknown>,
  scopeContext: ResolvedUserScope,
  resource: ScopedResourceType = 'default',
): boolean {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return false;
  }
  const filter = buildScopeFilter(scopeContext, resource);
  return matchesScopeFilter(document, filter);
}

function parseStrictObjectIdInput(
  value: string | Types.ObjectId | null | undefined,
  fieldName: string,
  required: boolean,
): Types.ObjectId | null {
  if (value === null || value === undefined) {
    if (required) {
      throw new ValidationError(`Missing required field: ${fieldName}`, [
        { field: fieldName, message: `${fieldName} is required` },
      ]);
    }
    return null;
  }

  const str = value instanceof Types.ObjectId ? value.toString() : value;
  if (!isStrictObjectId(str) || !Types.ObjectId.isValid(str)) {
    throw new ValidationError(`Invalid ObjectId for field: ${fieldName}`, [
      { field: fieldName, message: `${fieldName} must be a valid 24-hex ObjectId` },
    ]);
  }
  return new Types.ObjectId(str);
}

export function validateBankAccountOwnerScope(
  input: BankAccountOwnerScopeInput,
): ValidatedBankAccountOwnerScope {
  if (input.ownerType !== 'PACS' && input.ownerType !== 'SOCIETY' && input.ownerType !== 'OTHER') {
    throw new ValidationError('Invalid bank account ownerType', [
      { field: 'ownerType', message: 'ownerType must be PACS, SOCIETY, or OTHER' },
    ]);
  }

  const districtId = parseStrictObjectIdInput(input.districtId, 'districtId', true);
  if (districtId === null) {
    throw new ValidationError('districtId is required', [
      { field: 'districtId', message: 'districtId is required' },
    ]);
  }

  if (input.ownerType === 'PACS') {
    const societyId = parseStrictObjectIdInput(input.societyId, 'societyId', true);
    const pacsId = parseStrictObjectIdInput(input.pacsId, 'pacsId', true);
    return {
      ownerType: 'PACS',
      districtId,
      societyId,
      pacsId,
    };
  }

  if (input.ownerType === 'SOCIETY') {
    const societyId = parseStrictObjectIdInput(input.societyId, 'societyId', true);
    const pacsId = parseStrictObjectIdInput(input.pacsId, 'pacsId', false);
    return {
      ownerType: 'SOCIETY',
      districtId,
      societyId,
      pacsId,
    };
  }

  const societyId = parseStrictObjectIdInput(input.societyId, 'societyId', false);
  const pacsId = parseStrictObjectIdInput(input.pacsId, 'pacsId', false);
  return {
    ownerType: 'OTHER',
    districtId,
    societyId,
    pacsId,
  };
}

function extractOptionalIdString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Types.ObjectId) {
    return value.toString();
  }
  if (typeof value === 'string' && isStrictObjectId(value)) {
    return value;
  }
  return null;
}

export function authorizeBankSensitiveReveal(
  input: AuthorizeBankSensitiveRevealInput,
): AuthorizeBankSensitiveRevealResult {
  const perms = new Set(input.effectivePermissions);
  if (!perms.has('bank_accounts:view') || !perms.has('bank_accounts:reveal_sensitive')) {
    throw new ForbiddenError(
      'Missing required permissions to reveal sensitive bank account details',
      ErrorCode.FORBIDDEN,
    );
  }

  if (!isDocumentInScope(input.bankAccountRecord, input.scopeContext, 'bank_accounts')) {
    throw new ForbiddenError(
      'Bank account record is outside authorized data scope',
      ErrorCode.FORBIDDEN,
    );
  }

  const trimmedReason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (trimmedReason.length < 10) {
    throw new ValidationError(
      'Justification reason of at least 10 characters is required to reveal sensitive bank account data',
      [{ field: 'reason', message: 'Reason must be at least 10 non-whitespace characters' }],
    );
  }

  if (input.requireStepUpMfa === true && input.mfaVerified !== true) {
    throw new ForbiddenError(
      'Step-up MFA verification is required to reveal sensitive bank account data',
      ErrorCode.FORBIDDEN,
    );
  }

  return {
    authorized: true,
    requiredHeaders: {
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
    },
    auditEvent: {
      action: RBAC_AUDIT_ACTIONS.BANK_ACCOUNT_REVEALED,
      module: 'bank_accounts',
      actorUserId: input.principal.userId,
      actorLoginId: input.principal.loginId,
      actorRole: input.principal.roleCode,
      recordRef: 'BankAccount',
      recordId: extractOptionalIdString(
        input.bankAccountRecord['_id'] ?? input.bankAccountRecord['id'],
      ),
      districtId: extractOptionalIdString(input.bankAccountRecord['districtId']),
      societyId: extractOptionalIdString(input.bankAccountRecord['societyId']),
      pacsId: extractOptionalIdString(input.bankAccountRecord['pacsId']),
      outcome: 'SUCCESS',
      severity: 'HIGH',
      reason: trimmedReason,
    },
  };
}

export function getUserDirectoryProjection(roleCode: OfficialRole): string {
  if (roleCode === 'CEO_DRC') {
    return CEO_DRC_USER_EXCLUDED_FIELDS;
  }
  return DEFAULT_USER_DIRECTORY_EXCLUDED_FIELDS;
}

function sanitizeAndScopePipelineStages(
  stages: readonly Record<string, unknown>[],
  scopeFilter: Record<string, unknown>,
  scopeContext: ResolvedUserScope,
  options?: ScopedAggregationOptions,
): Record<string, unknown>[] {
  if (!Array.isArray(stages)) {
    throw new ValidationError('Aggregation pipeline must be an array');
  }

  const sanitizedStages: Record<string, unknown>[] = [];

  for (const stage of stages) {
    if (!isPlainObject(stage)) {
      throw new ValidationError('Each aggregation pipeline stage must be a plain object');
    }
    assertSafeFilterValue(stage, 'aggregation stage');

    const keys = Object.keys(stage);
    if (keys.length === 0) {
      throw new ValidationError('Empty aggregation stage is not allowed');
    }

    for (const stageKey of keys) {
      if (FORBIDDEN_AGGREGATION_STAGES.has(stageKey)) {
        throw new ForbiddenError(
          `Aggregation stage "${stageKey}" is forbidden`,
          ErrorCode.FORBIDDEN,
        );
      }
    }

    if ('$lookup' in stage) {
      sanitizedStages.push(scopedLookupStage(stage, scopeContext, undefined, options));
      continue;
    }

    if ('$graphLookup' in stage) {
      const graphSpec = stage['$graphLookup'];
      if (!isPlainObject(graphSpec) || typeof graphSpec['from'] !== 'string') {
        throw new ValidationError('Invalid $graphLookup stage configuration');
      }
      if (scopeContext.type !== 'ALL') {
        const from = graphSpec['from'];
        const lookupFilter =
          options?.lookupScopeFilters?.[from] ?? options?.defaultLookupScopeFilter;
        if (lookupFilter === undefined || !isPlainObject(graphSpec['restrictSearchWithMatch'])) {
          throw new ForbiddenError(
            `Unscoped $graphLookup on collection "${from}" is forbidden`,
            ErrorCode.FORBIDDEN,
          );
        }
        const mergedMatch = mergeScopeFilter(lookupFilter, graphSpec['restrictSearchWithMatch']);
        sanitizedStages.push({
          ...stage,
          $graphLookup: {
            ...graphSpec,
            restrictSearchWithMatch: mergedMatch,
          },
        });
      } else {
        sanitizedStages.push({ ...stage });
      }
      continue;
    }

    if ('$facet' in stage) {
      const facetSpec = stage['$facet'];
      if (!isPlainObject(facetSpec)) {
        throw new ValidationError('Invalid $facet stage configuration');
      }
      const scopedFacet: Record<string, unknown> = {};
      for (const [facetName, subPipeline] of Object.entries(facetSpec)) {
        if (!Array.isArray(subPipeline)) {
          throw new ValidationError(`$facet branch "${facetName}" must be an array`);
        }
        scopedFacet[facetName] = buildScopedAggregationPipeline(
          scopeFilter,
          scopeContext,
          subPipeline as readonly Record<string, unknown>[],
          options,
        );
      }
      sanitizedStages.push({
        ...stage,
        $facet: scopedFacet,
      });
      continue;
    }

    sanitizedStages.push({ ...stage });
  }

  return sanitizedStages;
}

export function scopedLookupStage(
  lookupStageOrSpec: Record<string, unknown>,
  scopeContext: ResolvedUserScope,
  lookupScopeFilter?: Record<string, unknown>,
  options?: ScopedAggregationOptions,
): Record<string, unknown> {
  assertAllAllowed(scopeContext);

  if (!isPlainObject(lookupStageOrSpec)) {
    throw new ValidationError('$lookup stage must be a plain object');
  }
  assertSafeFilterValue(lookupStageOrSpec, '$lookup stage');

  const rawSpec = '$lookup' in lookupStageOrSpec ? lookupStageOrSpec['$lookup'] : lookupStageOrSpec;
  if (!isPlainObject(rawSpec)) {
    throw new ValidationError('$lookup specification must be a plain object');
  }

  const from = rawSpec['from'];
  const as = rawSpec['as'];
  if (typeof from !== 'string' || from.trim().length === 0) {
    throw new ValidationError('$lookup requires a non-empty "from" collection');
  }
  if (typeof as !== 'string' || as.trim().length === 0) {
    throw new ValidationError('$lookup requires a non-empty "as" output field');
  }

  const resolvedFilter =
    lookupScopeFilter ?? options?.lookupScopeFilters?.[from] ?? options?.defaultLookupScopeFilter;

  if (scopeContext.type !== 'ALL' && resolvedFilter === undefined) {
    throw new ForbiddenError(
      `Unscoped $lookup on collection "${from}" is forbidden without a lookupScopeFilter`,
      ErrorCode.FORBIDDEN,
    );
  }

  if (resolvedFilter !== undefined) {
    if (!isPlainObject(resolvedFilter)) {
      throw new ValidationError('lookupScopeFilter must be a plain object');
    }
    assertSafeFilterValue(resolvedFilter, 'lookupScopeFilter');
  }

  const existingPipelineRaw = rawSpec['pipeline'];
  if (existingPipelineRaw !== undefined && !Array.isArray(existingPipelineRaw)) {
    throw new ValidationError('$lookup.pipeline must be an array');
  }

  const sanitizedExistingPipeline =
    existingPipelineRaw !== undefined
      ? sanitizeAndScopePipelineStages(
          existingPipelineRaw as readonly Record<string, unknown>[],
          resolvedFilter ?? {},
          scopeContext,
          options,
        )
      : [];

  const localField = rawSpec['localField'];
  const foreignField = rawSpec['foreignField'];
  const hasSimpleJoinFields = localField !== undefined || foreignField !== undefined;

  if (hasSimpleJoinFields && (typeof localField !== 'string' || typeof foreignField !== 'string')) {
    throw new ValidationError('$lookup localField and foreignField must both be strings');
  }

  if (scopeContext.type === 'ALL' && resolvedFilter === undefined) {
    if (existingPipelineRaw !== undefined) {
      return {
        $lookup: {
          ...rawSpec,
          pipeline: sanitizedExistingPipeline,
        },
      };
    }
    return {
      $lookup: { ...rawSpec },
    };
  }

  const effectiveFilter = resolvedFilter as Record<string, unknown>;
  const existingLet = isPlainObject(rawSpec['let']) ? { ...rawSpec['let'] } : {};

  if (typeof localField === 'string' && typeof foreignField === 'string') {
    const nextPipeline: Record<string, unknown>[] = [
      { $match: { ...effectiveFilter } },
      {
        $match: {
          $expr: {
            $eq: [`$${foreignField}`, '$$__scopedLookupLocal'],
          },
        },
      },
      ...sanitizedExistingPipeline,
    ];

    return {
      $lookup: {
        from,
        let: {
          ...existingLet,
          __scopedLookupLocal: `$${localField}`,
        },
        pipeline: nextPipeline,
        as,
      },
    };
  }

  const nextPipeline: Record<string, unknown>[] = [
    { $match: { ...effectiveFilter } },
    ...sanitizedExistingPipeline,
  ];

  return {
    $lookup: {
      from,
      ...(Object.keys(existingLet).length > 0 ? { let: existingLet } : {}),
      pipeline: nextPipeline,
      as,
    },
  };
}

export function buildScopedAggregationPipeline(
  scopeFilter: Record<string, unknown>,
  scopeContext: ResolvedUserScope,
  pipeline: readonly Record<string, unknown>[],
  options?: ScopedAggregationOptions,
): Record<string, unknown>[] {
  assertAllAllowed(scopeContext);

  if (!isPlainObject(scopeFilter)) {
    throw new ValidationError('scopeFilter must be a plain object');
  }
  assertSafeFilterValue(scopeFilter, 'scopeFilter');

  const sanitizedBody = sanitizeAndScopePipelineStages(
    pipeline,
    scopeFilter,
    scopeContext,
    options,
  );

  return [{ $match: { ...scopeFilter } }, ...sanitizedBody];
}
