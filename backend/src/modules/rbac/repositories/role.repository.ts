import { Types, type ClientSession } from 'mongoose';
import { ConflictError, ErrorCode } from '../../../shared/errors.js';
import type { OfficialRole, ScopeType } from '../../../types/auth.js';
import { isOfficialRole, isStrictObjectId } from '../constants.js';
import {
  requireRbacModels,
  type RbacConnectionProvider,
  type RoleDocument,
} from '../models/index.js';

export interface RoleFilter {
  isActive?: boolean;
}

export interface CreateRoleInput {
  code: OfficialRole;
  name: string;
  description?: string;
  permissionCodes: readonly string[];
  defaultScopeType: ScopeType;
  isSystemRole?: boolean;
  isActive?: boolean;
  actorUserId?: string | null;
  session?: ClientSession;
}

export interface UpdateRoleWithVersionInput {
  roleId: string;
  expectedVersion: number;
  name?: string;
  description?: string;
  permissionCodes?: readonly string[];
  defaultScopeType?: ScopeType;
  isActive?: boolean;
  actorUserId?: string | null;
  session?: ClientSession;
}

export interface UpsertSystemRoleInput {
  code: OfficialRole;
  name: string;
  description: string;
  permissionCodes: readonly string[];
  defaultScopeType: ScopeType;
  overwriteExisting?: boolean;
  actorUserId?: string | null;
}

export interface UpsertSystemRoleResult {
  role: RoleDocument;
  created: boolean;
  updated: boolean;
}

