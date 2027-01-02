import express, { Router, type RequestHandler } from 'express';
import {
  checkSessionActive,
  checkTokenVersion,
  type RequirePermissionMiddleware,
} from '../../../middleware/requirePermission.js';
import { validateRequest } from '../../../middleware/validate.js';
import { asyncHandler } from '../../../shared/asyncHandler.js';
import type { ApplyDataScopeOptions } from '../../../types/rbac.js';
import type { UploadsController } from '../controllers/uploads.controller.js';
import {
  createUploadBodySchema,
  importApprovalBodySchema,
  importExecuteBodySchema,
  listUploadRowsQuerySchema,
  listUploadsQuerySchema,
  reuploadBodySchema,
  templateEntityParamsSchema,
  uploadIdParamsSchema,
} from '../validators/uploads.schemas.js';

export interface CreateUploadsRouterDeps {
  controller: UploadsController;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export function createUploadsRouter(deps: CreateUploadsRouterDeps): Router {
  const { controller, authenticate, requirePermission, applyDataScope } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Route-scoped higher body limit for base64 file uploads (5 MB decoded ~= 7 MB base64)
  const uploadJsonParser = express.json({ limit: '8mb', strict: true });

  const guard = (perm: Parameters<typeof requirePermission>[0]) => [
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission(perm),
    applyDataScope({ resource: 'default' }),
  ];

  router.get(
    '/templates/:entityType',
    ...guard('uploads:view'),
    validateRequest({ params: templateEntityParamsSchema }),
    asyncHandler((req, res) => controller.getTemplate(req, res)),
  );

  router.get(
    '/',
    ...guard('uploads:view'),
    validateRequest({ query: listUploadsQuerySchema }),
    asyncHandler((req, res) => controller.listUploads(req, res)),
  );

  router.post(
    '/',
    uploadJsonParser,
    ...guard('uploads:upload'),
    validateRequest({ body: createUploadBodySchema }),
    asyncHandler((req, res) => controller.createUpload(req, res)),
  );

  router.get(
    '/:id',
    ...guard('uploads:view'),
    validateRequest({ params: uploadIdParamsSchema }),
    asyncHandler((req, res) => controller.getUpload(req, res)),
  );

  router.get(
    '/:id/rows',
    ...guard('uploads:view'),
    validateRequest({ params: uploadIdParamsSchema, query: listUploadRowsQuerySchema }),
    asyncHandler((req, res) => controller.listRows(req, res)),
  );

  router.get(
    '/:id/rows/export',
    ...guard('uploads:export'),
    validateRequest({ params: uploadIdParamsSchema }),
    asyncHandler((req, res) => controller.exportRejectedRows(req, res)),
  );

  router.post(
    '/:id/reupload',
    uploadJsonParser,
    ...guard('uploads:reupload'),
    validateRequest({ params: uploadIdParamsSchema, body: reuploadBodySchema }),
    asyncHandler((req, res) => controller.reupload(req, res)),
  );

  router.get(
    '/:id/download',
    ...guard('uploads:view'),
    validateRequest({ params: uploadIdParamsSchema }),
    asyncHandler((req, res) => controller.downloadUpload(req, res)),
  );

  router.delete(
    '/:id',
    ...guard('uploads:delete'),
    validateRequest({ params: uploadIdParamsSchema }),
    asyncHandler((req, res) => controller.deleteUpload(req, res)),
  );

  router.get(
    '/:id/import-status',
    ...guard('uploads:view'),
    validateRequest({ params: uploadIdParamsSchema }),
    asyncHandler((req, res) => controller.getImportStatus(req, res)),
  );

  router.post(
    '/:id/import-preview',
    ...guard('uploads:view'),
    validateRequest({ params: uploadIdParamsSchema }),
    asyncHandler((req, res) => controller.previewImport(req, res)),
  );

  router.post(
    '/:id/import-approval',
    ...guard('uploads:update'),
    validateRequest({ params: uploadIdParamsSchema, body: importApprovalBodySchema }),
    asyncHandler((req, res) => controller.approveOrRejectImport(req, res)),
  );

  router.post(
    '/:id/import-execute',
    ...guard('uploads:update'),
    validateRequest({ params: uploadIdParamsSchema, body: importExecuteBodySchema }),
    asyncHandler((req, res) => controller.executeImport(req, res)),
  );

  return router;
}
