import { Response } from 'express';
import { z } from 'zod';

export const uuidSchema = z.string().uuid();

export const userRoleSchema = z.enum(['admin', 'requester', 'designer', 'design_leader']);

export const optionalUuidSchema = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  uuidSchema.optional()
);

export const optionalTextSchema = (max = 5000) =>
  z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.string().trim().max(max).optional()
  );

export const tagsInputSchema = z.union([z.string(), z.array(z.string())]).optional();

export function formatValidationIssues(error: z.ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

export function validateInput<T>(result: z.SafeParseReturnType<unknown, T>, res: Response): T | null {
  if (result.success) return result.data;

  res.status(400).json({
    success: false,
    error: 'Invalid request parameters',
    details: formatValidationIssues(result.error),
  });
  return null;
}
