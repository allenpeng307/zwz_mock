import { z } from 'zod';
import { ExamClassRefSchema } from './classes';
import { EXAM_STATUSES } from './enums';

export const ExamModuleDraftSchema = z.strictObject({
  moduleKey: z.string().min(1).max(64),
  title: z.string().min(1).max(60),
  // 0 表示尚未设置时长，草稿允许保存，置 READY 时由校验拦下
  durationSec: z.number().int().min(0).max(10800),
  allowReview: z.boolean(),
  // 不计时练习模式：不设置截止时间，也不要求填写时长
  timed: z.boolean().default(true),
  questionIds: z.array(z.string().min(1)).max(80),
});
export type ExamModuleDraft = z.infer<typeof ExamModuleDraftSchema>;

export const ExamSectionDraftSchema = z.strictObject({
  sectionKey: z.string().min(1).max(64),
  title: z.string().min(1).max(60),
  modules: z.array(ExamModuleDraftSchema).max(6),
});
export type ExamSectionDraft = z.infer<typeof ExamSectionDraftSchema>;

export const ExamDraftSchema = z.strictObject({
  title: z.string().min(1).max(120),
  // 题库页「来源」树的分组标签
  sourceLabel: z.string().min(1).max(80).optional(),
  // 关闭或退出登录时暂停计时；关闭后为严格计时模式
  pauseOnExit: z.boolean().default(true),
  sections: z.array(ExamSectionDraftSchema).min(1).max(4),
});
export type ExamDraft = z.infer<typeof ExamDraftSchema>;

export const ExamIssueSchema = z.strictObject({
  level: z.enum(['error', 'warning']),
  message: z.string(),
  sectionKey: z.string().nullish(),
  moduleKey: z.string().nullish(),
});
export type ExamIssue = z.infer<typeof ExamIssueSchema>;

export const ExamSummarySchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  status: z.enum(EXAM_STATUSES),
  code: z.string().nullable(),
  questionCount: z.number().int(),
  moduleCount: z.number().int(),
  totalSec: z.number().int(),
  rosterCount: z.number().int(),
  submittedCount: z.number().int(),
  // 已存在的答卷数量，决定这套题能否永久删除
  attemptCount: z.number().int(),
  archivedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type ExamSummary = z.infer<typeof ExamSummarySchema>;

// 应考名单里单独加入的学生（不含挂靠班级的成员）
export const ExamRosterStudentSchema = z.strictObject({
  studentId: z.string(),
  username: z.string(),
  displayName: z.string(),
});
export type ExamRosterStudent = z.infer<typeof ExamRosterStudentSchema>;

export const ExamDetailSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  sourceLabel: z.string(),
  status: z.enum(EXAM_STATUSES),
  code: z.string().nullable(),
  showResult: z.boolean(),
  showCorrectAnswer: z.boolean(),
  showExplanation: z.boolean(),
  pauseOnExit: z.boolean(),
  reportPublishedAt: z.string().nullable(),
  rosterCount: z.number().int(),
  submittedCount: z.number().int(),
  attemptCount: z.number().int(),
  archivedAt: z.string().nullable(),
  draft: ExamDraftSchema,
  issues: z.array(ExamIssueSchema),
  rosterStudents: z.array(ExamRosterStudentSchema),
  classes: z.array(ExamClassRefSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ExamDetail = z.infer<typeof ExamDetailSchema>;

export const DeleteExamResponseSchema = z.strictObject({
  id: z.string(),
});
export type DeleteExamResponse = z.infer<typeof DeleteExamResponseSchema>;
