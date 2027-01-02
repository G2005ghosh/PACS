import { z } from 'zod';

const optionalDateParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'Invalid ISO date or timestamp',
  })
  .optional();

export const analyticsOverviewQuerySchema = z
  .object({
    dateFrom: optionalDateParamSchema,
    dateTo: optionalDateParamSchema,
    days: z.coerce.number().int().min(1).max(90).optional().default(14),
  })
  .strict();

export type AnalyticsOverviewQueryInput = z.infer<typeof analyticsOverviewQuerySchema>;
