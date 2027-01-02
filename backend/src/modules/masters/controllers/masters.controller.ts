import type { Request, Response } from 'express';
import { ErrorCode, ForbiddenError, UnauthorizedError } from '../../../shared/errors.js';
import { sendSuccess } from '../../../shared/httpResponse.js';
import { extractClientIp } from '../../auth/security/rateLimiter.js';
import type { MasterRequestMeta, MastersService } from '../services/masters.service.js';
import type {
  CreateDepartmentBody,
  CreateDistrictBody,
  CreatePacsBody,
  CreateSocietyBody,
  ListMastersQuery,
  UpdateDepartmentBody,
  UpdateDistrictBody,
  UpdateMasterStatusBody,
  UpdatePacsProfileBody,
  UpdateSocietyBody,
} from '../validators/masters.schemas.js';

function getMeta(req: Request): MasterRequestMeta {
  if (!req.auth) throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
  if (!req.scopeContext) throw new ForbiddenError('Authorization scope context is missing', ErrorCode.FORBIDDEN);
  const requestId = typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';
  const ua = req.headers['user-agent'];
  return {
    actor: req.auth,
    scope: req.scopeContext,
    requestId,
    ipAddress: extractClientIp(req),
    userAgent: typeof ua === 'string' && ua.trim() ? ua.slice(0, 512) : 'unknown',
  };
}

export function createMastersController(svc: MastersService) {
  return {
    // Districts
    async listDistricts(req: Request, res: Response) {
      const m = getMeta(req);
      const q = (req.validatedQuery ?? req.query ?? {}) as ListMastersQuery;
      const result = await svc.listDistricts(q, m.scope);
      sendSuccess(res, 200, { districts: result.districts }, m.requestId, result.meta);
    },
    async getDistrict(req: Request, res: Response) {
      const m = getMeta(req);
      const district = await svc.getDistrictById((req.params as { id: string }).id);
      res.setHeader('ETag', `"v${district.version}"`);
      sendSuccess(res, 200, { district }, m.requestId);
    },
    async createDistrict(req: Request, res: Response) {
      const m = getMeta(req);
      const district = await svc.createDistrict(req.body as CreateDistrictBody, m);
      res.setHeader('ETag', `"v${district.version}"`);
      sendSuccess(res, 201, { district }, m.requestId);
    },
    async updateDistrict(req: Request, res: Response) {
      const m = getMeta(req);
      const district = await svc.updateDistrict((req.params as { id: string }).id, req.body as UpdateDistrictBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${district.version}"`);
      sendSuccess(res, 200, { district }, m.requestId);
    },
    async updateDistrictStatus(req: Request, res: Response) {
      const m = getMeta(req);
      const district = await svc.updateDistrictStatus((req.params as { id: string }).id, req.body as UpdateMasterStatusBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${district.version}"`);
      sendSuccess(res, 200, { district }, m.requestId);
    },

    // Societies
    async listSocieties(req: Request, res: Response) {
      const m = getMeta(req);
      const q = (req.validatedQuery ?? req.query ?? {}) as ListMastersQuery;
      const result = await svc.listSocieties(q, m.scope);
      sendSuccess(res, 200, { societies: result.societies }, m.requestId, result.meta);
    },
    async getSociety(req: Request, res: Response) {
      const m = getMeta(req);
      const society = await svc.getSocietyById((req.params as { id: string }).id);
      res.setHeader('ETag', `"v${society.version}"`);
      sendSuccess(res, 200, { society }, m.requestId);
    },
    async createSociety(req: Request, res: Response) {
      const m = getMeta(req);
      const society = await svc.createSociety(req.body as CreateSocietyBody, m);
      res.setHeader('ETag', `"v${society.version}"`);
      sendSuccess(res, 201, { society }, m.requestId);
    },
    async updateSociety(req: Request, res: Response) {
      const m = getMeta(req);
      const society = await svc.updateSociety((req.params as { id: string }).id, req.body as UpdateSocietyBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${society.version}"`);
      sendSuccess(res, 200, { society }, m.requestId);
    },
    async updateSocietyStatus(req: Request, res: Response) {
      const m = getMeta(req);
      const society = await svc.updateSocietyStatus((req.params as { id: string }).id, req.body as UpdateMasterStatusBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${society.version}"`);
      sendSuccess(res, 200, { society }, m.requestId);
    },

    // PACS
    async listPacs(req: Request, res: Response) {
      const m = getMeta(req);
      const q = (req.validatedQuery ?? req.query ?? {}) as ListMastersQuery;
      const result = await svc.listPacs(q, m.scope);
      sendSuccess(res, 200, { pacs: result.pacs }, m.requestId, result.meta);
    },
    async getPacs(req: Request, res: Response) {
      const m = getMeta(req);
      const pacs = await svc.getPacsById((req.params as { id: string }).id);
      res.setHeader('ETag', `"v${pacs.version}"`);
      sendSuccess(res, 200, { pacs }, m.requestId);
    },
    async createPacs(req: Request, res: Response) {
      const m = getMeta(req);
      const pacs = await svc.createPacs(req.body as CreatePacsBody, m);
      res.setHeader('ETag', `"v${pacs.version}"`);
      sendSuccess(res, 201, { pacs }, m.requestId);
    },
    async updatePacsProfile(req: Request, res: Response) {
      const m = getMeta(req);
      const pacs = await svc.updatePacsProfile((req.params as { id: string }).id, req.body as UpdatePacsProfileBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${pacs.version}"`);
      sendSuccess(res, 200, { pacs }, m.requestId);
    },
    async updatePacsStatus(req: Request, res: Response) {
      const m = getMeta(req);
      const pacs = await svc.updatePacsStatus((req.params as { id: string }).id, req.body as UpdateMasterStatusBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${pacs.version}"`);
      sendSuccess(res, 200, { pacs }, m.requestId);
    },

    // Departments
    async listDepartments(req: Request, res: Response) {
      const m = getMeta(req);
      const q = (req.validatedQuery ?? req.query ?? {}) as ListMastersQuery;
      const result = await svc.listDepartments(q, m.scope);
      sendSuccess(res, 200, { departments: result.departments }, m.requestId, result.meta);
    },
    async getDepartment(req: Request, res: Response) {
      const m = getMeta(req);
      const department = await svc.getDepartmentById((req.params as { id: string }).id);
      res.setHeader('ETag', `"v${department.version}"`);
      sendSuccess(res, 200, { department }, m.requestId);
    },
    async createDepartment(req: Request, res: Response) {
      const m = getMeta(req);
      const department = await svc.createDepartment(req.body as CreateDepartmentBody, m);
      res.setHeader('ETag', `"v${department.version}"`);
      sendSuccess(res, 201, { department }, m.requestId);
    },
    async updateDepartment(req: Request, res: Response) {
      const m = getMeta(req);
      const department = await svc.updateDepartment((req.params as { id: string }).id, req.body as UpdateDepartmentBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${department.version}"`);
      sendSuccess(res, 200, { department }, m.requestId);
    },
    async updateDepartmentStatus(req: Request, res: Response) {
      const m = getMeta(req);
      const department = await svc.updateDepartmentStatus((req.params as { id: string }).id, req.body as UpdateMasterStatusBody, req.headers['if-match'], m);
      res.setHeader('ETag', `"v${department.version}"`);
      sendSuccess(res, 200, { department }, m.requestId);
    },
  };
}

export type MastersController = ReturnType<typeof createMastersController>;
