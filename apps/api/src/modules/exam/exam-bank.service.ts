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
  SourceExamDetail,
  SourceModuleDetail,
  SourceModuleSummary,
} from '@satmock/contracts';
import type { Prisma } from '@satmock/db';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import {
  accuracyOf,
  discriminationOf,
  loadSubmittedAttemptTimings,
  loadSubmittedAttemptTimingsForQuestions,
  median,
  medianTimeMsOf,
  questionOutcome,
  round,
  toChoiceStats,
  type AttemptTiming,
} from '../attempt/attempt-aggregate';

// 难度档位与展示文案，对应题目 difficulty 1-5
const DIFFICULTY_LABELS = ['容易', '偏易', '中等', '偏难', '困难'] as const;

// 两个题库视图共用同一份题目字段，真题题目额外带原始题号与外部统计
const QUESTION_BANK_SELECT = {
  id: true,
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
  difficulty: true,
  sourceOrder: true,
  refCorrectRate: true,
  refSampleSize: true,
  refDiscrimination: true,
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

function questionLevel(entries: QuestionEntry[]): number | null {
  const values = entries
    .map((entry) => entry.question.difficulty)
    .filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  return Math.round(values.reduce((total, value) => total + value, 0) / values.length);
}

function difficultyLabel(entries: QuestionEntry[]): string | null {
  const level = questionLevel(entries);
  return level === null ? null : DIFFICULTY_LABELS[level - 1];
}

function scoreVarianceOf(scorePercents: number[]): number | null {
  if (scorePercents.length < 2) return null;
  const mean = scorePercents.reduce((total, value) => total + value, 0) / scorePercents.length;
  return round(
    scorePercents.reduce((total, value) => total + (value - mean) ** 2, 0) / scorePercents.length
  );
}

function questionRefStats(question: QuestionBankRow): BankQuestionRefStats | null {
  if (
    question.refCorrectRate === null &&
    question.refSampleSize === null &&
    question.refDiscrimination === null
  ) {
    return null;
  }
  return {
    correctRate: question.refCorrectRate,
    sampleSize: question.refSampleSize,
    discrimination: question.refDiscrimination,
  };
}

function moduleRefStats(module: SourceModuleEntry): BankModuleRefStats | null {
  if (
    module.refCorrectRate === null &&
    module.refMedianScore === null &&
    module.refDiscrimination === null &&
    module.refLevel === null
  ) {
    return null;
  }
  return {
    correctRate: module.refCorrectRate,
    medianScore: module.refMedianScore,
    discrimination: module.refDiscrimination,
    level: module.refLevel,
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
      if (query.difficulty && questionLevel(entries) !== query.difficulty) {
        return false;
      }
      if (query.status && exam.status !== query.status) {
        return false;
      }
      if (keyword) {
        const titleMatch = exam.title.toLowerCase().includes(keyword);
        const stemMatch = entries.some(
          (entry) =>
            entry.question.stemPlain.toLowerCase().includes(keyword) ||
            (entry.question.questionType ?? '').toLowerCase().includes(keyword) ||
            (entry.question.knowledgePoint ?? '').toLowerCase().includes(keyword)
        );
        if (!titleMatch && !stemMatch) return false;
      }
      return true;
    });

    const attemptsByExam = await loadSubmittedAttemptTimings(
      this.prisma,
      matched.map((exam) => exam.id)
    );
    const items = matched
      .map((exam) => this.toExamSummary(exam, attemptsByExam.get(exam.id) ?? []))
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
    const attempts = await loadSubmittedAttemptTimings(this.prisma, [exam.id]);
    return this.toExamDetail(exam, attempts.get(exam.id) ?? []);
  }

  /** 真题卷列表：来源系列树 + 每卷的真题 module 与外部统计。 */
  async sourceList(): Promise<SourceBankListResponse> {
    const exams = await this.prisma.client.sourceExam.findMany({
      include: SOURCE_BANK_INCLUDE,
      orderBy: [{ series: 'asc' }, { title: 'asc' }],
    });
    const series = [
      ...new Set(
        exams.map((exam) => exam.series).filter((value): value is string => value !== null)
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
    const attemptsByQuestion = await loadSubmittedAttemptTimingsForQuestions(
      this.prisma,
      questionIds
    );

    return {
      sourceExamId: exam.id,
      externalId: exam.externalId,
      title: exam.title,
      series: exam.series,
      category: exam.category,
      questionCount: questionIds.length,
      modules: exam.modules.map((module) => this.toSourceModuleDetail(module, attemptsByQuestion)),
    };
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
    attemptsByQuestion: Map<string, AttemptTiming[]>
  ): SourceModuleDetail {
    const questionNodes = module.questions.map((row, index) =>
      this.toQuestionNode(
        row,
        row.sourceOrder ?? index + 1,
        attemptsByQuestion.get(row.id) ?? []
      )
    );

    const attemptIds = new Set<string>();
    for (const row of module.questions) {
      for (const attempt of attemptsByQuestion.get(row.id) ?? []) {
        attemptIds.add(attempt.attemptId);
      }
    }

    return {
      ...this.toSourceModuleSummary(module),
      localStats: this.aggregateQuestionStats(attemptIds.size, questionNodes),
      questions: questionNodes,
    };
  }

  // 真题 module 没有自己的答卷记录，指标由它包含的题目汇总
  private aggregateQuestionStats(participants: number, questionNodes: BankQuestion[]): BankStats {
    const discriminations = questionNodes
      .map((node) => node.stats.discrimination)
      .filter((value): value is number => value !== null);
    const answeredCount = questionNodes.reduce((total, node) => total + node.stats.participants, 0);
    const correctCount = questionNodes.reduce(
      (total, node) => total + (node.stats.accuracy ?? 0) * node.stats.participants,
      0
    );

    return {
      participants,
      questionCount: questionNodes.length,
      accuracy: answeredCount > 0 ? round(correctCount / answeredCount, 4) : null,
      medianScorePercent: null,
      scoreVariance: null,
      medianTimeMs: null,
      discrimination:
        discriminations.length > 0
          ? round(
              discriminations.reduce((total, value) => total + value, 0) / discriminations.length
            )
          : null,
    };
  }

  private toQuestionNode(
    question: QuestionBankRow,
    orderIndex: number,
    attempts: AttemptTiming[]
  ): BankQuestion {
    const choices = question.choices as { key: string; html: string }[];
    const answerKey = question.answerKey as { correct?: string };
    const correctKey = (answerKey.correct as ChoiceKey) ?? null;
    const outcome = questionOutcome(attempts, question.id, correctKey);

    const stats: BankStats = {
      participants: attempts.length,
      questionCount: 1,
      accuracy: accuracyOf(outcome),
      medianScorePercent: null,
      scoreVariance: null,
      medianTimeMs: medianTimeMsOf(outcome),
      discrimination: discriminationOf(attempts, question.id, correctKey),
    };

    return {
      questionId: question.id,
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
      difficulty: question.difficulty,
      stats,
      refStats: questionRefStats(question),
      choiceStats: toChoiceStats(
        choices.map((choice) => choice.key as ChoiceKey),
        outcome,
        correctKey
      ),
    };
  }

  private toQuestionNodes(module: ModuleEntry, attempts: AttemptTiming[]): BankQuestion[] {
    return sortedQuestions(module).map((entry) =>
      this.toQuestionNode(entry.question, entry.orderIndex, attempts)
    );
  }

  private groupStats(
    attempts: AttemptTiming[],
    questionNodes: BankQuestion[],
    moduleTimeSums: number[] | null
  ): BankStats {
    const hasTiming = (moduleTimeSums ?? []).some((value) => value > 0);
    const discriminations = questionNodes
      .map((node) => node.stats.discrimination)
      .filter((value): value is number => value !== null);
    const scorePercents = attempts
      .map((attempt) => attempt.scorePercent)
      .filter((value): value is number => value !== null);
    const questionCount = questionNodes.length;
    const answeredCount = questionNodes.reduce((total, node) => total + node.stats.participants, 0);
    const correctCount = questionNodes.reduce(
      (total, node) => total + (node.stats.accuracy ?? 0) * node.stats.participants,
      0
    );

    return {
      participants: attempts.length,
      questionCount,
      accuracy: answeredCount > 0 ? round(correctCount / answeredCount, 4) : null,
      medianScorePercent:
        scorePercents.length > 0 ? round(median(scorePercents) as number, 2) : null,
      scoreVariance: scoreVarianceOf(scorePercents),
      medianTimeMs:
        moduleTimeSums !== null && hasTiming && moduleTimeSums.length > 0
          ? Math.round(median(moduleTimeSums) as number)
          : null,
      discrimination:
        discriminations.length > 0
          ? round(
              discriminations.reduce((total, value) => total + value, 0) / discriminations.length
            )
          : null,
    };
  }

  private toModuleSummary(
    module: ModuleEntry,
    sectionTitle: string,
    attempts: AttemptTiming[]
  ): BankModuleSummary {
    const questionNodes = this.toQuestionNodes(module, attempts);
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
      difficultyLabel: difficultyLabel(module.questions),
      stats: this.groupStats(attempts, questionNodes, moduleTimeSums),
    };
  }

  private toExamSummary(exam: ExamWithTree, attempts: AttemptTiming[]): BankExamSummary {
    const modules = sortedSections(exam).flatMap(sortedModules);
    const moduleSummaries = sortedSections(exam).flatMap((section) =>
      sortedModules(section).map((module) =>
        this.toModuleSummary(module, section.title, attempts)
      )
    );

    const allQuestionNodes = modules.flatMap((module) => this.toQuestionNodes(module, attempts));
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

  private toExamDetail(exam: ExamWithTree, attempts: AttemptTiming[]): BankExamDetail {
    const summary = this.toExamSummary(exam, attempts);
    const modules = sortedSections(exam).flatMap(sortedModules);
    const withQuestions: BankModuleDetail[] = modules.map((module, index) => ({
      ...summary.modules[index],
      questions: this.toQuestionNodes(module, attempts),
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
        case 'discrimination':
          return node.stats.discrimination;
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
