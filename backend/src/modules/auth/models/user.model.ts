import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import type {
  OfficialRole,
  PasswordHistoryEntry,
  SafeUserDto,
  ScopeType,
  UserScope,
  UserStatus,
} from '../../../types/auth.js';
import { OFFICIAL_ROLES, SCOPE_TYPES, USER_STATUSES } from '../constants.js';

export interface UserScopeDocument {
  type: ScopeType;
  districtId: Types.ObjectId | null;
  societyId: Types.ObjectId | null;
  pacsId: Types.ObjectId | null;
  departmentId: Types.ObjectId | null;
  districtIds: Types.ObjectId[];
  societyIds: Types.ObjectId[];
  pacsIds: Types.ObjectId[];
  assignedCourseIds: Types.ObjectId[];
}

export interface UserRecord {
  _id: Types.ObjectId;
  loginId: string;
  fullName: string;
  email?: string;
  mobile?: string;
  passwordHash: string;
  pepperVersion: number;
  passwordHistory: PasswordHistoryEntry[];
  passwordChangedAt: Date | null;
  mustChangePassword: boolean;
  tokenVersion: number;
  roleId: Types.ObjectId;
  roleCode: OfficialRole;
  allowPermissions: string[];
  denyPermissions: string[];
  scope: UserScopeDocument;
  status: UserStatus;
  failedLoginAttempts: number;
  lockUntil: Date | null;
  lastLoginAt: Date | null;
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

export type UserDocument = HydratedDocument<UserRecord>;
export type UserModel = Model<UserRecord>;

const SENSITIVE_USER_KEYS = [
  'passwordHash',
  'passwordHistory',
  'pepperVersion',
  'failedLoginAttempts',
  'lockUntil',
  '__v',
  'isDeleted',
  'deletedAt',
  'deletedBy',
] as const;

function sanitizeUserObject(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  for (const key of SENSITIVE_USER_KEYS) {
    delete ret[key];
  }
  return ret;
}

const PasswordHistoryEntrySchema = new Schema<PasswordHistoryEntry>(
  {
    hash: { type: String, required: true },
    pepperVersion: { type: Number, required: true, min: 1 },
    changedAt: { type: Date, required: true },
  },
  { _id: false },
);

const UserScopeSchema = new Schema<UserScopeDocument>(
  {
    type: {
      type: String,
      enum: SCOPE_TYPES,
      required: true,
    },
    districtId: { type: Schema.Types.ObjectId, default: null },
    societyId: { type: Schema.Types.ObjectId, default: null },
    pacsId: { type: Schema.Types.ObjectId, default: null },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    districtIds: { type: [Schema.Types.ObjectId], default: [] },
    societyIds: { type: [Schema.Types.ObjectId], default: [] },
    pacsIds: { type: [Schema.Types.ObjectId], default: [] },
    assignedCourseIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { _id: false },
);

export const UserSchema = new Schema<UserRecord>(
  {
    loginId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 64,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 150,
    },
    email: {
      type: String,
      required: false,
      trim: true,
      lowercase: true,
    },
    mobile: {
      type: String,
      required: false,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    pepperVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    passwordHistory: {
      type: [PasswordHistoryEntrySchema],
      default: [],
      select: false,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    roleId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    roleCode: {
      type: String,
      enum: OFFICIAL_ROLES,
      required: true,
    },
    allowPermissions: {
      type: [String],
      default: [],
    },
    denyPermissions: {
      type: [String],
      default: [],
    },
    scope: {
      type: UserScopeSchema,
      required: true,
    },
    status: {
      type: String,
      enum: USER_STATUSES,
      required: true,
      default: 'ACTIVE',
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    lockUntil: {
      type: Date,
      default: null,
      select: false,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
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
      default: 1,
      min: 1,
    },
    schemaVersion: {
      type: Number,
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
    collection: 'users',
    timestamps: true,
    toJSON: {
      transform: sanitizeUserObject,
    },
    toObject: {
      transform: sanitizeUserObject,
    },
  },
);

UserSchema.index(
  { loginId: 1 },
  {
    unique: true,
    partialFilterExpression: { isDeleted: false },
  },
);

UserSchema.index(
  { email: 1 },
  {
    unique: true,
    partialFilterExpression: {
      isDeleted: false,
      email: { $type: 'string' },
    },
  },
);

UserSchema.index({ roleCode: 1, status: 1 });
UserSchema.index({
  'scope.districtId': 1,
  'scope.societyId': 1,
  'scope.pacsId': 1,
  'scope.departmentId': 1,
});

function toNullableIdString(value: Types.ObjectId | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'string' ? value : value.toString();
}

function toIdStringArray(values: readonly (Types.ObjectId | string)[] | undefined): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  return values.map((entry) => (typeof entry === 'string' ? entry : entry.toString()));
}

export interface UserScopeLike {
  type: ScopeType;
  districtId?: Types.ObjectId | string | null;
  societyId?: Types.ObjectId | string | null;
  pacsId?: Types.ObjectId | string | null;
  departmentId?: Types.ObjectId | string | null;
  districtIds?: readonly (Types.ObjectId | string)[];
  societyIds?: readonly (Types.ObjectId | string)[];
  pacsIds?: readonly (Types.ObjectId | string)[];
  assignedCourseIds?: readonly (Types.ObjectId | string)[];
}

export function toUserScope(scope: UserScopeLike): UserScope {
  return {
    type: scope.type,
    districtId: toNullableIdString(scope.districtId),
    societyId: toNullableIdString(scope.societyId),
    pacsId: toNullableIdString(scope.pacsId),
    departmentId: toNullableIdString(scope.departmentId),
    districtIds: toIdStringArray(scope.districtIds),
    societyIds: toIdStringArray(scope.societyIds),
    pacsIds: toIdStringArray(scope.pacsIds),
    assignedCourseIds: toIdStringArray(scope.assignedCourseIds),
  };
}

export interface SafeUserInput {
  _id: Types.ObjectId | string;
  loginId: string;
  fullName: string;
  email?: string;
  roleCode: OfficialRole;
  scope: UserScopeLike;
  status: UserStatus;
  mustChangePassword?: boolean;
  lastLoginAt?: Date | string | null;
}

export function toSafeUserDto(user: SafeUserInput): SafeUserDto {
  const id = typeof user._id === 'string' ? user._id : user._id.toString();
  const lastLoginAt =
    user.lastLoginAt instanceof Date
      ? user.lastLoginAt.toISOString()
      : typeof user.lastLoginAt === 'string'
        ? user.lastLoginAt
        : null;

  const dto: SafeUserDto = {
    id,
    loginId: user.loginId,
    fullName: user.fullName,
    roleCode: user.roleCode,
    scope: toUserScope(user.scope),
    status: user.status,
    mustChangePassword: Boolean(user.mustChangePassword),
    lastLoginAt,
  };

  if (typeof user.email === 'string' && user.email.length > 0) {
    dto.email = user.email;
  }

  return dto;
}
