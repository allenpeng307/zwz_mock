import { Injectable } from '@nestjs/common';
import type {
  BankExamDetail,
  BankExamSummary,
  BankListResponse,
  BankModuleDetail,
  BankModuleRefStats,
  BankModuleSummary,
  BankQuery,
  BankQuestion,
  BankQuestionRefStats,
  BankStats,
  ChoiceKey,
  SkillDomain,
  SourceBankListResponse,
  SourceBankQuery,
  SourceExamDetail,
  SourceModuleDetail,
  SourceModuleSummary,
} from '@satmock/contracts';
import type { Prisma } from '@satmock/db';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import {
  loadSubmittedAttemptTimings,
  median,
  questionStatAccuracy,
  round,
  toQuestionStatChoiceStats,
  type AttemptTiming,
  type QuestionStatCounts,
} from '../attempt/attempt-aggregate';

// 两个题库视图共用同一份题目字段，真题题目额外带原始题号与外部统计
const QUESTION_BANK_SELECT = {
  id: true,
  questionNo: true,
  status: true,
  passageHtml: true,
  passagePlain: true,
  stemHtml: true,
  stemPlain: true,
  choices: true,
  answerKey: true,
  skillDomain: true,
  questionType: true,
  knowledgePoint: true,
  sourceNote: true,
  sourceOrder: true,
  refCorrectRate: true,
  refSampleSize: true,
} satisfies Prisma.QuestionSelect;

