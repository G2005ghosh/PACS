import { z } from 'zod';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, OBJECT_ID_HEX_REGEX } from '../../rbac/constants.js';
import {
  ROW_VALIDATION_STATUSES,
  UPLOAD_ENTITY_TYPES,
  UPLOAD_STATUSES,
} from '../models/upload.models.js';

const objectIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_HEX_REGEX, 'Must be a valid 24-character hex ObjectId');

export const uploadIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const templateEntityParamsSchema = z
  .object({
    entityType: z.enum(UPLOAD_ENTITY_TYPES),
  })
  .strict();

export const createUploadBodySchema = z
  .object({
    // Optional: automatically detected from file headers if omitted; required only when disambiguating.
    entityType: z.enum(UPLOAD_ENTITY_TYPES).optional(),
    fileName: z.string().trim().min(1, 'fileName is required').max(255),
    mimeType: z.string().trim().max(120).optional(),
    contentBase64: z.string().min(1, 'File content is required'),
    districtId: objectIdSchema.nullable().optional(),
    societyId: objectIdSchema.nullable().optional(),
    pacsId: objectIdSchema.nullable().optional(),
  })
  .strict();

export const reuploadBodySchema = z
  .object({
    fileName: z.string().trim().min(1, 'fileName is required').max(255),
    mimeType: z.string().trim().max(120).optional(),
    contentBase64: z.string().min(1, 'File content is required'),
  })
  .strict();

export const listUploadsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    entityType: z.enum(UPLOAD_ENTITY_TYPES).optional(),
    status: z.enum(UPLOAD_STATUSES).optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const listUploadRowsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    validationStatus: z.enum(ROW_VALIDATION_STATUSES).optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const importApprovalBodySchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    confirmUploadRef: z.string().trim().min(1, 'confirmUploadRef is required').max(64),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const importExecuteBodySchema = z
  .object({
    confirmUploadRef: z.string().trim().min(1, 'confirmUploadRef is required').max(64),
  })
  .strict();

export type CreateUploadBody = z.infer<typeof createUploadBodySchema>;
export type ReuploadBody = z.infer<typeof reuploadBodySchema>;
export type ListUploadsQuery = z.infer<typeof listUploadsQuerySchema>;
export type ListUploadRowsQuery = z.infer<typeof listUploadRowsQuerySchema>;
export type ImportApprovalBody = z.infer<typeof importApprovalBodySchema>;
export type ImportExecuteBody = z.infer<typeof importExecuteBodySchema>;
