import type { ClientSession, Types } from 'mongoose';
import type { ResolvedUserScope } from '../../../types/rbac.js';
import { DEPARTMENT_LEVELS } from '../../rbac/constants.js';
import type {
  RowImportOutcome,
  UploadEntityType,
  UploadRowRecord,
  UploadsModels,
} from '../models/upload.models.js';

export interface ImportReferenceSnapshot {
  districtByCode: Map<string, { _id: Types.ObjectId; code: string; name: string; status: string }>;
  societyByCode: Map<
    string,
    { _id: Types.ObjectId; code: string; name: string; districtId: Types.ObjectId; status: string }
  >;
  pacsByCode: Map<
    string,
    {
      _id: Types.ObjectId;
      code: string;
      name: string;
      districtId: Types.ObjectId;
      societyId: Types.ObjectId;
      status: string;
    }
  >;
  deptByCode: Map<string, { _id: Types.ObjectId; code: string; name: string; status: string }>;
}

export interface PreflightEvaluation {
  outcome: RowImportOutcome;
  reason: string | null;
  targetId: Types.ObjectId | null;
  payload: Record<string, unknown> | null;
}

export interface EntityImportAdapter {
  entityType: UploadEntityType;
  targetCollection: string | null;
  importBlockedReason: string | null;
  preflightRow(
    row: UploadRowRecord,
    refs: ImportReferenceSnapshot,
    seenKeys: Set<string>,
    scope: ResolvedUserScope,
    batchScope: {
      districtId: Types.ObjectId | null;
      societyId: Types.ObjectId | null;
      pacsId: Types.ObjectId | null;
    },
    actorId: Types.ObjectId,
  ): PreflightEvaluation;
  insertRow?(
    models: UploadsModels,
    payload: Record<string, unknown>,
    session: ClientSession | null,
  ): Promise<Types.ObjectId>;
}

function normCode(raw: string | undefined): string {
  return (raw ?? '').trim().toUpperCase();
}

function normText(raw: string | undefined): string {
  return (raw ?? '').trim();
}

export async function loadImportReferenceSnapshot(
  models: UploadsModels,
  session: ClientSession | null = null,
): Promise<ImportReferenceSnapshot> {
  const opt = session ? { session } : {};
  const [districts, societies, pacsList, departments] = await Promise.all([
    models.District.find({ isDeleted: false }, null, opt).select('_id code name status').lean().exec(),
    models.Society.find({ isDeleted: false }, null, opt)
      .select('_id code name districtId status')
      .lean()
      .exec(),
    models.Pacs.find({ isDeleted: false }, null, opt)
      .select('_id code name districtId societyId status')
      .lean()
      .exec(),
    models.Department.find({ isDeleted: false }, null, opt).select('_id code name status').lean().exec(),
  ]);

  return {
    districtByCode: new Map(districts.map((d) => [d.code.toUpperCase(), d])),
    societyByCode: new Map(societies.map((s) => [s.code.toUpperCase(), s])),
    pacsByCode: new Map(pacsList.map((p) => [p.code.toUpperCase(), p])),
    deptByCode: new Map(departments.map((d) => [d.code.toUpperCase(), d])),
  };
}

