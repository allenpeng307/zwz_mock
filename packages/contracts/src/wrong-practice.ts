import { z } from 'zod';
import { QuestionForStudentSchema, SnapshotSectionSchema } from './attempt';
import { CHOICE_KEYS, WRONG_PRACTICE_STATUSES } from './enums';
import { ChoiceSchema } from './question';

const ChoiceKeySchema = z.enum(CHOICE_KEYS);
const IsoTimeSchema = z.string();

export const WrongPracticeAnswerSchema = z.strictObject({
  questionId: z.string().min(1).max(64),
  choiceKey: ChoiceKeySchema.nullable(),
});
export type WrongPracticeAnswer = z.infer<typeof WrongPracticeAnswerSchema>;

export const WrongPracticeSummarySchema = z.strictObject({
  practiceId: z.string(),
  status: z.enum(WRONG_PRACTICE_STATUSES),
  questionCount: z.number().int(),
  correctCount: z.number().int().nullable(),
  startedAt: IsoTimeSchema,
  submittedAt: IsoTimeSchema.nullable(),
});
export type WrongPracticeSummary = z.infer<typeof WrongPracticeSummarySchema>;

export const StartWrongPracticeRequestSchema = z.strictObject({
  sourceAttemptId: z.string().trim().min(1).max(64),
});
export type StartWrongPracticeRequest = z.infer<typeof StartWrongPracticeRequestSchema>;

export const WrongPracticeSessionSchema = z.strictObject({
  id: z.string(),
  sourceAttemptId: z.string(),
  examTitle: z.string(),
  examCode: z.string().nullable(),
  status: z.enum(WRONG_PRACTICE_STATUSES),
  startedAt: IsoTimeSchema,
  submittedAt: IsoTimeSchema.nullable(),
  questionCount: z.number().int(),
  sections: z.array(SnapshotSectionSchema),
  questions: z.record(z.string(), QuestionForStudentSchema),
  answers: z.array(WrongPracticeAnswerSchema),
});
export type WrongPracticeSession = z.infer<typeof WrongPracticeSessionSchema>;

export const SaveWrongPracticeProgressRequestSchema = z.strictObject({
  answers: z.array(WrongPracticeAnswerSchema).max(500),
});
export type SaveWrongPracticeProgressRequest = z.infer<
  typeof SaveWrongPracticeProgressRequestSchema
>;

export const SaveWrongPracticeProgressResponseSchema = z.strictObject({
  saved: z.boolean(),
  updatedAt: IsoTimeSchema,
});
export type SaveWrongPracticeProgressResponse = z.infer<
  typeof SaveWrongPracticeProgressResponseSchema
>;

export const SubmitWrongPracticeRequestSchema = z.strictObject({
  answers: z.array(WrongPracticeAnswerSchema).max(500),
});
export type SubmitWrongPracticeRequest = z.infer<typeof SubmitWrongPracticeRequestSchema>;

export const WrongPracticeResultQuestionSchema = z.strictObject({
  questionId: z.string(),
  questionNo: z.string(),
  orderIndex: z.number().int(),
  passageHtml: z.string().nullable(),
  stemHtml: z.string(),
  choices: z.array(ChoiceSchema).length(4),
  correctChoiceKey: ChoiceKeySchema,
  myChoiceKey: ChoiceKeySchema.nullable(),
  explanationHtml: z.string().nullable(),
  isCorrect: z.boolean(),
});
export type WrongPracticeResultQuestion = z.infer<typeof WrongPracticeResultQuestionSchema>;

export const WrongPracticeResultSchema = z.strictObject({
  practiceId: z.string(),
  sourceAttemptId: z.string(),
  examTitle: z.string(),
  examCode: z.string().nullable(),
  startedAt: IsoTimeSchema,
  submittedAt: IsoTimeSchema,
  questionCount: z.number().int(),
  correctCount: z.number().int(),
  wrongCount: z.number().int(),
  questions: z.array(WrongPracticeResultQuestionSchema),
});
export type WrongPracticeResult = z.infer<typeof WrongPracticeResultSchema>;
