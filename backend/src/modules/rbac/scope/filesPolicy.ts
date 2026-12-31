import type { Types } from 'mongoose';
import type { AuthenticatedPrincipal } from '../../../types/auth.js';
import type { DepartmentLevel } from '../../../types/rbac.js';

export type FileIdLike = string | Types.ObjectId | null | undefined;

export interface FilePolicyRecord {
  originDistrictId?: FileIdLike;
  originSocietyId?: FileIdLike;
  originPacsId?: FileIdLike;
  currentDistrictId?: FileIdLike;
  currentSocietyId?: FileIdLike;
  currentPacsId?: FileIdLike;
  currentHolderUserId?: FileIdLike;
  currentDepartmentId?: FileIdLike;
  pendingReceiverUserId?: FileIdLike;
  pendingReceiverDepartmentId?: FileIdLike;
  pendingReceiverDistrictId?: FileIdLike;
  participantUserIds?: readonly (string | Types.ObjectId)[];
}

export type FilePolicyPrincipal = Pick<AuthenticatedPrincipal, 'userId' | 'roleCode' | 'scope'>;

function toIdString(value: FileIdLike): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const str = typeof value === 'string' ? value.trim() : value.toString();
  return str.length > 0 ? str : null;
}

export function canForwardFile(file: FilePolicyRecord, principal: FilePolicyPrincipal): boolean {
  if (principal.roleCode === 'CENTRAL_ADMIN') {
    return true;
  }

  const principalUserId = toIdString(principal.userId);
  const currentHolderUserId = toIdString(file.currentHolderUserId);
  return (
    principalUserId !== null &&
    currentHolderUserId !== null &&
    currentHolderUserId === principalUserId
  );
}

export function canAcknowledgeFile(
  file: FilePolicyRecord,
  principal: FilePolicyPrincipal,
  departmentLevel?: DepartmentLevel | null,
): boolean {
  const principalUserId = toIdString(principal.userId);
  const pendingReceiverUserId = toIdString(file.pendingReceiverUserId);

  if (
    principalUserId !== null &&
    pendingReceiverUserId !== null &&
    pendingReceiverUserId === principalUserId
  ) {
    return true;
  }

  const pendingDeptId = toIdString(file.pendingReceiverDepartmentId);
  const principalDeptId = toIdString(principal.scope.departmentId);

  if (
    principal.scope.type !== 'DEPARTMENT' ||
    pendingDeptId === null ||
    principalDeptId === null ||
    pendingDeptId !== principalDeptId
  ) {
    return false;
  }

  if (departmentLevel === 'CENTRAL') {
    return true;
  }

  const principalDistrictId = toIdString(principal.scope.districtId);
  const targetDistrictId =
    toIdString(file.pendingReceiverDistrictId) ?? toIdString(file.currentDistrictId);

  return (
    principalDistrictId !== null &&
    targetDistrictId !== null &&
    principalDistrictId === targetDistrictId
  );
}

export function canReturnFile(file: FilePolicyRecord, principal: FilePolicyPrincipal): boolean {
  const principalUserId = toIdString(principal.userId);
  const currentHolderUserId = toIdString(file.currentHolderUserId);

  return (
    principalUserId !== null &&
    currentHolderUserId !== null &&
    currentHolderUserId === principalUserId
  );
}
