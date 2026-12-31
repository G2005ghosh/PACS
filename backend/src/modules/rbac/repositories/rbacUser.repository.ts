import { Types, type ClientSession } from 'mongoose';
import type { OfficialRole, UserScope } from '../../../types/auth.js';
import type { UserDocument, UserModel, UserScopeDocument } from '../../auth/models/user.model.js';
import { isStrictObjectId } from '../constants.js';
import { requireRbacModels, type RbacConnectionProvider } from '../models/index.js';

export interface UpdateUserRoleScopeInput {
  userId: string;
  expectedVersion: number;
  roleId?: string;
  roleCode?: OfficialRole;
  allowPermissions?: readonly string[];
  denyPermissions?: readonly string[];
  scope?: UserScope;
  bumpTokenVersion?: boolean;
  actorUserId: string;
  session?: ClientSession;
}

export interface RbacUserRepository {
  getUserModel(): UserModel;
  findActiveById(userId: string): Promise<UserDocument | null>;
  updateRoleAndScopeWithVersion(input: UpdateUserRoleScopeInput): Promise<UserDocument | null>;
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
          new: true,
          runValidators: true,
          ...(input.session !== undefined ? { session: input.session } : {}),
        },
      ).exec();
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
