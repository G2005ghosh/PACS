import type { DepartmentLevel, DepartmentStatus } from '../../../types/rbac.js';
import { isStrictObjectId } from '../constants.js';
import {
  requireRbacModels,
  type DepartmentDocument,
  type RbacConnectionProvider,
} from '../models/index.js';

export interface DepartmentFilter {
  level?: DepartmentLevel;
  districtId?: string;
  societyId?: string;
  status?: DepartmentStatus;
}

export interface DepartmentRepository {
  findActiveById(departmentId: string): Promise<DepartmentDocument | null>;
  findById(departmentId: string): Promise<DepartmentDocument | null>;
  findByCode(code: string): Promise<DepartmentDocument | null>;
  findAll(filter?: DepartmentFilter): Promise<DepartmentDocument[]>;
}

export function createDepartmentRepository(
  getConnection: RbacConnectionProvider,
): DepartmentRepository {
  function getDepartmentModel() {
    return requireRbacModels(getConnection).Department;
  }

  return {
    async findActiveById(departmentId: string): Promise<DepartmentDocument | null> {
      const Department = getDepartmentModel();
      if (!isStrictObjectId(departmentId)) {
        return null;
      }

      return Department.findOne({
        _id: departmentId,
        isDeleted: false,
        status: 'ACTIVE',
      }).exec();
    },

    async findById(departmentId: string): Promise<DepartmentDocument | null> {
      const Department = getDepartmentModel();
      if (!isStrictObjectId(departmentId)) {
        return null;
      }

      return Department.findOne({
        _id: departmentId,
        isDeleted: false,
      }).exec();
    },

    async findByCode(code: string): Promise<DepartmentDocument | null> {
      const Department = getDepartmentModel();
      const normalized = code.trim().toUpperCase();
      if (normalized.length === 0) {
        return null;
      }

      return Department.findOne({
        code: normalized,
        isDeleted: false,
      }).exec();
    },

    async findAll(filter: DepartmentFilter = {}): Promise<DepartmentDocument[]> {
      const Department = getDepartmentModel();
      const query: Record<string, unknown> = { isDeleted: false };

      if (filter.level !== undefined) {
        query['level'] = filter.level;
      }
      if (filter.districtId !== undefined) {
        if (!isStrictObjectId(filter.districtId)) {
          return [];
        }
        query['districtId'] = filter.districtId;
      }
      if (filter.societyId !== undefined) {
        if (!isStrictObjectId(filter.societyId)) {
          return [];
        }
        query['societyId'] = filter.societyId;
      }
      if (filter.status !== undefined) {
        query['status'] = filter.status;
      }

      return Department.find(query).sort({ code: 1 }).exec();
    },
  };
}
