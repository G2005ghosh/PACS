import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { OfficialRole, ScopeType } from '../../../types/auth.js';
import type { PermissionCode, RoleDto } from '../../../types/rbac.js';
import { isKnownPermissionCode, OFFICIAL_ROLES, SCOPE_TYPES } from '../constants.js';

export interface RoleRecord {
  _id: Types.ObjectId;
  code: OfficialRole;
  name: string;
  description: string;
  permissionCodes: string[];
  defaultScopeType: ScopeType;
  isSystemRole: boolean;
  isActive: boolean;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
  version: number;
  schemaVersion: number;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RoleDocument = HydratedDocument<RoleRecord>;
export type RoleModel = Model<RoleRecord>;

function sanitizeRoleObject(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret['__v'];
  return ret;
}

export const RoleSchema = new Schema<RoleRecord>(
  {
    code: {
      type: String,
      enum: OFFICIAL_ROLES,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 150,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    permissionCodes: {
      type: [String],
      default: [],
    },
    defaultScopeType: {
      type: String,
      enum: SCOPE_TYPES,
      required: true,
    },
    isSystemRole: {
      type: Boolean,
      required: true,
      default: true,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    isDeleted: {
      type: Boolean,
      required: true,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    schemaVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      default: null,
    },
  },
  {
    collection: 'roles',
    timestamps: true,
    toJSON: {
      transform: sanitizeRoleObject,
    },
    toObject: {
      transform: sanitizeRoleObject,
    },
  },
);

RoleSchema.index(
  { code: 1 },
  {
    unique: true,
    partialFilterExpression: { isDeleted: false },
  },
);
RoleSchema.index({ isActive: 1 });

export interface RoleDtoInput {
  _id: Types.ObjectId | string;
  code: OfficialRole;
  name: string;
  description?: string;
  permissionCodes: readonly string[];
  defaultScopeType: ScopeType;
  isSystemRole: boolean;
  isActive: boolean;
  version: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

export function toRoleDto(role: RoleDtoInput): RoleDto {
  const knownPermissions: PermissionCode[] = [];
  for (const code of role.permissionCodes) {
    if (isKnownPermissionCode(code)) {
      knownPermissions.push(code);
    }
  }

  return {
    id: typeof role._id === 'string' ? role._id : role._id.toString(),
    code: role.code,
    name: role.name,
    description: role.description ?? '',
    permissionCodes: knownPermissions,
    defaultScopeType: role.defaultScopeType,
    isSystemRole: role.isSystemRole,
    isActive: role.isActive,
    version: role.version,
    createdAt: toIsoString(role.createdAt),
    updatedAt: toIsoString(role.updatedAt),
  };
}
