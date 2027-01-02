import type { Request, Response } from 'express';
import { ErrorCode, ForbiddenError, UnauthorizedError } from '../../../shared/errors.js';
import { sendSuccess } from '../../../shared/httpResponse.js';
import { extractClientIp } from '../../auth/security/rateLimiter.js';
import type { UploadEntityType } from '../models/upload.models.js';
import type { ImportService } from '../services/import.service.js';
import type { UploadRequestMeta, UploadsService } from '../services/uploads.service.js';
import type {
  CreateUploadBody,
  ImportApprovalBody,
  ImportExecuteBody,
  ListUploadRowsQuery,
  ListUploadsQuery,
  ReuploadBody,
} from '../validators/uploads.schemas.js';

function getMeta(req: Request): UploadRequestMeta {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
  }
  if (!req.scopeContext) {
    throw new ForbiddenError('Authorization scope missing', ErrorCode.FORBIDDEN);
  }
  const requestId = typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';
  const rawUa = req.headers['user-agent'];
  return {
    actor: req.auth,
    scope: req.scopeContext,
    requestId,
    ipAddress: extractClientIp(req),
    userAgent: typeof rawUa === 'string' && rawUa.trim().length > 0 ? rawUa.slice(0, 512) : 'unknown',
  };
}

export interface UploadsController {
  getTemplate(req: Request, res: Response): Promise<void>;
  createUpload(req: Request, res: Response): Promise<void>;
  reupload(req: Request, res: Response): Promise<void>;
  listUploads(req: Request, res: Response): Promise<void>;
  getUpload(req: Request, res: Response): Promise<void>;
  listRows(req: Request, res: Response): Promise<void>;
  exportRejectedRows(req: Request, res: Response): Promise<void>;
  downloadUpload(req: Request, res: Response): Promise<void>;
  deleteUpload(req: Request, res: Response): Promise<void>;
  getImportStatus(req: Request, res: Response): Promise<void>;
  previewImport(req: Request, res: Response): Promise<void>;
  approveOrRejectImport(req: Request, res: Response): Promise<void>;
  executeImport(req: Request, res: Response): Promise<void>;
}

export function createUploadsController(
  service: UploadsService,
  importService?: ImportService,
): UploadsController {
  return {
    async getTemplate(req, res) {
      getMeta(req);
      const { entityType } = req.params as { entityType: UploadEntityType };
      const file = service.getTemplateCsv(entityType);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(file.content);
    },

    async createUpload(req, res) {
      const meta = getMeta(req);
      const upload = await service.createUpload(req.body as CreateUploadBody, meta);
      sendSuccess(res, 201, { upload }, meta.requestId);
    },

    async reupload(req, res) {
      const meta = getMeta(req);
      const upload = await service.reupload(String(req.params['id']), req.body as ReuploadBody, meta);
      sendSuccess(res, 201, { upload }, meta.requestId);
    },

    async listUploads(req, res) {
      const meta = getMeta(req);
      const query = (req.validatedQuery ?? req.query) as unknown as ListUploadsQuery;
      const result = await service.listUploads(query, meta.scope);
      sendSuccess(res, 200, { uploads: result.uploads }, meta.requestId, result.meta);
    },

    async getUpload(req, res) {
      const meta = getMeta(req);
      const upload = await service.getUploadById(String(req.params['id']), meta.scope);
      sendSuccess(res, 200, { upload }, meta.requestId);
    },

    async listRows(req, res) {
      const meta = getMeta(req);
      const query = (req.validatedQuery ?? req.query) as unknown as ListUploadRowsQuery;
      const result = await service.listUploadRows(String(req.params['id']), query, meta.scope);
      sendSuccess(res, 200, { rows: result.rows }, meta.requestId, result.meta);
    },

    async exportRejectedRows(req, res) {
      const meta = getMeta(req);
      const file = await service.exportRejectedRowsCsv(String(req.params['id']), meta);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(file.content);
    },

    async downloadUpload(req, res) {
      const meta = getMeta(req);
      const file = await service.downloadUpload(String(req.params['id']), meta);
      if (file.mode === 'signed_url') {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Pragma', 'no-cache');
        sendSuccess(
          res,
          200,
          {
            fileName: file.fileName,
            downloadUrl: file.downloadUrl,
            expiresInSeconds: file.expiresInSeconds,
          },
          meta.requestId,
        );
        return;
      }
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName.replace(/"/g, '')}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(file.buffer);
    },

    async deleteUpload(req, res) {
      const meta = getMeta(req);
      const rawConfirm = req.headers['x-confirm-upload-ref'];
      const confirmRef =
        typeof rawConfirm === 'string'
          ? rawConfirm
          : typeof (req.body as { confirmUploadRef?: unknown } | undefined)?.confirmUploadRef ===
              'string'
            ? (req.body as { confirmUploadRef: string }).confirmUploadRef
            : undefined;
      const result = await service.deleteUpload(
        String(req.params['id']),
        req.headers['if-match'],
        confirmRef,
        meta,
      );
      sendSuccess(res, 200, result, meta.requestId);
    },

    async getImportStatus(req, res) {
      const meta = getMeta(req);
      if (!importService) throw new ForbiddenError('Import review service unavailable', ErrorCode.FORBIDDEN);
      const status = await importService.getImportStatus(String(req.params['id']), meta.scope);
      sendSuccess(res, 200, { importStatus: status }, meta.requestId);
    },

    async previewImport(req, res) {
      const meta = getMeta(req);
      if (!importService) throw new ForbiddenError('Import review service unavailable', ErrorCode.FORBIDDEN);
      const status = await importService.previewImport(String(req.params['id']), meta);
      sendSuccess(res, 200, { importStatus: status }, meta.requestId);
    },

    async approveOrRejectImport(req, res) {
      const meta = getMeta(req);
      if (!importService) throw new ForbiddenError('Import review service unavailable', ErrorCode.FORBIDDEN);
      const status = await importService.approveOrRejectImport(
        String(req.params['id']),
        req.body as ImportApprovalBody,
        meta,
      );
      sendSuccess(res, 200, { importStatus: status }, meta.requestId);
    },

    async executeImport(req, res) {
      const meta = getMeta(req);
      if (!importService) throw new ForbiddenError('Import review service unavailable', ErrorCode.FORBIDDEN);
      const status = await importService.executeImport(
        String(req.params['id']),
        req.body as ImportExecuteBody,
        meta,
      );
      sendSuccess(res, 200, { importStatus: status }, meta.requestId);
    },
  };
}
