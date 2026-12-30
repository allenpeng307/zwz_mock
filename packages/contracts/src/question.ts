import { z } from 'zod';
import { CHOICE_KEYS, QUESTION_STATUSES, QUESTION_TYPES, SKILL_DOMAINS } from './enums';

const HtmlSchema = z.string().min(1).max(20000);

export const ChoiceKeySchema = z.enum(CHOICE_KEYS);

export const ChoiceSchema = z.strictObject({
  key: ChoiceKeySchema,
  html: z.string().min(1).max(4000),
});

export const AnswerKeySchema = z.strictObject({
  type: z.literal('single_choice'),
  correct: ChoiceKeySchema,
});

const QuestionFields = z.strictObject({
  externalId: z.string().min(1).max(120).nullish(),
  type: z.enum(QUESTION_TYPES).default('SINGLE_CHOICE'),
  status: z.enum(QUESTION_STATUSES).default('DRAFT'),
  passageHtml: HtmlSchema.nullish(),
  stemHtml: HtmlSchema,
  choices: z.array(ChoiceSchema).length(4),
  answerKey: AnswerKeySchema,
  explanationHtml: HtmlSchema.nullish(),
  skillDomain: z.enum(SKILL_DOMAINS),
  // 题型，对应原题库 qtype 的 B 部分
  questionType: z.string().trim().min(1).max(120).nullish(),
  // 知识点，对应原题库 knowledge 的 C 部分
  knowledgePoint: z.string().trim().min(1).max(160).nullish(),
  difficulty: z.number().int().min(1).max(5).nullish(),
  sourceNote: z.string().max(500).nullish(),
});

function checkChoices(
  value: { choices: { key: string }[]; answerKey: { correct: string } },
  ctx: z.RefinementCtx
) {
  const keys = value.choices.map((c) => c.key);
  if (new Set(keys).size !== keys.length) {
    ctx.addIssue({ code: 'custom', message: '选项 key 重复', path: ['choices'] });
  }
  if (!keys.includes(value.answerKey.correct)) {
    ctx.addIssue({ code: 'custom', message: '正确答案不在选项内', path: ['answerKey', 'correct'] });
  }
  if (value.choices.length !== 4) {
    ctx.addIssue({ code: 'custom', message: '一期的选择题必须恰好 4 个选项', path: ['choices'] });
  }
}

export const QuestionInputSchema = QuestionFields.superRefine(checkChoices);
export type QuestionInput = z.infer<typeof QuestionInputSchema>;

export const QuestionSchema = QuestionFields.extend({
  id: z.string(),
  questionNo: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type QuestionRecord = z.infer<typeof QuestionSchema>;

export const QuestionStatSchema = z.strictObject({
  questionId: z.string(),
  exposureCount: z.number().int(),
  correctCount: z.number().int(),
  accuracy: z.number().nullable(),
  medianTimeMs: z.number().int().nullable(),
  computedAt: z.string(),
});
export type QuestionStat = z.infer<typeof QuestionStatSchema>;

export const QuestionListItemSchema = z.strictObject({
  id: z.string(),
  questionNo: z.string(),
  externalId: z.string().nullable(),
  status: z.enum(QUESTION_STATUSES),
  skillDomain: z.enum(SKILL_DOMAINS),
  questionType: z.string().nullable(),
  knowledgePoint: z.string().nullable(),
  difficulty: z.number().int().min(1).max(5).nullable(),
  sourceNote: z.string().nullable(),
  passagePreview: z.string(),
  stemPreview: z.string(),
  hasPassage: z.boolean(),
  // 题池展示的正确率与中位用时，从未被作答的题目没有该记录
  stat: QuestionStatSchema.nullable(),
  createdAt: z.string(),
});
export type QuestionListItem = z.infer<typeof QuestionListItemSchema>;

// 题库里实际出现过的题型与知识点取值，供筛选下拉框使用
export const QuestionTaxonomyResponseSchema = z.strictObject({
  questionTypes: z.array(z.string()),
  knowledgePoints: z.array(z.string()),
});
export type QuestionTaxonomyResponse = z.infer<typeof QuestionTaxonomyResponseSchema>;
