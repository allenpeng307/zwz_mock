import { AttemptSnapshotSchema, type BankChoiceStat, type ChoiceKey } from '@satmock/contracts';
import type { Prisma } from '@satmock/db';
import type { PrismaService } from '../../common/prisma.service';
import { computeQuestionTimes, flattenSnapshotQuestions, type TimingEvent } from './attempt-report';

// 统计一份答卷时需要的时序与作答数据
export type AttemptTiming = {
  attemptId: string;
  times: Map<string, number>;
  scorePercent: number | null;
  choiceByQuestion: Map<string, ChoiceKey>;
};

export type QuestionStatCounts = {
  exposureCount: number;
  correctCount: number;
  choiceACount: number;
  choiceBCount: number;
  choiceCCount: number;
  choiceDCount: number;
  medianTimeMs: number | null;
};

export const ATTEMPT_TIMING_INCLUDE = {
  answers: { select: { questionId: true, choiceKey: true } },
  events: {
    select: {
      seq: true,
      type: true,
      questionId: true,
      moduleId: true,
      payload: true,
      clientElapsedMs: true,
    },
    orderBy: { seq: 'asc' },
  },
} satisfies Prisma.AttemptInclude;

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function toTimingEvent(row: {
  seq: number;
  type: string;
  questionId: string | null;
  moduleId: string | null;
  payload: Prisma.JsonValue | null;
  clientElapsedMs: number | null;
}): TimingEvent {
  return {
    seq: row.seq,
    type: row.type,
    questionId: row.questionId,
    moduleId: row.moduleId,
    payload: row.payload ?? undefined,
    clientElapsedMs: row.clientElapsedMs,
  };
}

type AttemptTimingRow = Prisma.AttemptGetPayload<{ include: typeof ATTEMPT_TIMING_INCLUDE }>;

function buildAttemptTiming(row: AttemptTimingRow): AttemptTiming {
  const snapshot = AttemptSnapshotSchema.parse(row.snapshot);
  const flat = flattenSnapshotQuestions(snapshot);
  const events = row.events.map(toTimingEvent);
  const choiceByQuestion = new Map<string, ChoiceKey>();
  for (const answer of row.answers) {
    if (answer.choiceKey !== null) {
      choiceByQuestion.set(answer.questionId, answer.choiceKey as ChoiceKey);
    }
  }
  return {
    attemptId: row.id,
    times: computeQuestionTimes(flat, events),
    scorePercent:
      row.rawScore !== null && row.maxScore !== null && row.maxScore > 0
        ? (row.rawScore / row.maxScore) * 100
        : null,
    choiceByQuestion,
  };
}

// 统计口径只取已交卷答卷
export async function loadSubmittedAttemptTimings(
  prisma: PrismaService,
  examIds: string[]
): Promise<Map<string, AttemptTiming[]>> {
  const result = new Map<string, AttemptTiming[]>();
  if (examIds.length === 0) return result;

  const rows = await prisma.client.attempt.findMany({
    where: { examId: { in: examIds }, status: 'SUBMITTED' },
    include: ATTEMPT_TIMING_INCLUDE,
  });

  for (const row of rows) {
    const timing = buildAttemptTiming(row);
    const list = result.get(row.examId) ?? [];
    list.push(timing);
    result.set(row.examId, list);
  }
  return result;
}

export function questionStatAccuracy(stat: QuestionStatCounts | null | undefined): number | null {
  if (!stat || stat.exposureCount <= 0) return null;
  return round(stat.correctCount / stat.exposureCount, 4);
}

function choiceCountOf(stat: QuestionStatCounts, key: ChoiceKey): number {
  switch (key) {
    case 'A':
      return stat.choiceACount;
    case 'B':
      return stat.choiceBCount;
    case 'C':
      return stat.choiceCCount;
    case 'D':
      return stat.choiceDCount;
  }
}

export function toQuestionStatChoiceStats(
  choiceKeys: readonly ChoiceKey[],
  stat: QuestionStatCounts | null | undefined,
  correctKey: ChoiceKey | null
): BankChoiceStat[] {
  const answered = stat
    ? stat.choiceACount + stat.choiceBCount + stat.choiceCCount + stat.choiceDCount
    : 0;
  return choiceKeys.map((key) => {
    const count = stat ? choiceCountOf(stat, key) : 0;
    return {
      key,
      count,
      percent: answered > 0 ? round((count / answered) * 100, 1) : 0,
      isCorrect: key === correctKey,
    };
  });
}

// 用时按 1 秒四舍五入分桶，直方图键数量有上界，交卷时增量维护
export function toTimeBucketMs(timeMs: number): number {
  return Math.max(0, Math.round(timeMs / 1000) * 1000);
}

export function medianFromBucketCounts(buckets: Map<number, number>): number | null {
  let total = 0;
  for (const count of buckets.values()) total += count;
  if (total === 0) return null;

  const entries = [...buckets.entries()].sort((left, right) => left[0] - right[0]);
  const positions =
    total % 2 === 1 ? [Math.floor(total / 2)] : [total / 2 - 1, total / 2];
  const values: number[] = [];
  let cumulative = 0;
  let cursor = 0;
  for (const target of positions) {
    while (cursor < entries.length && cumulative + entries[cursor][1] <= target) {
      cumulative += entries[cursor][1];
      cursor += 1;
    }
    values.push(entries[cursor][0]);
  }
  return Math.round((values[0] + values[values.length - 1]) / 2);
}