export interface RoleRepository {
  findActiveByIdAndCode(roleId: string, roleCode: OfficialRole): Promise<RoleDocument | null>;
  findActiveByCode(roleCode: OfficialRole): Promise<RoleDocument | null>;
  findById(roleId: string): Promise<RoleDocument | null>;
  findByCode(roleCode: string): Promise<RoleDocument | null>;
  findAll(filter?: RoleFilter): Promise<RoleDocument[]>;
  createRole(input: CreateRoleInput): Promise<RoleDocument>;
  updateRoleWithVersion(input: UpdateRoleWithVersionInput): Promise<RoleDocument | null>;
  upsertSystemRole(input: UpsertSystemRoleInput): Promise<UpsertSystemRoleResult>;
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

function toOptionalObjectId(id: string | null | undefined): Types.ObjectId | null {
  if (id === undefined || id === null || !isStrictObjectId(id)) {
    return null;
  }
  return new Types.ObjectId(id);
}

export function createRoleRepository(getConnection: RbacConnectionProvider): RoleRepository {
  function getRoleModel() {
    return requireRbacModels(getConnection).Role;
  }

  return {
    async findActiveByIdAndCode(
      roleId: string,
      roleCode: OfficialRole,
    ): Promise<RoleDocument | null> {
      const Role = getRoleModel();
      if (!isStrictObjectId(roleId) || !isOfficialRole(roleCode)) {
        return null;
      }

      return Role.findOne({
        _id: roleId,
        code: roleCode,
        isActive: true,
        isDeleted: false,
      }).exec();
    },

    async findActiveByCode(roleCode: OfficialRole): Promise<RoleDocument | null> {
      const Role = getRoleModel();
      if (!isOfficialRole(roleCode)) {
        return null;
      }

      return Role.findOne({
        code: roleCode,
        isActive: true,
        isDeleted: false,
      }).exec();
    },

    async findById(roleId: string): Promise<RoleDocument | null> {
      const Role = getRoleModel();
      if (!isStrictObjectId(roleId)) {
        return null;
      }

      return Role.findOne({ _id: roleId, isDeleted: false }).exec();
    },

    async findByCode(roleCode: string): Promise<RoleDocument | null> {
      const Role = getRoleModel();
      if (!isOfficialRole(roleCode)) {
        return null;
      }

      return Role.findOne({ code: roleCode, isDeleted: false }).exec();
    },

    async findAll(filter: RoleFilter = {}): Promise<RoleDocument[]> {
      const Role = getRoleModel();
      const query: Record<string, unknown> = { isDeleted: false };
      if (filter.isActive !== undefined) {
        query['isActive'] = filter.isActive;
      }
      return Role.find(query).sort({ code: 1 }).exec();
    },

    async createRole(input: CreateRoleInput): Promise<RoleDocument> {
      const Role = getRoleModel();
      const actorId = toOptionalObjectId(input.actorUserId);
      const roleDoc = {
        code: input.code,
        name: input.name,
        description: input.description ?? '',
        permissionCodes: [...input.permissionCodes],
        defaultScopeType: input.defaultScopeType,
        isSystemRole: input.isSystemRole ?? false,
        isActive: input.isActive ?? true,
        isDeleted: false,
        version: 1,
        schemaVersion: 1,
        createdBy: actorId,
        updatedBy: actorId,
      };

      try {
        if (input.session !== undefined) {
          const [created] = await Role.create([roleDoc], { session: input.session });
          if (created === undefined) {
            throw new Error(`Failed to create role "${input.code}"`);
          }
          return created;
        }
        return await Role.create(roleDoc);
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          throw new ConflictError(
            `Role "${input.code}" already exists`,
            ErrorCode.CONFLICT_STALE_VERSION,
          );
        }
        throw err;
      }
    },

    async updateRoleWithVersion(input: UpdateRoleWithVersionInput): Promise<RoleDocument | null> {
      const Role = getRoleModel();
      if (!isStrictObjectId(input.roleId)) {
        return null;
      }

      const setFields: Record<string, unknown> = {
        updatedBy: toOptionalObjectId(input.actorUserId),
      };

      if (input.name !== undefined) {
        setFields['name'] = input.name;
      }
      if (input.description !== undefined) {
        setFields['description'] = input.description;
      }
      if (input.permissionCodes !== undefined) {
        setFields['permissionCodes'] = [...input.permissionCodes];
      }
      if (input.defaultScopeType !== undefined) {
        setFields['defaultScopeType'] = input.defaultScopeType;
      }
      if (input.isActive !== undefined) {
        setFields['isActive'] = input.isActive;
      }

      return Role.findOneAndUpdate(
        {
          _id: input.roleId,
          isDeleted: false,
          version: input.expectedVersion,
        },
        {
          $set: setFields,
          $inc: { version: 1 },
        },
        {
          returnDocument: 'after',
          runValidators: true,
          ...(input.session !== undefined ? { session: input.session } : {}),
        },
      ).exec();
    },

    async upsertSystemRole(input: UpsertSystemRoleInput): Promise<UpsertSystemRoleResult> {
      const Role = getRoleModel();
      const actorId = toOptionalObjectId(input.actorUserId);
      const existing = await Role.findOne({ code: input.code, isDeleted: false }).exec();

      if (existing === null) {
        try {
          const created = await Role.create({
            code: input.code,
            name: input.name,
            description: input.description,
            permissionCodes: [...input.permissionCodes],
            defaultScopeType: input.defaultScopeType,
            isSystemRole: true,
            isActive: true,
            isDeleted: false,
            version: 1,
            schemaVersion: 1,
            createdBy: actorId,
            updatedBy: actorId,
          });
          return { role: created, created: true, updated: false };
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            const raced = await Role.findOne({ code: input.code, isDeleted: false }).exec();
            if (raced !== null) {
              return { role: raced, created: false, updated: false };
            }
          }
          throw err;
        }
      }

      if (input.overwriteExisting === true) {
        const updated = await Role.findOneAndUpdate(
          { _id: existing._id, isDeleted: false },
          {
            $set: {
              name: input.name,
              description: input.description,
              permissionCodes: [...input.permissionCodes],
              defaultScopeType: input.defaultScopeType,
              isSystemRole: true,
              isActive: true,
              updatedBy: actorId,
            },
            $inc: { version: 1 },
          },
          { returnDocument: 'after', runValidators: true },
        ).exec();

        return {
          role: updated ?? existing,
          created: false,
          updated: updated !== null,
        };
      }

      return { role: existing, created: false, updated: false };
    },
  };
}
