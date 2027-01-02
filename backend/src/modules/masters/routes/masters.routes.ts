import { Router, type RequestHandler } from 'express';
import {
  checkSessionActive,
  checkTokenVersion,
  type RequirePermissionMiddleware,
} from '../../../middleware/requirePermission.js';
import { validateRequest } from '../../../middleware/validate.js';
import { asyncHandler } from '../../../shared/asyncHandler.js';
import type { ApplyDataScopeOptions } from '../../../types/rbac.js';
import type { MastersController } from '../controllers/masters.controller.js';
import {
  createDepartmentBodySchema,
  createDistrictBodySchema,
  createPacsBodySchema,
  createSocietyBodySchema,
  listMastersQuerySchema,
  masterIdParamsSchema,
  updateDepartmentBodySchema,
  updateDistrictBodySchema,
  updateMasterStatusBodySchema,
  updatePacsProfileBodySchema,
  updateSocietyBodySchema,
} from '../validators/masters.schemas.js';

export interface CreateMastersRouterDeps {
  controller: MastersController;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export function createMastersRouter(deps: CreateMastersRouterDeps): Router {
  const { controller, authenticate, requirePermission, applyDataScope } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  const guard = (perm: Parameters<typeof requirePermission>[0], resource: ApplyDataScopeOptions['resource']) => [
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission(perm),
    applyDataScope({ resource }),
  ];

  // Districts
  router.get('/districts', ...guard('masters:view', 'districts'), validateRequest({ query: listMastersQuerySchema }), asyncHandler((req, res) => controller.listDistricts(req, res)));
  router.get('/districts/:id', ...guard('masters:view', 'districts'), validateRequest({ params: masterIdParamsSchema }), asyncHandler((req, res) => controller.getDistrict(req, res)));
  router.post('/districts', ...guard('masters:create', 'districts'), validateRequest({ body: createDistrictBodySchema }), asyncHandler((req, res) => controller.createDistrict(req, res)));
  router.patch('/districts/:id', ...guard('masters:update', 'districts'), validateRequest({ params: masterIdParamsSchema, body: updateDistrictBodySchema }), asyncHandler((req, res) => controller.updateDistrict(req, res)));
  router.patch('/districts/:id/status', ...guard('masters:update', 'districts'), validateRequest({ params: masterIdParamsSchema, body: updateMasterStatusBodySchema }), asyncHandler((req, res) => controller.updateDistrictStatus(req, res)));

  // Societies
  router.get('/societies', ...guard('masters:view', 'societies'), validateRequest({ query: listMastersQuerySchema }), asyncHandler((req, res) => controller.listSocieties(req, res)));
  router.get('/societies/:id', ...guard('masters:view', 'societies'), validateRequest({ params: masterIdParamsSchema }), asyncHandler((req, res) => controller.getSociety(req, res)));
  router.post('/societies', ...guard('masters:create', 'societies'), validateRequest({ body: createSocietyBodySchema }), asyncHandler((req, res) => controller.createSociety(req, res)));
  router.patch('/societies/:id', ...guard('masters:update', 'societies'), validateRequest({ params: masterIdParamsSchema, body: updateSocietyBodySchema }), asyncHandler((req, res) => controller.updateSociety(req, res)));
  router.patch('/societies/:id/status', ...guard('masters:update', 'societies'), validateRequest({ params: masterIdParamsSchema, body: updateMasterStatusBodySchema }), asyncHandler((req, res) => controller.updateSocietyStatus(req, res)));

  // PACS (profile update separated from privileged status change)
  router.get('/pacs', ...guard('masters:view', 'pacs'), validateRequest({ query: listMastersQuerySchema }), asyncHandler((req, res) => controller.listPacs(req, res)));
  router.get('/pacs/:id', ...guard('masters:view', 'pacs'), validateRequest({ params: masterIdParamsSchema }), asyncHandler((req, res) => controller.getPacs(req, res)));
  router.post('/pacs', ...guard('masters:create', 'pacs'), validateRequest({ body: createPacsBodySchema }), asyncHandler((req, res) => controller.createPacs(req, res)));
  router.patch('/pacs/:id', ...guard('pacs:update_profile', 'pacs'), validateRequest({ params: masterIdParamsSchema, body: updatePacsProfileBodySchema }), asyncHandler((req, res) => controller.updatePacsProfile(req, res)));
  router.patch('/pacs/:id/status', ...guard('pacs:change_status', 'pacs'), validateRequest({ params: masterIdParamsSchema, body: updateMasterStatusBodySchema }), asyncHandler((req, res) => controller.updatePacsStatus(req, res)));

  // Departments
  router.get('/departments', ...guard('masters:view', 'departments'), validateRequest({ query: listMastersQuerySchema }), asyncHandler((req, res) => controller.listDepartments(req, res)));
  router.get('/departments/:id', ...guard('masters:view', 'departments'), validateRequest({ params: masterIdParamsSchema }), asyncHandler((req, res) => controller.getDepartment(req, res)));
  router.post('/departments', ...guard('masters:create', 'departments'), validateRequest({ body: createDepartmentBodySchema }), asyncHandler((req, res) => controller.createDepartment(req, res)));
  router.patch('/departments/:id', ...guard('masters:update', 'departments'), validateRequest({ params: masterIdParamsSchema, body: updateDepartmentBodySchema }), asyncHandler((req, res) => controller.updateDepartment(req, res)));
  router.patch('/departments/:id/status', ...guard('masters:update', 'departments'), validateRequest({ params: masterIdParamsSchema, body: updateMasterStatusBodySchema }), asyncHandler((req, res) => controller.updateDepartmentStatus(req, res)));

  return router;
}
