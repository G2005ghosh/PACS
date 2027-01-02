import { Types, type ClientSession } from 'mongoose';
import type { OfficialRole, UserScope, UserStatus } from '../../../types/auth.js';
import type { UserDocument, UserModel, UserScopeDocument } from '../../auth/models/user.model.js';
import { isStrictObjectId } from '../constants.js';
import { requireRbacModels, type RbacConnectionProvider } from '../models/index.js';

export interface CreateUserRepoInput {
  loginId: string;
  fullName: string;
  email?: string;
  mobile?: string;
  passwordHash: string;
  pepperVersion: number;
  mustChangePassword: boolean;
  roleId: string;
  roleCode: OfficialRole;
  scope: UserScope;
  actorUserId: string;
  now: Date;
  session?: ClientSession;
}

export interface UpdateUserRoleScopeInput {
  userId: string;
  expectedVersion: number;
  fullName?: string;
  email?: string | null;
  mobile?: string | null;
  roleId?: string;
  roleCode?: OfficialRole;
  allowPermissions?: readonly string[];
  denyPermissions?: readonly string[];
  scope?: UserScope;
  bumpTokenVersion?: boolean;
  actorUserId: string;
  session?: ClientSession;
}

export interface UpdateUserStatusRepoInput {
  userId: string;
  expectedVersion: number;
  status: UserStatus;
  bumpTokenVersion?: boolean;
  actorUserId: string;
  session?: ClientSession;
}

export interface SoftDeleteUserRepoInput {
  userId: string;
  expectedVersion?: number;
  actorUserId: string;
  deletedAt: Date;
  session?: ClientSession;
}

export interface RbacUserRepository {
  getUserModel(): UserModel;
  findActiveById(userId: string): Promise<UserDocument | null>;
  findByLoginId(loginId: string): Promise<UserDocument | null>;
  createUser(input: CreateUserRepoInput): Promise<UserDocument>;
  updateRoleAndScopeWithVersion(input: UpdateUserRoleScopeInput): Promise<UserDocument | null>;
  updateStatusWithVersion(input: UpdateUserStatusRepoInput): Promise<UserDocument | null>;
  softDeleteWithVersion(input: SoftDeleteUserRepoInput): Promise<UserDocument | null>;
  countActiveCentralAdmins(session?: ClientSession): Promise<number>;
  countActiveByRoleId(roleId: string): Promise<number>;
}

function toNullableObjectId(id: string | null): Types.ObjectId | null {
  if (id === null || !isStrictObjectId(id)) {
    return null;
  }
  return new Types.ObjectId(id);
}

function toObjectIdArray(ids: readonly string[]): Types.ObjectId[] {
  return ids.filter((id) => isStrictObjectId(id)).map((id) => new Types.ObjectId(id));
}

function toUserScopeDocument(scope: UserScope): UserScopeDocument {
  return {
    type: scope.type,
    districtId: toNullableObjectId(scope.districtId),
    societyId: toNullableObjectId(scope.societyId),
    pacsId: toNullableObjectId(scope.pacsId),
    departmentId: toNullableObjectId(scope.departmentId),
    districtIds: toObjectIdArray(scope.districtIds),
    societyIds: toObjectIdArray(scope.societyIds),
    pacsIds: toObjectIdArray(scope.pacsIds),
    assignedCourseIds: toObjectIdArray(scope.assignedCourseIds),
  };
}

