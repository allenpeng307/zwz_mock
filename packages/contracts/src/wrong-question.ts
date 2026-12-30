import { z } from 'zod';
import { CHOICE_KEYS } from './enums';
import { ChoiceSchema } from './question';

const ChoiceKeySchema = z.enum(CHOICE_KEYS);
const IsoTimeSchema = z.string();

export const WrongQuestionListItemSchema = z.strictObject({
  attemptId: z.string(),
  questionId: z.string(),
  questionNo: z.string(),
  examId: z.string(),
  examTitle: z.string(),
  examCode: z.string().nullable(),
  submittedAt: IsoTimeSchema.nullable(),
  moduleTitle: z.string(),
  orderIndex: z.number().int(),
  passageHtml: z.string().nullable(),
  stemHtml: z.string(),
  choices: z.array(ChoiceSchema).length(4),
  myChoiceKey: ChoiceKeySchema.nullable(),
  correctChoiceKey: ChoiceKeySchema.nullable(),
  questionType: z.string().nullable(),
  knowledgePoint: z.string().nullable(),
  sourceNote: z.string().nullable(),
  analysisHtml: z.string().nullable(),
  analyzed: z.boolean(),
  analysisUpdatedAt: IsoTimeSchema.nullable(),
});
export type WrongQuestionListItem = z.infer<typeof WrongQuestionListItemSchema>;

export const WrongQuestionListQuerySchema = z.strictObject({
  keyword: z.string().max(120).optional(),
  status: z.enum(['analyzed', 'unanalyzed']).optional(),
  examId: z.string().max(64).optional(),
  questionType: z.string().max(120).optional(),
  knowledgePoint: z.string().max(160).optional(),
  sortBy: z.enum(['submittedAt', 'examTitle', 'questionOrder', 'analysisStatus']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type WrongQuestionListQuery = z.infer<typeof WrongQuestionListQuerySchema>;

export const WrongQuestionListResponseSchema = z.strictObject({
  items: z.array(WrongQuestionListItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  facets: z.strictObject({
    exams: z.array(z.strictObject({ examId: z.string(), title: z.string() })),
    questionTypes: z.array(z.string()),
    knowledgePoints: z.array(z.string()),
  }),
});
export type WrongQuestionListResponse = z.infer<typeof WrongQuestionListResponseSchema>;

export const WrongQuestionAnalysisSchema = z.strictObject({
  attemptId: z.string(),
  questionId: z.string(),
  contentHtml: z.string(),
  analyzed: z.boolean(),
  updatedAt: IsoTimeSchema.nullable(),
});
export type WrongQuestionAnalysis = z.infer<typeof WrongQuestionAnalysisSchema>;

export const SaveWrongQuestionAnalysisRequestSchema = z.strictObject({
  contentHtml: z.string().max(50000),
});
export type SaveWrongQuestionAnalysisRequest = z.infer<
  typeof SaveWrongQuestionAnalysisRequestSchema
>;
