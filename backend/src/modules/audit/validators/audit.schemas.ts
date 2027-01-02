import { z } from 'zod';
import { AUDIT_OUTCOMES } from '../../auth/constants.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../../rbac/constants.js';

export const MAX_AUDIT_EXPORT_ROWS = 5000;

const optionalDateParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'Invalid ISO date or timestamp',
  })
  .optional();

export const listAuditLogsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    dateFrom: optionalDateParamSchema,
    dateTo: optionalDateParamSchema,
    eventType: z.string().trim().min(1).max(80).optional(),
    action: z.string().trim().min(1).max(100).optional(),
    module: z.string().trim().min(1).max(60).optional(),
    actorRole: z.string().trim().min(1).max(60).optional(),
    actorLoginId: z.string().trim().min(1).max(64).optional(),
    outcome: z.enum(AUDIT_OUTCOMES).optional(),
    recordRef: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const auditSummaryQuerySchema = z
  .object({
    dateFrom: optionalDateParamSchema,
    dateTo: optionalDateParamSchema,
  })
  .strict();

export const auditAnalyticsQuerySchema = z
  .object({
    dateFrom: optionalDateParamSchema,
    dateTo: optionalDateParamSchema,
    days: z.coerce.number().int().min(1).max(90).optional().default(14),
    module: z.string().trim().min(1).max(60).optional(),
    actorRole: z.string().trim().min(1).max(60).optional(),
    outcome: z.enum(AUDIT_OUTCOMES).optional(),
  })
  .strict();

export const exportAuditLogsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(MAX_AUDIT_EXPORT_ROWS).default(1000),
    dateFrom: optionalDateParamSchema,
    dateTo: optionalDateParamSchema,
    eventType: z.string().trim().min(1).max(80).optional(),
    action: z.string().trim().min(1).max(100).optional(),
    module: z.string().trim().min(1).max(60).optional(),
    actorRole: z.string().trim().min(1).max(60).optional(),
    actorLoginId: z.string().trim().min(1).max(64).optional(),
    outcome: z.enum(AUDIT_OUTCOMES).optional(),
    recordRef: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export type ListAuditLogsQueryInput = z.infer<typeof listAuditLogsQuerySchema>;
export type AuditSummaryQueryInput = z.infer<typeof auditSummaryQuerySchema>;
export type AuditAnalyticsQueryInput = z.infer<typeof auditAnalyticsQuerySchema>;
export type ExportAuditLogsQueryInput = z.infer<typeof exportAuditLogsQuerySchema>;