export function createRbacUserRepository(
  getConnection: RbacConnectionProvider,
): RbacUserRepository {
  function getUserModel(): UserModel {
    return requireRbacModels(getConnection).User;
  }

  return {
    getUserModel,

    async findActiveById(userId: string): Promise<UserDocument | null> {
      const User = getUserModel();
      if (!isStrictObjectId(userId)) {
        return null;
      }

      return User.findOne({ _id: userId, isDeleted: false }).exec();
    },

    async findByLoginId(loginId: string): Promise<UserDocument | null> {
      const User = getUserModel();
      return User.findOne({ loginId: loginId.trim().toLowerCase(), isDeleted: false }).exec();
    },

    async createUser(input: CreateUserRepoInput): Promise<UserDocument> {
      const User = getUserModel();
      const actorId = isStrictObjectId(input.actorUserId)
        ? new Types.ObjectId(input.actorUserId)
        : null;

      const docData: Record<string, unknown> = {
        loginId: input.loginId.trim().toLowerCase(),
        fullName: input.fullName.trim(),
        passwordHash: input.passwordHash,
        pepperVersion: input.pepperVersion,
        passwordHistory: [],
        passwordChangedAt: input.now,
        mustChangePassword: input.mustChangePassword,
        tokenVersion: 1,
        roleId: new Types.ObjectId(input.roleId),
        roleCode: input.roleCode,
        allowPermissions: [],
        denyPermissions: [],
        scope: toUserScopeDocument(input.scope),
        status: 'ACTIVE',
        failedLoginAttempts: 0,
        lockUntil: null,
        lastLoginAt: null,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        version: 1,
        schemaVersion: 1,
        createdBy: actorId,
        updatedBy: actorId,
      };
      if (input.email !== undefined) docData['email'] = input.email.trim().toLowerCase();
      if (input.mobile !== undefined) docData['mobile'] = input.mobile.trim();

      const [created] = await User.create(
        [docData],
        input.session !== undefined ? { session: input.session } : undefined,
      );
      if (created === undefined) {
        throw new Error('Failed to persist user document');
      }
      return created;
    },

    async updateRoleAndScopeWithVersion(
      input: UpdateUserRoleScopeInput,
    ): Promise<UserDocument | null> {
      const User = getUserModel();
      if (!isStrictObjectId(input.userId)) {
        return null;
      }

      const setFields: Record<string, unknown> = {
        updatedBy: isStrictObjectId(input.actorUserId)
          ? new Types.ObjectId(input.actorUserId)
          : null,
      };
      const unsetFields: Record<string, 1> = {};

      if (input.fullName !== undefined) {
        setFields['fullName'] = input.fullName.trim();
      }
      if (input.email === null) {
        unsetFields['email'] = 1;
      } else if (input.email !== undefined) {
        setFields['email'] = input.email.trim().toLowerCase();
      }
      if (input.mobile === null) {
        unsetFields['mobile'] = 1;
      } else if (input.mobile !== undefined) {
        setFields['mobile'] = input.mobile.trim();
      }

      if (input.roleId !== undefined) {
        if (!isStrictObjectId(input.roleId)) {
          return null;
        }
        setFields['roleId'] = new Types.ObjectId(input.roleId);
      }

      if (input.roleCode !== undefined) {
        setFields['roleCode'] = input.roleCode;
      }

      if (input.allowPermissions !== undefined) {
        setFields['allowPermissions'] = [...input.allowPermissions];
      }

      if (input.denyPermissions !== undefined) {
        setFields['denyPermissions'] = [...input.denyPermissions];
      }

      if (input.scope !== undefined) {
        setFields['scope'] = toUserScopeDocument(input.scope);
      }

      const incFields: Record<string, number> = {
        version: 1,
      };
      if (input.bumpTokenVersion === true) {
        incFields['tokenVersion'] = 1;
      }

      const updateDoc: Record<string, unknown> = {
        $set: setFields,
        $inc: incFields,
      };
      if (Object.keys(unsetFields).length > 0) {
        updateDoc['$unset'] = unsetFields;
      }

      return User.findOneAndUpdate(
        {
          _id: input.userId,
          isDeleted: false,
          version: input.expectedVersion,
        },
        updateDoc,
        {
          returnDocument: 'after',
          runValidators: true,
          ...(input.session !== undefined ? { session: input.session } : {}),
        },
      ).exec();
    },

    async updateStatusWithVersion(
      input: UpdateUserStatusRepoInput,
    ): Promise<UserDocument | null> {
      const User = getUserModel();
      if (!isStrictObjectId(input.userId)) {
        return null;
      }

      const setFields: Record<string, unknown> = {
        status: input.status,
        updatedBy: isStrictObjectId(input.actorUserId)
          ? new Types.ObjectId(input.actorUserId)
          : null,
      };
      if (input.status === 'ACTIVE') {
        setFields['failedLoginAttempts'] = 0;
        setFields['lockUntil'] = null;
      }

      const incFields: Record<string, number> = { version: 1 };
      if (input.bumpTokenVersion === true) {
        incFields['tokenVersion'] = 1;
      }

      return User.findOneAndUpdate(
        {
          _id: input.userId,
          isDeleted: false,
          version: input.expectedVersion,
        },
        {
          $set: setFields,
          $inc: incFields,
        },
        {
          returnDocument: 'after',
          runValidators: true,
          ...(input.session !== undefined ? { session: input.session } : {}),
        },
      ).exec();
    },

    async softDeleteWithVersion(
      input: SoftDeleteUserRepoInput,
    ): Promise<UserDocument | null> {
      const User = getUserModel();
      if (!isStrictObjectId(input.userId)) {
        return null;
      }

      const actorObjectId = isStrictObjectId(input.actorUserId)
        ? new Types.ObjectId(input.actorUserId)
        : null;

      const filter: Record<string, unknown> = {
        _id: input.userId,
        isDeleted: false,
      };
      if (input.expectedVersion !== undefined) {
        filter['version'] = input.expectedVersion;
      }

      return User.findOneAndUpdate(
        filter,
        {
          $set: {
            isDeleted: true,
            deletedAt: input.deletedAt,
            deletedBy: actorObjectId,
            status: 'DEACTIVATED',
            updatedBy: actorObjectId,
          },
          $inc: {
            version: 1,
            tokenVersion: 1,
          },
        },
        {
          returnDocument: 'after',
          runValidators: true,
          ...(input.session !== undefined ? { session: input.session } : {}),
        },
      ).exec();
    },

    async countActiveCentralAdmins(session?: ClientSession): Promise<number> {
      const User = getUserModel();
      const query = User.countDocuments({
        roleCode: 'CENTRAL_ADMIN',
        status: 'ACTIVE',
        isDeleted: false,
      });
      if (session !== undefined) {
        query.session(session);
      }
      return query.exec();
    },

    async countActiveByRoleId(roleId: string): Promise<number> {
      const User = getUserModel();
      if (!isStrictObjectId(roleId)) {
        return 0;
      }

      return User.countDocuments({ roleId, isDeleted: false }).exec();
    },
  };
}