const EXAM_BANK_INCLUDE = {
  sections: {
    include: {
      modules: {
        include: {
          questions: {
            include: {
              question: { select: QUESTION_BANK_SELECT },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.ExamInclude;

const SOURCE_BANK_INCLUDE = {
  modules: {
    orderBy: { orderIndex: 'asc' },
    include: {
      questions: {
        orderBy: [{ sourceOrder: 'asc' }, { id: 'asc' }],
        select: QUESTION_BANK_SELECT,
      },
    },
  },
} satisfies Prisma.SourceExamInclude;

type ExamWithTree = Prisma.ExamGetPayload<{ include: typeof EXAM_BANK_INCLUDE }>;
type SectionEntry = ExamWithTree['sections'][number];
type ModuleEntry = SectionEntry['modules'][number];
type QuestionEntry = ModuleEntry['questions'][number];
type QuestionBankRow = QuestionEntry['question'];

type SourceExamWithModules = Prisma.SourceExamGetPayload<{ include: typeof SOURCE_BANK_INCLUDE }>;
type SourceModuleEntry = SourceExamWithModules['modules'][number];

function sortedSections(exam: ExamWithTree): SectionEntry[] {
  return [...exam.sections].sort((left, right) => left.orderIndex - right.orderIndex);
}

function sortedModules(section: SectionEntry): ModuleEntry[] {
  return [...section.modules].sort((left, right) => left.orderIndex - right.orderIndex);
}

function sortedQuestions(module: ModuleEntry): QuestionEntry[] {
  return [...module.questions].sort((left, right) => left.orderIndex - right.orderIndex);
}

function examQuestionIds(exam: ExamWithTree): string[] {
  return sortedSections(exam)
    .flatMap(sortedModules)
    .flatMap((module) => sortedQuestions(module).map((entry) => entry.question.id));
}

function scoreVarianceOf(scorePercents: number[]): number | null {
  if (scorePercents.length < 2) return null;
  const mean = scorePercents.reduce((total, value) => total + value, 0) / scorePercents.length;
  return round(
    scorePercents.reduce((total, value) => total + (value - mean) ** 2, 0) / scorePercents.length
  );
}

// module / 试卷正确率：题目正确率百分比等权平均，不按题目作答次数加权
function averageQuestionAccuracy(questionNodes: BankQuestion[]): number | null {
  const values = questionNodes
    .map((node) => node.stats.accuracy)
    .filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  return round(values.reduce((total, value) => total + value, 0) / values.length, 4);
}

function questionRefStats(question: QuestionBankRow): BankQuestionRefStats | null {
  if (question.refCorrectRate === null && question.refSampleSize === null) {
    return null;
  }
  return {
    correctRate: question.refCorrectRate,
    sampleSize: question.refSampleSize,
  };
}

function moduleRefStats(module: SourceModuleEntry): BankModuleRefStats | null {
  if (module.refCorrectRate === null && module.refMedianScore === null) {
    return null;
  }
  return {
    correctRate: module.refCorrectRate,
    medianScore: module.refMedianScore,
  };
}

@Injectable()
export class ExamBankService {
  constructor(private readonly prisma: PrismaService) {}

  /** 题库「按试卷」视图：来源树 + 试卷/模块统计。 */
  async list(query: BankQuery): Promise<BankListResponse> {
    const exams = await this.prisma.client.exam.findMany({
      where: { archivedAt: null },
      include: EXAM_BANK_INCLUDE,
      orderBy: { updatedAt: 'desc' },
    });
    const sources = [...new Set(exams.map((exam) => exam.sourceLabel))].sort((left, right) =>
      left.localeCompare(right, 'zh-CN')
    );

    const requestedSources = query.sources
      ? query.sources.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
      : [];
    const keyword = query.keyword?.trim().toLowerCase();

    const matched = exams.filter((exam) => {
      if (requestedSources.length > 0 && !requestedSources.includes(exam.sourceLabel)) {
        return false;
      }
      const modules = sortedSections(exam).flatMap(sortedModules);
      const entries = modules.flatMap((module) => sortedQuestions(module));
      if (
        query.skillDomain &&
        !entries.some((entry) => entry.question.skillDomain === query.skillDomain)
      ) {
        return false;
      }
      if (
        query.questionType &&
        !entries.some((entry) => entry.question.questionType === query.questionType)
      ) {
        return false;
      }
      if (
        query.knowledgePoint &&
        !entries.some((entry) => entry.question.knowledgePoint === query.knowledgePoint)
      ) {
        return false;
      }
      if (query.status && exam.status !== query.status) {
        return false;
      }
      if (keyword) {
        const titleMatch = exam.title.toLowerCase().includes(keyword);
        const stemMatch = entries.some(
          (entry) =>
            entry.question.questionNo.toLowerCase().includes(keyword) ||
            entry.question.stemPlain.toLowerCase().includes(keyword) ||
            (entry.question.passagePlain ?? '').toLowerCase().includes(keyword) ||
            (entry.question.questionType ?? '').toLowerCase().includes(keyword) ||
            (entry.question.knowledgePoint ?? '').toLowerCase().includes(keyword)
        );
        if (!titleMatch && !stemMatch) return false;
      }
      return true;
    });

    const [attemptsByExam, statsByQuestion] = await Promise.all([
      loadSubmittedAttemptTimings(
        this.prisma,
        matched.map((exam) => exam.id)
      ),
      this.loadQuestionStats(matched.flatMap(examQuestionIds)),
    ]);
    const items = matched
      .map((exam) =>
        this.toExamSummary(exam, attemptsByExam.get(exam.id) ?? [], statsByQuestion)
      )
      .sort((left, right) => this.compareNodes(left, right, query));

    return { sources, items };
  }

  /** 单套试卷的完整题库视图：模块 + 题目内容 + 逐题统计。 */
  async detail(examId: string): Promise<BankExamDetail> {
    const exam = await this.prisma.client.exam.findUnique({
      where: { id: examId },
      include: EXAM_BANK_INCLUDE,
    });
    if (!exam) {
      throw new ApiException('NOT_FOUND', '套题不存在', 404);
    }
    const [attemptsByExam, statsByQuestion] = await Promise.all([
      loadSubmittedAttemptTimings(this.prisma, [exam.id]),
      this.loadQuestionStats(examQuestionIds(exam)),
    ]);
    return this.toExamDetail(exam, attemptsByExam.get(exam.id) ?? [], statsByQuestion);
  }

  /** 真题卷列表：来源系列树 + 每卷的真题 module 与外部统计。 */
  async sourceList(query: SourceBankQuery = {}): Promise<SourceBankListResponse> {
    const keyword = query.keyword?.trim() ?? '';
    const [seriesRows, exams] = await Promise.all([
      this.prisma.client.sourceExam.findMany({
        select: { series: true },
        distinct: ['series'],
      }),
      this.prisma.client.sourceExam.findMany({
        where:
          keyword === ''
            ? {}
            : {
                OR: [
                  { title: { contains: keyword, mode: 'insensitive' } },
                  { externalId: { contains: keyword, mode: 'insensitive' } },
                  { series: { contains: keyword, mode: 'insensitive' } },
                  {
                    modules: {
                      some: {
                        questions: {
                          some: {
                            OR: [
                              { questionNo: { contains: keyword, mode: 'insensitive' } },
                              { passagePlain: { contains: keyword, mode: 'insensitive' } },
                            ],
                          },
                        },
                      },
                    },
                  },
                ],
              },
        include: SOURCE_BANK_INCLUDE,
        orderBy: [{ series: 'asc' }, { title: 'asc' }],
      }),
    ]);
    const series = [
      ...new Set(
        seriesRows.map((exam) => exam.series).filter((value): value is string => value !== null)
      ),
    ].sort((left, right) => left.localeCompare(right, 'zh-CN'));

    return {
      series,
      items: exams.map((exam) => ({
        sourceExamId: exam.id,
        externalId: exam.externalId,
        title: exam.title,
        series: exam.series,
        category: exam.category,
        questionCount: exam.modules.reduce((total, module) => total + module.questions.length, 0),
        modules: exam.modules.map((module) => this.toSourceModuleSummary(module)),
      })),
    };
  }

  /** 单份真题卷的完整视图：真题 module + 题目内容 + 外部统计 + 我们的作答统计。 */
  async sourceDetail(sourceExamId: string): Promise<SourceExamDetail> {
    const exam = await this.prisma.client.sourceExam.findUnique({
      where: { id: sourceExamId },
      include: SOURCE_BANK_INCLUDE,
    });
    if (!exam) {
      throw new ApiException('NOT_FOUND', '真题卷不存在', 404);
    }

    const questionIds = exam.modules.flatMap((module) => module.questions.map((row) => row.id));
    const statsByQuestion = await this.loadQuestionStats(questionIds);

    return {
      sourceExamId: exam.id,
      externalId: exam.externalId,
      title: exam.title,
      series: exam.series,
      category: exam.category,
      questionCount: questionIds.length,
      modules: exam.modules.map((module) => this.toSourceModuleDetail(module, statsByQuestion)),
    };
  }

  private async loadQuestionStats(
    questionIds: string[]
  ): Promise<Map<string, QuestionStatCounts>> {
    const uniqueIds = [...new Set(questionIds)];
    if (uniqueIds.length === 0) return new Map();
    const rows = await this.prisma.client.questionStat.findMany({
      where: { questionId: { in: uniqueIds } },
    });
    return new Map(rows.map((row) => [row.questionId, row]));
  }

  private toSourceModuleSummary(module: SourceModuleEntry): SourceModuleSummary {
    return {
      sourceModuleId: module.id,
      externalKey: module.externalKey,
      subject: module.subject,
      title: module.title,
      orderIndex: module.orderIndex,
      questionCount: module.questions.length,
      refStats: moduleRefStats(module),
    };
  }

  private toSourceModuleDetail(
    module: SourceModuleEntry,
    statsByQuestion: Map<string, QuestionStatCounts>
  ): SourceModuleDetail {
    const questionNodes = module.questions.map((row, index) =>
      this.toQuestionNode(row, row.sourceOrder ?? index + 1, statsByQuestion.get(row.id))
    );

    return {
      ...this.toSourceModuleSummary(module),
      localStats: this.aggregateQuestionStats(questionNodes),
      questions: questionNodes,
    };
  }

  // 真题 module 没有自己的答卷记录，指标由它包含的题目汇总
  private aggregateQuestionStats(questionNodes: BankQuestion[]): BankStats {
    const participants = questionNodes.reduce(
      (total, node) => Math.max(total, node.stats.participants),
      0
    );

    return {
      participants,
      questionCount: questionNodes.length,
      accuracy: averageQuestionAccuracy(questionNodes),
      medianScorePercent: null,
      scoreVariance: null,
      medianTimeMs: null,
    };
  }

  private toQuestionNode(
    question: QuestionBankRow,
    orderIndex: number,
    stat: QuestionStatCounts | undefined
  ): BankQuestion {
    const choices = question.choices as { key: string; html: string }[];
    const answerKey = question.answerKey as { correct?: string };
    const correctKey = (answerKey.correct as ChoiceKey) ?? null;

    const stats: BankStats = {
      participants: stat?.exposureCount ?? 0,
      questionCount: 1,
      accuracy: questionStatAccuracy(stat),
      medianScorePercent: null,
      scoreVariance: null,
      medianTimeMs: stat?.medianTimeMs ?? null,
    };

    return {
      questionId: question.id,
      questionNo: question.questionNo,
      orderIndex,
      sourceOrder: question.sourceOrder,
      status: question.status,
      passageHtml: question.passageHtml,
      stemHtml: question.stemHtml,
      choices: choices.map((choice) => ({ key: choice.key as ChoiceKey, html: choice.html })),
      correctKey,
      skillDomain: question.skillDomain as SkillDomain,
      questionType: question.questionType,
      knowledgePoint: question.knowledgePoint,
      sourceNote: question.sourceNote,
      stats,
      refStats: questionRefStats(question),
      choiceStats: toQuestionStatChoiceStats(
        choices.map((choice) => choice.key as ChoiceKey),
        stat,
        correctKey
      ),
    };
  }

  private toQuestionNodes(
    module: ModuleEntry,
    statsByQuestion: Map<string, QuestionStatCounts>
  ): BankQuestion[] {
    return sortedQuestions(module).map((entry) =>
      this.toQuestionNode(entry.question, entry.orderIndex, statsByQuestion.get(entry.question.id))
    );
  }

  private groupStats(
    attempts: AttemptTiming[],
    questionNodes: BankQuestion[],
    moduleTimeSums: number[] | null
  ): BankStats {
    const hasTiming = (moduleTimeSums ?? []).some((value) => value > 0);
    const scorePercents = attempts
      .map((attempt) => attempt.scorePercent)
      .filter((value): value is number => value !== null);

    return {
      participants: attempts.length,
      questionCount: questionNodes.length,
      accuracy: averageQuestionAccuracy(questionNodes),
      medianScorePercent:
        scorePercents.length > 0 ? round(median(scorePercents) as number, 2) : null,
      scoreVariance: scoreVarianceOf(scorePercents),
      medianTimeMs:
        moduleTimeSums !== null && hasTiming && moduleTimeSums.length > 0
          ? Math.round(median(moduleTimeSums) as number)
          : null,
    };
  }

  private toModuleSummary(
    module: ModuleEntry,
    sectionTitle: string,
    attempts: AttemptTiming[],
    statsByQuestion: Map<string, QuestionStatCounts>
  ): BankModuleSummary {
    const questionNodes = this.toQuestionNodes(module, statsByQuestion);
    const moduleTimeSums = attempts.map((attempt) => {
      let total = 0;
      for (const entry of sortedQuestions(module)) {
        total += attempt.times.get(entry.question.id) ?? 0;
      }
      return total;
    });
    return {
      moduleId: module.id,
      title: module.title,
      sectionTitle,
      durationSec: module.durationSec,
      allowReview: module.allowReview,
      timed: module.timed,
      stats: this.groupStats(attempts, questionNodes, moduleTimeSums),
    };
  }

  private toExamSummary(
    exam: ExamWithTree,
    attempts: AttemptTiming[],
    statsByQuestion: Map<string, QuestionStatCounts>
  ): BankExamSummary {
    const modules = sortedSections(exam).flatMap(sortedModules);
    const moduleSummaries = sortedSections(exam).flatMap((section) =>
      sortedModules(section).map((module) =>
        this.toModuleSummary(module, section.title, attempts, statsByQuestion)
      )
    );

    const allQuestionNodes = modules.flatMap((module) =>
      this.toQuestionNodes(module, statsByQuestion)
    );
    const examTimeSums = attempts.map((attempt) => {
      let total = 0;
      for (const module of modules) {
        for (const entry of sortedQuestions(module)) {
          total += attempt.times.get(entry.question.id) ?? 0;
        }
      }
      return total;
    });

    return {
      examId: exam.id,
      title: exam.title,
      sourceLabel: exam.sourceLabel,
      status: exam.status,
      updatedAt: exam.updatedAt.toISOString(),
      stats: this.groupStats(attempts, allQuestionNodes, examTimeSums),
      modules: moduleSummaries,
    };
  }

  private toExamDetail(
    exam: ExamWithTree,
    attempts: AttemptTiming[],
    statsByQuestion: Map<string, QuestionStatCounts>
  ): BankExamDetail {
    const summary = this.toExamSummary(exam, attempts, statsByQuestion);
    const modules = sortedSections(exam).flatMap(sortedModules);
    const withQuestions: BankModuleDetail[] = modules.map((module, index) => ({
      ...summary.modules[index],
      questions: this.toQuestionNodes(module, statsByQuestion),
    }));
    return { ...summary, modules: withQuestions };
  }

  private compareNodes(left: BankExamSummary, right: BankExamSummary, query: BankQuery): number {
    if (!query.sortBy) {
      return right.updatedAt.localeCompare(left.updatedAt);
    }
    const direction = query.sortOrder === 'asc' ? 1 : -1;
    const valueOf = (node: BankExamSummary): number | null => {
      switch (query.sortBy) {
        case 'accuracy':
          return node.stats.accuracy;
        case 'medianScore':
          return node.stats.medianScorePercent;
        case 'medianTime':
          return node.stats.medianTimeMs;
        case 'updatedAt':
          return new Date(node.updatedAt).getTime();
        default:
          return null;
      }
    };
    const leftValue = valueOf(left);
    const rightValue = valueOf(right);
    // 没有数据的试卷固定排在有数据的后面
    if (leftValue === null && rightValue === null) return 0;
    if (leftValue === null) return 1;
    if (rightValue === null) return -1;
    return direction * (leftValue - rightValue);
  }
}
