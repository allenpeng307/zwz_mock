import { z } from 'zod';
import { ATTEMPT_STATUSES, CHOICE_KEYS, MODULE_STATES, QUESTION_TYPES, RESPONSE_EVENT_TYPES, SKILL_DOMAINS } from './enums';
import { ChoiceSchema } from './question';

const ChoiceKeySchema = z.enum(CHOICE_KEYS);

// 服务端保存的答卷快照：含正确答案与解析，只在服务端流转
export const SnapshotQuestionSchema = z.strictObject({
  id: z.string(),
  type: z.enum(QUESTION_TYPES),
  passageHtml: z.string().nullable(),
  stemHtml: z.string(),
  choices: z.array(ChoiceSchema).length(4),
  correct: ChoiceKeySchema,
  explanationHtml: z.string().nullable(),
  skillDomain: z.enum(SKILL_DOMAINS),
  // 旧答卷只有 skillSub（B-C 或单独的 B），新答卷写入 questionType 与 knowledgePoint
  skillSub: z.string().nullable().optional(),
  questionType: z.string().nullable().optional(),
  knowledgePoint: z.string().nullable().optional(),
});
export type SnapshotQuestion = z.infer<typeof SnapshotQuestionSchema>;

export const SnapshotModuleSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  orderIndex: z.number().int(),
  durationSec: z.number().int(),
  allowReview: z.boolean(),
  // 旧答卷没有该字段，按计时模块处理
  timed: z.boolean().default(true),
  questionIds: z.array(z.string()),
});
export type SnapshotModule = z.infer<typeof SnapshotModuleSchema>;

export const SnapshotSectionSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  orderIndex: z.number().int(),
  modules: z.array(SnapshotModuleSchema),
});
export type SnapshotSection = z.infer<typeof SnapshotSectionSchema>;

export const AttemptSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  // 旧答卷没有该字段，按暂停计时处理
  pauseOnExit: z.boolean().default(true),
  sections: z.array(SnapshotSectionSchema),
  questions: z.record(z.string(), SnapshotQuestionSchema),
});
export type AttemptSnapshot = z.infer<typeof AttemptSnapshotSchema>;

// 下发给学生的题目：不得包含 correct 与解析，额外字段会被 strictObject 拒绝
export const QuestionForStudentSchema = z.strictObject({
  id: z.string(),
  type: z.enum(QUESTION_TYPES),
  passageHtml: z.string().nullable(),
  stemHtml: z.string(),
  choices: z.array(ChoiceSchema).length(4),
});
export type QuestionForStudent = z.infer<typeof QuestionForStudentSchema>;

export const ModuleStateForStudentSchema = z.strictObject({
  moduleId: z.string(),
  status: z.enum(MODULE_STATES),
  startedAtMs: z.number().int().nullable(),
  deadlineEpochMs: z.number().int().nullable(),
  submittedAtMs: z.number().int().nullable(),
});
export type ModuleStateForStudent = z.infer<typeof ModuleStateForStudentSchema>;

export const SubmittedAnswerSchema = z.strictObject({
  questionId: z.string(),
  choiceKey: ChoiceKeySchema.nullable(),
  flagged: z.boolean(),
  changeCount: z.number().int().min(0).max(999),
});
export type SubmittedAnswer = z.infer<typeof SubmittedAnswerSchema>;

export const AttemptQuestionsResponseSchema = z.strictObject({
  attemptId: z.string(),
  examTitle: z.string(),
  examCode: z.string().nullable(),
  status: z.enum(ATTEMPT_STATUSES),
  serverNowMs: z.number().int(),
  startedAtMs: z.number().int(),
  // 离线客户端要自己决定何时累计暂停时长，必须知道套题的暂停策略
  pauseOnExit: z.boolean(),
  sections: z.array(SnapshotSectionSchema),
  questions: z.record(z.string(), QuestionForStudentSchema),
  moduleStates: z.array(ModuleStateForStudentSchema),
  answers: z.array(SubmittedAnswerSchema),
});
export type AttemptQuestionsResponse = z.infer<typeof AttemptQuestionsResponseSchema>;

export const SubmittedModuleStateSchema = z.strictObject({
  moduleId: z.string(),
  status: z.enum(MODULE_STATES),
  startedAtMs: z.number().int().nullable(),
  submittedAtMs: z.number().int().nullable(),
});
export type SubmittedModuleState = z.infer<typeof SubmittedModuleStateSchema>;

export const SubmitPayloadSchema = z.strictObject({
  attemptId: z.string(),
  answers: z.array(SubmittedAnswerSchema).max(200),
  moduleStates: z.array(SubmittedModuleStateSchema).max(20),
  clientSubmittedAtMs: z.number().int(),
});
export type SubmitPayload = z.infer<typeof SubmitPayloadSchema>;

export const ResponseEventInputSchema = z.strictObject({
  seq: z.number().int().min(1),
  type: z.enum(RESPONSE_EVENT_TYPES),
  moduleId: z.string().nullish(),
  questionId: z.string().nullish(),
  payload: z.record(z.string(), z.unknown()).nullish(),
  clientElapsedMs: z.number().int().min(0).nullish(),
});
export type ResponseEventInput = z.infer<typeof ResponseEventInputSchema>;

export const ResponseEventBatchSchema = z.strictObject({
  events: z.array(ResponseEventInputSchema).min(1).max(200),
});
export type ResponseEventBatch = z.infer<typeof ResponseEventBatchSchema>;

export const ProgressPayloadSchema = z.strictObject({
  moduleId: z.string(),
  answers: z.array(SubmittedAnswerSchema).max(200),
  // 离线期间客户端是计时真源，服务器按上报的剩余时间对齐截止时间
  remainingMs: z.number().int().min(0).nullish(),
  // 该模块累计暂停时长，服务器取较大值，离线期间的暂停也要被承认
  pausedMs: z.number().int().min(0).nullish(),
  // 离线期间开始的模块由客户端上报，服务器据此激活
  moduleStates: z.array(SubmittedModuleStateSchema).max(20).optional(),
});
export type ProgressPayload = z.infer<typeof ProgressPayloadSchema>;

export const ProgressAckSchema = z.strictObject({
  serverNowMs: z.number().int(),
  moduleStates: z.array(ModuleStateForStudentSchema),
});
export type ProgressAck = z.infer<typeof ProgressAckSchema>;

export const AttemptPauseAckSchema = z.strictObject({
  paused: z.boolean(),
});
export type AttemptPauseAck = z.infer<typeof AttemptPauseAckSchema>;

export const EventsAckSchema = z.strictObject({
  accepted: z.number().int(),
});
export type EventsAck = z.infer<typeof EventsAckSchema>;

export const SubmitResultSchema = z.strictObject({
  attemptId: z.string(),
  status: z.enum(ATTEMPT_STATUSES),
  rawScore: z.number().int(),
  maxScore: z.number().int(),
  submittedAt: z.string().nullable(),
});
export type SubmitResult = z.infer<typeof SubmitResultSchema>;
