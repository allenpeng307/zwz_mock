import { z } from 'zod';

export const VocabularyEntrySchema = z.strictObject({
  id: z.string(),
  word: z.string(),
  phonetic: z.string().nullable(),
  prototype: z.string().nullable(),
  definition: z.string(),
  sentence: z.string(),
  sourceExamTitle: z.string().nullable(),
  sourceModuleTitle: z.string().nullable(),
  sourceAttemptId: z.string().nullable(),
  sourceQuestionId: z.string().nullable(),
  createdAt: z.string(),
});
export type VocabularyEntry = z.infer<typeof VocabularyEntrySchema>;

export const SaveVocabularyEntryRequestSchema = z.strictObject({
  word: z.string().trim().min(1).max(64),
  definition: z.string().trim().min(1).max(200),
  sentence: z.string().trim().min(1).max(2000),
  phonetic: z.string().trim().max(64).nullable().optional(),
  prototype: z.string().trim().max(64).nullable().optional(),
  sourceExamTitle: z.string().trim().max(200).nullable().optional(),
  sourceModuleTitle: z.string().trim().max(200).nullable().optional(),
  sourceAttemptId: z.string().trim().max(64).nullable().optional(),
  sourceQuestionId: z.string().trim().max(64).nullable().optional(),
});
export type SaveVocabularyEntryRequest = z.infer<typeof SaveVocabularyEntryRequestSchema>;

export const SaveRosterVocabularyEntryRequestSchema = z.strictObject({
  ...SaveVocabularyEntryRequestSchema.shape,
  attemptId: z.string().trim().min(1).max(64),
});
export type SaveRosterVocabularyEntryRequest = z.infer<
  typeof SaveRosterVocabularyEntryRequestSchema
>;

export const SaveRosterVocabularyEntryResponseSchema = z.strictObject({
  studentCount: z.number().int(),
  createdCount: z.number().int(),
  alreadyCount: z.number().int(),
});
export type SaveRosterVocabularyEntryResponse = z.infer<
  typeof SaveRosterVocabularyEntryResponseSchema
>;

export const VocabularyEntryListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(12),
});
export type VocabularyEntryListQuery = z.infer<typeof VocabularyEntryListQuerySchema>;

export const VocabularyEntryListResponseSchema = z.strictObject({
  items: z.array(VocabularyEntrySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type VocabularyEntryListResponse = z.infer<typeof VocabularyEntryListResponseSchema>;
