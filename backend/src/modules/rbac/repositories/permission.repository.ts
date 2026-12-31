import { Types } from 'mongoose';
import {
  requireRbacModels,
  type PermissionDocument,
  type RbacConnectionProvider,
} from '../models/index.js';

export interface PermissionFilter {
  module?: string;
  isActive?: boolean;
}

export interface UpsertPermissionInput {
  code: string;
  module: string;
  action: string;
  description: string;
  isActive?: boolean;
  actorUserId?: string | null;
}

export interface PermissionRepository {
  findAllActive(): Promise<PermissionDocument[]>;
  findAll(filter?: PermissionFilter): Promise<PermissionDocument[]>;
  findByCode(code: string): Promise<PermissionDocument | null>;
  findByCodes(codes: readonly string[]): Promise<PermissionDocument[]>;
  upsertPermission(input: UpsertPermissionInput): Promise<PermissionDocument>;
}

export function createPermissionRepository(
  getConnection: RbacConnectionProvider,
): PermissionRepository {
  function getPermissionModel() {
    return requireRbacModels(getConnection).Permission;
  }

  return {
    async findAllActive(): Promise<PermissionDocument[]> {
      const Permission = getPermissionModel();
      return Permission.find({ isDeleted: false, isActive: true })
        .sort({ module: 1, action: 1 })
        .exec();
    },

    async findAll(filter: PermissionFilter = {}): Promise<PermissionDocument[]> {
      const Permission = getPermissionModel();
      const query: Record<string, unknown> = { isDeleted: false };
      if (filter.module !== undefined) {
        query['module'] = filter.module.trim();
      }
      if (filter.isActive !== undefined) {
        query['isActive'] = filter.isActive;
      }
      return Permission.find(query).sort({ module: 1, action: 1 }).exec();
    },

    async findByCode(code: string): Promise<PermissionDocument | null> {
      const Permission = getPermissionModel();
      const normalized = code.trim();
      if (normalized.length === 0) {
        return null;
      }
      return Permission.findOne({ code: normalized, isDeleted: false }).exec();
    },

    async findByCodes(codes: readonly string[]): Promise<PermissionDocument[]> {
      const Permission = getPermissionModel();
      if (codes.length === 0) {
        return [];
      }
      return Permission.find({ code: { $in: [...codes] }, isDeleted: false }).exec();
    },

    async upsertPermission(input: UpsertPermissionInput): Promise<PermissionDocument> {
      const Permission = getPermissionModel();
      const actorId =
        input.actorUserId !== undefined &&
        input.actorUserId !== null &&
        Types.ObjectId.isValid(input.actorUserId)
          ? new Types.ObjectId(input.actorUserId)
          : null;

      const doc = await Permission.findOneAndUpdate(
        { code: input.code, isDeleted: false },
        {
          $set: {
            module: input.module,
            action: input.action,
            description: input.description,
            isActive: input.isActive ?? true,
            updatedBy: actorId,
          },
          $setOnInsert: {
            code: input.code,
            isDeleted: false,
            version: 1,
            schemaVersion: 1,
            createdBy: actorId,
          },
        },
        { upsert: true, new: true, runValidators: true },
      ).exec();

      if (doc === null) {
        throw new Error(`Failed to upsert permission "${input.code}"`);
      }

      return doc;
    },
  };
}
