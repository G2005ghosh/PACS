import type { Connection, Model, Schema } from 'mongoose';
import type { DatabaseConnectionLike } from '../../../database/mongoose.js';
import { ErrorCode, ServiceUnavailableError } from '../../../shared/errors.js';
import { UserSchema, type UserModel, type UserRecord } from '../../auth/models/user.model.js';
import {
  DepartmentSchema,
  type DepartmentModel,
  type DepartmentRecord,
} from './department.model.js';
import {
  PermissionSchema,
  type PermissionModel,
  type PermissionRecord,
} from './permission.model.js';
import { RoleSchema, type RoleModel, type RoleRecord } from './role.model.js';

export const RBAC_MODEL_NAMES = {
  Permission: 'Permission',
  Role: 'Role',
  Department: 'Department',
  User: 'User',
} as const;

export interface RbacModels {
  Permission: PermissionModel;
  Role: RoleModel;
  Department: DepartmentModel;
  User: UserModel;
}

export type RbacConnectionProvider = () => Connection | DatabaseConnectionLike | null;

function getOrRegisterModel<T>(connection: Connection, name: string, schema: Schema<T>): Model<T> {
  const existing = connection.models[name] as Model<T> | undefined;
  if (existing !== undefined) {
    return existing;
  }
  return connection.model<T>(name, schema);
}

export function getRbacModels(connection: Connection): RbacModels {
  return {
    Permission: getOrRegisterModel<PermissionRecord>(
      connection,
      RBAC_MODEL_NAMES.Permission,
      PermissionSchema,
    ),
    Role: getOrRegisterModel<RoleRecord>(connection, RBAC_MODEL_NAMES.Role, RoleSchema),
    Department: getOrRegisterModel<DepartmentRecord>(
      connection,
      RBAC_MODEL_NAMES.Department,
      DepartmentSchema,
    ),
    User: getOrRegisterModel<UserRecord>(connection, RBAC_MODEL_NAMES.User, UserSchema),
  };
}

export function requireRbacModels(getConnection: RbacConnectionProvider): RbacModels {
  const connection = getConnection();
  if (connection === null || connection.readyState !== 1) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  const candidate = connection as Partial<Connection>;
  if (
    typeof candidate.model !== 'function' ||
    typeof candidate.models !== 'object' ||
    candidate.models === null
  ) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  return getRbacModels(connection as Connection);
}

export {
  DepartmentSchema,
  toDepartmentDto,
  type DepartmentDocument,
  type DepartmentDtoInput,
  type DepartmentModel,
  type DepartmentRecord,
} from './department.model.js';
export {
  PermissionSchema,
  toPermissionDto,
  type PermissionDocument,
  type PermissionDtoInput,
  type PermissionModel,
  type PermissionRecord,
} from './permission.model.js';
export {
  RoleSchema,
  toRoleDto,
  type RoleDocument,
  type RoleDtoInput,
  type RoleModel,
  type RoleRecord,
} from './role.model.js';
