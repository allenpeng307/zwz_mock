import { z } from 'zod';
import { CHOICE_KEYS, EXAM_STATUSES, SKILL_DOMAINS } from './enums';
import { ChoiceSchema } from './question';

// 题库视图的聚合统计：participants 是已交卷的答卷数，准确率等指标只统计已交卷答卷
export const BankStatsSchema = z.strictObject({
  participants: z.number().int(),
  questionCount: z.number().int(),
  accuracy: z.number().nullable(),
  medianScorePercent: z.number().nullable(),
  scoreVariance: z.number().nullable(),
  medianTimeMs: z.number().int().nullable(),
  discrimination: z.number().nullable(),
});
export type BankStats = z.infer<typeof BankStatsSchema>;

export const BankChoiceStatSchema = z.strictObject({
  key: z.enum(CHOICE_KEYS),
  count: z.number().int(),
  percent: z.number(),
  isCorrect: z.boolean(),
});
export type BankChoiceStat = z.infer<typeof BankChoiceStatSchema>;

// 原题库自带的逐题统计：只在导入时写入，界面原样展示，不参与我们自己学生的统计
export const BankQuestionRefStatsSchema = z.strictObject({
  // 正确率(%)
  correctRate: z.number().int().min(0).max(100).nullable(),
  // 作答样本量
  sampleSize: z.number().int().min(0).nullable(),
  discrimination: z.number().nullable(),
});
export type BankQuestionRefStats = z.infer<typeof BankQuestionRefStatsSchema>;

// 原题库自带的整组统计，module 一级才有中位分与难度等级
export const BankModuleRefStatsSchema = z.strictObject({
  correctRate: z.number().int().min(0).max(100).nullable(),
  medianScore: z.number().nullable(),
  discrimination: z.number().nullable(),
  level: z.number().int().min(1).max(5).nullable(),
});
export type BankModuleRefStats = z.infer<typeof BankModuleRefStatsSchema>;

export const BankQuestionSchema = z.strictObject({
  questionId: z.string(),
  orderIndex: z.number().int(),
  // 题目在真题 module 中的原始题号，人工录入的题目为空
  sourceOrder: z.number().int().nullable(),
  status: z.string(),
  passageHtml: z.string().nullable(),
  stemHtml: z.string(),
  choices: z.array(ChoiceSchema),
  correctKey: z.enum(CHOICE_KEYS).nullable(),
  skillDomain: z.enum(SKILL_DOMAINS),
  questionType: z.string().nullable(),
  knowledgePoint: z.string().nullable(),
  sourceNote: z.string().nullable(),
  difficulty: z.number().int().min(1).max(5).nullable(),
  stats: BankStatsSchema,
  refStats: BankQuestionRefStatsSchema.nullable(),
  choiceStats: z.array(BankChoiceStatSchema),
});
export type BankQuestion = z.infer<typeof BankQuestionSchema>;

// 列表接口只带模块统计，题目内容通过详情接口按需加载
export const BankModuleSummarySchema = z.strictObject({
  moduleId: z.string(),
  title: z.string(),
  sectionTitle: z.string(),
  durationSec: z.number().int(),
  allowReview: z.boolean(),
  timed: z.boolean(),
  difficultyLabel: z.string().nullable(),
  stats: BankStatsSchema,
});
export type BankModuleSummary = z.infer<typeof BankModuleSummarySchema>;

export const BankModuleDetailSchema = BankModuleSummarySchema.extend({
  questions: z.array(BankQuestionSchema),
});
export type BankModuleDetail = z.infer<typeof BankModuleDetailSchema>;

export const BankExamSummarySchema = z.strictObject({
  examId: z.string(),
  title: z.string(),
  sourceLabel: z.string(),
  status: z.enum(EXAM_STATUSES),
  updatedAt: z.string(),
  stats: BankStatsSchema,
  modules: z.array(BankModuleSummarySchema),
});
export type BankExamSummary = z.infer<typeof BankExamSummarySchema>;

export const BankExamDetailSchema = BankExamSummarySchema.extend({
  modules: z.array(BankModuleDetailSchema),
});
export type BankExamDetail = z.infer<typeof BankExamDetailSchema>;

export const BankQuerySchema = z.strictObject({
  // 逗号分隔的来源标签；缺省表示全部来源
  sources: z.string().max(800).optional(),
  skillDomain: z.enum(SKILL_DOMAINS).optional(),
  questionType: z.string().max(120).optional(),
  knowledgePoint: z.string().max(160).optional(),
  // 平均难度归并后的档位 1-5
  difficulty: z.coerce.number().int().min(1).max(5).optional(),
  status: z.enum(EXAM_STATUSES).optional(),
  keyword: z.string().max(120).optional(),
  sortBy: z.enum(['accuracy', 'discrimination', 'medianScore', 'medianTime', 'updatedAt']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});
export type BankQuery = z.infer<typeof BankQuerySchema>;

export const BankListResponseSchema = z.strictObject({
  // 题库内出现过的全部来源标签，用于渲染左侧来源树
  sources: z.array(z.string()),
  items: z.array(BankExamSummarySchema),
});
export type BankListResponse = z.infer<typeof BankListResponseSchema>;

// 真题卷是一个原始考号下的全部真题 module；它与系统组卷的 Exam 是两套并列的套题概念
export const SourceModuleSummarySchema = z.strictObject({
  sourceModuleId: z.string(),
  externalKey: z.string(),
  subject: z.string(),
  title: z.string(),
  orderIndex: z.number().int(),
  questionCount: z.number().int(),
  refStats: BankModuleRefStatsSchema.nullable(),
});
export type SourceModuleSummary = z.infer<typeof SourceModuleSummarySchema>;

export const SourceExamSummarySchema = z.strictObject({
  sourceExamId: z.string(),
  externalId: z.string(),
  title: z.string(),
  series: z.string().nullable(),
  category: z.string().nullable(),
  questionCount: z.number().int(),
  modules: z.array(SourceModuleSummarySchema),
});
export type SourceExamSummary = z.infer<typeof SourceExamSummarySchema>;

export const SourceModuleDetailSchema = SourceModuleSummarySchema.extend({
  // 这些题目在本系统里的作答统计，没有学生做过时各项为空
  localStats: BankStatsSchema,
  questions: z.array(BankQuestionSchema),
});
export type SourceModuleDetail = z.infer<typeof SourceModuleDetailSchema>;

export const SourceExamDetailSchema = SourceExamSummarySchema.extend({
  modules: z.array(SourceModuleDetailSchema),
});
export type SourceExamDetail = z.infer<typeof SourceExamDetailSchema>;

export const SourceBankListResponseSchema = z.strictObject({
  // 真题卷的来源系列，用于渲染左侧来源树
  series: z.array(z.string()),
  items: z.array(SourceExamSummarySchema),
});
export type SourceBankListResponse = z.infer<typeof SourceBankListResponseSchema>;