export const IMPORT_ADAPTERS: Readonly<Record<UploadEntityType, EntityImportAdapter>> = {
  DISTRICTS: {
    entityType: 'DISTRICTS',
    targetCollection: 'districts',
    importBlockedReason: null,
    preflightRow(row, refs, seenKeys, _scope, _batchScope, actorId) {
      const code = normCode(row.rawData['code']);
      const name = normText(row.rawData['name']);
      const stateCode = normCode(row.rawData['stateCode']) || null;
      if (!code || code.length < 2 || code.length > 32) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'District code must be 2–32 characters', targetId: null, payload: null };
      }
      if (!name || name.length < 2 || name.length > 150) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'District name must be 2–150 characters', targetId: null, payload: null };
      }
      if (seenKeys.has(code)) {
        return { outcome: 'CONFLICT', reason: `Duplicate district code "${code}" within eligible rows`, targetId: null, payload: null };
      }
      seenKeys.add(code);
      const existing = refs.districtByCode.get(code);
      if (existing) {
        return {
          outcome: 'EXISTS',
          reason: `District "${code}" already exists (status: ${existing.status}); will not overwrite`,
          targetId: existing._id,
          payload: null,
        };
      }
      return {
        outcome: 'ELIGIBLE',
        reason: null,
        targetId: null,
        payload: {
          code,
          name,
          stateCode,
          status: 'ACTIVE',
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          version: 1,
          createdBy: actorId,
          updatedBy: actorId,
        },
      };
    },
    async insertRow(models, payload, session) {
      const opts = session ? { session } : {};
      const docs = await models.District.create([payload], opts);
      return docs[0]!._id;
    },
  },

  SOCIETIES: {
    entityType: 'SOCIETIES',
    targetCollection: 'societies',
    importBlockedReason: null,
    preflightRow(row, refs, seenKeys, scope, batchScope, actorId) {
      const code = normCode(row.rawData['code']);
      const name = normText(row.rawData['name']);
      const districtCode = normCode(row.rawData['districtCode']);
      const registrationNumber = normText(row.rawData['registrationNumber']) || null;
      if (!code || code.length < 2 || code.length > 32) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'Society code must be 2–32 characters', targetId: null, payload: null };
      }
      if (!name || name.length < 2 || name.length > 150) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'Society name must be 2–150 characters', targetId: null, payload: null };
      }
      if (!districtCode) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'districtCode is required', targetId: null, payload: null };
      }
      const dist = refs.districtByCode.get(districtCode);
      if (!dist || dist.status !== 'ACTIVE') {
        return {
          outcome: 'PREFLIGHT_REJECTED',
          reason: `Parent District "${districtCode}" does not exist or is not ACTIVE`,
          targetId: null,
          payload: null,
        };
      }
      if (scope.type === 'DISTRICT' && scope.districtId && dist._id.toString() !== scope.districtId) {
        return { outcome: 'CONFLICT', reason: `District "${districtCode}" is outside your authorized scope`, targetId: null, payload: null };
      }
      if (batchScope.districtId && dist._id.toString() !== batchScope.districtId.toString()) {
        return { outcome: 'CONFLICT', reason: `District "${districtCode}" does not match target batch District`, targetId: null, payload: null };
      }
      if (seenKeys.has(code)) {
        return { outcome: 'CONFLICT', reason: `Duplicate society code "${code}" within eligible rows`, targetId: null, payload: null };
      }
      seenKeys.add(code);
      const existing = refs.societyByCode.get(code);
      if (existing) {
        return {
          outcome: 'EXISTS',
          reason: `Society "${code}" already exists (status: ${existing.status}); will not overwrite`,
          targetId: existing._id,
          payload: null,
        };
      }
      return {
        outcome: 'ELIGIBLE',
        reason: null,
        targetId: null,
        payload: {
          code,
          name,
          registrationNumber,
          districtId: dist._id,
          status: 'ACTIVE',
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          version: 1,
          createdBy: actorId,
          updatedBy: actorId,
        },
      };
    },
    async insertRow(models, payload, session) {
      const opts = session ? { session } : {};
      const docs = await models.Society.create([payload], opts);
      return docs[0]!._id;
    },
  },

  PACS: {
    entityType: 'PACS',
    targetCollection: 'pacs',
    importBlockedReason: null,
    preflightRow(row, refs, seenKeys, scope, batchScope, actorId) {
      const code = normCode(row.rawData['code']);
      const name = normText(row.rawData['name']);
      const districtCode = normCode(row.rawData['districtCode']);
      const societyCode = normCode(row.rawData['societyCode']);
      const registrationNumber = normText(row.rawData['registrationNumber']) || null;
      if (!code || code.length < 2 || code.length > 32) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'PACS code must be 2–32 characters', targetId: null, payload: null };
      }
      if (!name || name.length < 2 || name.length > 150) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'PACS name must be 2–150 characters', targetId: null, payload: null };
      }
      const dist = refs.districtByCode.get(districtCode);
      const soc = refs.societyByCode.get(societyCode);
      if (!dist || dist.status !== 'ACTIVE') {
        return { outcome: 'PREFLIGHT_REJECTED', reason: `Parent District "${districtCode}" does not exist or is not ACTIVE`, targetId: null, payload: null };
      }
      if (!soc || soc.status !== 'ACTIVE') {
        return { outcome: 'PREFLIGHT_REJECTED', reason: `Parent Society "${societyCode}" does not exist or is not ACTIVE`, targetId: null, payload: null };
      }
      if (soc.districtId.toString() !== dist._id.toString()) {
        return { outcome: 'CONFLICT', reason: `Society "${societyCode}" does not belong to District "${districtCode}"`, targetId: null, payload: null };
      }
      if (scope.type === 'DISTRICT' && scope.districtId && dist._id.toString() !== scope.districtId) {
        return { outcome: 'CONFLICT', reason: `District "${districtCode}" is outside your authorized scope`, targetId: null, payload: null };
      }
      if (scope.type === 'SOCIETY' && scope.societyId && soc._id.toString() !== scope.societyId) {
        return { outcome: 'CONFLICT', reason: `Society "${societyCode}" is outside your authorized scope`, targetId: null, payload: null };
      }
      if (batchScope.districtId && dist._id.toString() !== batchScope.districtId.toString()) {
        return { outcome: 'CONFLICT', reason: `District "${districtCode}" does not match target batch District`, targetId: null, payload: null };
      }
      if (batchScope.societyId && soc._id.toString() !== batchScope.societyId.toString()) {
        return { outcome: 'CONFLICT', reason: `Society "${societyCode}" does not match target batch Society`, targetId: null, payload: null };
      }
      if (seenKeys.has(code)) {
        return { outcome: 'CONFLICT', reason: `Duplicate PACS code "${code}" within eligible rows`, targetId: null, payload: null };
      }
      seenKeys.add(code);
      const existing = refs.pacsByCode.get(code);
      if (existing) {
        return {
          outcome: 'EXISTS',
          reason: `PACS "${code}" already exists (status: ${existing.status}); will not overwrite`,
          targetId: existing._id,
          payload: null,
        };
      }
      return {
        outcome: 'ELIGIBLE',
        reason: null,
        targetId: null,
        payload: {
          code,
          name,
          registrationNumber,
          districtId: dist._id,
          societyId: soc._id,
          status: 'ACTIVE',
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          version: 1,
          createdBy: actorId,
          updatedBy: actorId,
        },
      };
    },
    async insertRow(models, payload, session) {
      const opts = session ? { session } : {};
      const docs = await models.Pacs.create([payload], opts);
      return docs[0]!._id;
    },
  },

  DEPARTMENTS: {
    entityType: 'DEPARTMENTS',
    targetCollection: 'departments',
    importBlockedReason: null,
    preflightRow(row, refs, seenKeys, _scope, batchScope, actorId) {
      const code = normCode(row.rawData['code']);
      const name = normText(row.rawData['name']);
      const level = normCode(row.rawData['level']);
      const description = normText(row.rawData['description']);
      if (!code || code.length < 2 || code.length > 32) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'Department code must be 2–32 characters', targetId: null, payload: null };
      }
      if (!name || name.length < 2 || name.length > 150) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'Department name must be 2–150 characters', targetId: null, payload: null };
      }
      if (!(DEPARTMENT_LEVELS as readonly string[]).includes(level)) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: `Invalid level "${level}"`, targetId: null, payload: null };
      }

      const distCode = normCode(row.rawData['districtCode']);
      const socCode = normCode(row.rawData['societyCode']);
      const pacsCode = normCode(row.rawData['pacsCode']);
      const dist = distCode ? refs.districtByCode.get(distCode) : undefined;
      const soc = socCode ? refs.societyByCode.get(socCode) : undefined;
      const pacs = pacsCode ? refs.pacsByCode.get(pacsCode) : undefined;

      const districtId = dist?._id ?? (level === 'DISTRICT' ? batchScope.districtId : null);
      const societyId = soc?._id ?? (level === 'SOCIETY' ? batchScope.societyId : null);
      const pacsId = pacs?._id ?? (level === 'PACS' ? batchScope.pacsId : null);

      if (level === 'DISTRICT' && !districtId) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'Active districtCode is required for DISTRICT-level department', targetId: null, payload: null };
      }
      if (level === 'SOCIETY' && !societyId) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'Active societyCode is required for SOCIETY-level department', targetId: null, payload: null };
      }
      if (level === 'PACS' && !pacsId) {
        return { outcome: 'PREFLIGHT_REJECTED', reason: 'Active pacsCode is required for PACS-level department', targetId: null, payload: null };
      }
      if (seenKeys.has(code)) {
        return { outcome: 'CONFLICT', reason: `Duplicate department code "${code}" within eligible rows`, targetId: null, payload: null };
      }
      seenKeys.add(code);
      const existing = refs.deptByCode.get(code);
      if (existing) {
        return {
          outcome: 'EXISTS',
          reason: `Department "${code}" already exists (status: ${existing.status}); will not overwrite`,
          targetId: existing._id,
          payload: null,
        };
      }
      return {
        outcome: 'ELIGIBLE',
        reason: null,
        targetId: null,
        payload: {
          code,
          name,
          description,
          level,
          districtId,
          societyId,
          pacsId,
          parentDepartmentId: null,
          status: 'ACTIVE',
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          version: 1,
          schemaVersion: 1,
          createdBy: actorId,
          updatedBy: actorId,
        },
      };
    },
    async insertRow(models, payload, session) {
      const opts = session ? { session } : {};
      const docs = await models.Department.create([payload], opts);
      return docs[0]!._id;
    },
  },

  BANK_STATEMENT: {
    entityType: 'BANK_STATEMENT',
    targetCollection: null,
    importBlockedReason:
      'UQ-06 pending stakeholder approval: ERP Bank Statement summary sheets do not have an approved target collection or financial mapping (bank_accounts requires encrypted account number, IFSC, ownerType, and blind-index hash).',
    preflightRow() {
      return {
        outcome: 'PREFLIGHT_REJECTED',
        reason: 'UQ-06 pending approval — no verified target collection for BANK_STATEMENT',
        targetId: null,
        payload: null,
      };
    },
  },
};
