import { AttemptSnapshotSchema, CHOICE_KEYS, type ChoiceKey } from '@satmock/contracts';
import { prisma } from '@satmock/db';
import { computeQuestionTimes, flattenSnapshotQuestions } from '../apps/api/src/modules/attempt/attempt-report';
import {
  medianFromBucketCounts,
  toTimeBucketMs,
  toTimingEvent,
} from '../apps/api/src/modules/attempt/attempt-aggregate';

type Accumulator = {
  exposureCount: number;
  correctCount: number;
  choiceCounts: Record<ChoiceKey, number>;
  buckets: Map<number, number>;
};

function toChoiceKey(value: string | null): ChoiceKey | null {
  return value !== null && (CHOICE_KEYS as readonly string[]).includes(value)
    ? (value as ChoiceKey)
    : null;
}

async function main(): Promise<void> {
  const attempts = await prisma.attempt.findMany({
    where: { status: 'SUBMITTED' },
    orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
    include: {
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
    },
  });

  const accumulators = new Map<string, Accumulator>();
  for (const attempt of attempts) {
    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const flat = flattenSnapshotQuestions(snapshot);
    const times = computeQuestionTimes(flat, attempt.events.map(toTimingEvent));
    const answers = new Map(attempt.answers.map((answer) => [answer.questionId, answer.choiceKey]));
    const questionIds = [...new Set(flat.map((item) => item.questionId))];

    for (const questionId of questionIds) {
      let accumulator = accumulators.get(questionId);
      if (!accumulator) {
        accumulator = {
          exposureCount: 0,
          correctCount: 0,
          choiceCounts: { A: 0, B: 0, C: 0, D: 0 },
          buckets: new Map(),
        };
        accumulators.set(questionId, accumulator);
      }
      accumulator.exposureCount += 1;
      const choiceKey = toChoiceKey(answers.get(questionId) ?? null);
      if (choiceKey === snapshot.questions[questionId]?.correct) accumulator.correctCount += 1;
      if (choiceKey !== null) accumulator.choiceCounts[choiceKey] += 1;
      const timeMs = times.get(questionId);
      if (timeMs !== undefined) {
        const bucketMs = toTimeBucketMs(timeMs);
        accumulator.buckets.set(bucketMs, (accumulator.buckets.get(bucketMs) ?? 0) + 1);
      }
    }
  }

  const computedAt = new Date();
  const statRows = [];
  const bucketRows = [];
  for (const [questionId, accumulator] of accumulators) {
    let timeSampleCount = 0;
    for (const count of accumulator.buckets.values()) timeSampleCount += count;
    statRows.push({
      questionId,
      exposureCount: accumulator.exposureCount,
      correctCount: accumulator.correctCount,
      choiceACount: accumulator.choiceCounts.A,
      choiceBCount: accumulator.choiceCounts.B,
      choiceCCount: accumulator.choiceCounts.C,
      choiceDCount: accumulator.choiceCounts.D,
      timeSampleCount,
      medianTimeMs: medianFromBucketCounts(accumulator.buckets),
      computedAt,
    });
    for (const [bucketMs, count] of accumulator.buckets) {
      bucketRows.push({ questionId, bucketMs, count });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.questionTimeBucket.deleteMany();
    await tx.questionStat.deleteMany();
    for (let index = 0; index < statRows.length; index += 2000) {
      await tx.questionStat.createMany({ data: statRows.slice(index, index + 2000) });
    }
    for (let index = 0; index < bucketRows.length; index += 5000) {
      await tx.questionTimeBucket.createMany({ data: bucketRows.slice(index, index + 5000) });
    }
  });

  console.log(
    `已按 ${attempts.length} 份已交卷答卷重建 ${statRows.length} 道题目的统计，共 ${bucketRows.length} 个用时桶`
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    await prisma.$disconnect();
    throw error;
  });
