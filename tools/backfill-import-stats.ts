import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AttemptSnapshotSchema, CHOICE_KEYS, type ChoiceKey } from '@satmock/contracts';
import { prisma } from '@satmock/db';
import { computeQuestionTimes, flattenSnapshotQuestions } from '../apps/api/src/modules/attempt/attempt-report';
import {
  medianFromBucketCounts,
  toTimeBucketMs,
  toTimingEvent,
} from '../apps/api/src/modules/attempt/attempt-aggregate';

const DEFAULT_ROOT = 'C:/extract_sat';

type RawStatRecord = {
  externalId: string;
  exposureCount: number;
  correctCount: number;
  choiceCounts: Record<ChoiceKey, number>;
};

type LocalAccumulator = {
  exposureCount: number;
  correctCount: number;
  choiceCounts: Record<ChoiceKey, number>;
  buckets: Map<number, number>;
};

type StatRow = {
  questionId: string;
  exposureCount: number;
  correctCount: number;
  choiceACount: number;
  choiceBCount: number;
  choiceCCount: number;
  choiceDCount: number;
  timeSampleCount: number;
  medianTimeMs: number | null;
  computedAt: Date;
};

type BucketRow = {
  questionId: string;
  bucketMs: number;
  count: number;
};

type RawQuestion = Record<string, any>;

function listReadingWritingModules(root: string): string[] {
  if (!existsSync(root)) {
    throw new Error(`来源目录不存在：${root}`);
  }
  const files: string[] = [];
  for (const folder of readdirSync(root)) {
    if (folder.toLowerCase().includes('essay')) continue;
    const folderPath = join(root, folder);
    if (!statSync(folderPath).isDirectory()) continue;
    const rwPath = join(folderPath, '读写');
    if (!existsSync(rwPath)) continue;
    for (const moduleDir of readdirSync(rwPath)) {
      const modulePath = join(rwPath, moduleDir);
      if (!statSync(modulePath).isDirectory()) continue;
      const questionsPath = join(modulePath, 'questions.jsonl');
      if (existsSync(questionsPath)) files.push(questionsPath);
    }
  }
  return files.sort();
}

function requirePositiveInt(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${label} 缺失或不是正整数：${String(value)}`);
  }
  return parsed;
}

function allocateChoiceCounts(
  externalId: string,
  cpcByKey: Record<ChoiceKey, number>,
  total: number
): Record<ChoiceKey, number> {
  const weights = CHOICE_KEYS.map((key) => {
    const value = cpcByKey[key];
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`${externalId} 的选项 ${key} 被选率无效：${String(value)}`);
    }
    return value;
  });
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  if (weightSum <= 0) {
    throw new Error(`${externalId} 的作答次数为 ${total}，但四个选项被选率之和为 0`);
  }
  const exact = weights.map((weight) => (weight / weightSum) * total);
  const counts = exact.map((value) => Math.floor(value));
  const remaining = total - counts.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (let offset = 0; offset < remaining; offset += 1) {
    counts[order[offset].index] += 1;
  }
  return {
    A: counts[0],
    B: counts[1],
    C: counts[2],
    D: counts[3],
  };
}

function loadRawStats(root: string): {
  files: string[];
  totalRows: number;
  skippedInvalidOptions: number;
  skippedZeroExposure: number;
  records: Map<string, RawStatRecord>;
} {
  const files = listReadingWritingModules(root);
  if (files.length === 0) {
    throw new Error(`${root} 下没有找到读写 module 的 questions.jsonl`);
  }

  const records = new Map<string, RawStatRecord>();
  let totalRows = 0;
  let skippedInvalidOptions = 0;
  let skippedZeroExposure = 0;

  for (const file of files) {
    const entries = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '')
      .map((line, index) => ({ lineNumber: index + 1, raw: JSON.parse(line) as RawQuestion }));
    const metaEntry = entries.find((entry) => entry.raw.__meta__);
    if (!metaEntry) {
      throw new Error(`${file} 缺少 __meta__ 行`);
    }
    const meta = metaEntry.raw.__meta__;
    const examExternalId = requirePositiveInt(meta.zhentiId, `${file} 的 __meta__.zhentiId`);
    const moduleExternalKey = requirePositiveInt(meta.inclz2, `${file} 的 __meta__.inclz2`);

    for (const entry of entries) {
      if (entry.raw.__meta__) continue;
      const raw = entry.raw;
      totalRows += 1;
      const options = Array.isArray(raw.options) ? raw.options : [];
      const sortedOptions = options
        .slice()
        .sort((left: RawQuestion, right: RawQuestion) => Number(left.order) - Number(right.order));
      const answerCount = sortedOptions.filter((option: RawQuestion) => Number(option.isAnswer) === 1)
        .length;
      if (sortedOptions.length !== 4 || answerCount !== 1) {
        skippedInvalidOptions += 1;
        continue;
      }

      const sourceId = String(raw.id ?? '');
      if (sourceId === '') {
        throw new Error(`${file} 第 ${entry.lineNumber} 行缺少 id`);
      }
      const externalId = `${examExternalId}:${moduleExternalKey}:${sourceId}`;

      const exposureCount = Number(raw.cotdone);
      const correctCount = Number(raw.cotyes);
      if (!Number.isInteger(exposureCount) || exposureCount < 0) {
        throw new Error(`${externalId} 的 cotdone 不是非负整数：${String(raw.cotdone)}`);
      }
      if (!Number.isInteger(correctCount) || correctCount < 0 || correctCount > exposureCount) {
        throw new Error(
          `${externalId} 的 cotyes=${String(raw.cotyes)} 与 cotdone=${String(raw.cotdone)} 不一致`
        );
      }
      if (exposureCount === 0) {
        skippedZeroExposure += 1;
        continue;
      }

      const cpcByKey = {} as Record<ChoiceKey, number>;
      sortedOptions.forEach((option: RawQuestion, index: number) => {
        cpcByKey[CHOICE_KEYS[index]] = Number(option.cpc);
      });
      const choiceCounts = allocateChoiceCounts(externalId, cpcByKey, exposureCount);
      if (records.has(externalId)) {
        throw new Error(`原始数据中 externalId 重复：${externalId}（${file}）`);
      }
      records.set(externalId, { externalId, exposureCount, correctCount, choiceCounts });
    }
  }

  return { files, totalRows, skippedInvalidOptions, skippedZeroExposure, records };
}

function toChoiceKey(value: string | null): ChoiceKey | null {
  return value !== null && (CHOICE_KEYS as readonly string[]).includes(value)
    ? (value as ChoiceKey)
    : null;
}

async function loadLocalAttemptStats(): Promise<{
  attemptCount: number;
  accumulators: Map<string, LocalAccumulator>;
}> {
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

  const accumulators = new Map<string, LocalAccumulator>();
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
  return { attemptCount: attempts.length, accumulators };
}

function parseArgs(argv: string[]): { root: string; commit: boolean } {
  let root = DEFAULT_ROOT;
  let commit = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--commit') {
      commit = true;
    } else if (arg === '--root') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error('--root 缺少目录参数');
      root = value;
      index += 1;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return { root: resolve(root), commit };
}

async function main(): Promise<void> {
  const { root, commit } = parseArgs(process.argv.slice(2));
  const raw = loadRawStats(root);
  const local = await loadLocalAttemptStats();

  const questions = await prisma.question.findMany({
    select: { id: true, externalId: true },
  });
  const idByExternalId = new Map<string, string>();
  for (const question of questions) {
    if (question.externalId !== null) idByExternalId.set(question.externalId, question.id);
  }

  const baselines = new Map<string, RawStatRecord>();
  const unmatched: string[] = [];
  for (const record of raw.records.values()) {
    const questionId = idByExternalId.get(record.externalId);
    if (!questionId) {
      unmatched.push(record.externalId);
      continue;
    }
    baselines.set(questionId, record);
  }
  if (unmatched.length > 0) {
    throw new Error(
      `有 ${unmatched.length} 道原始题在数据库中找不到对应题目：${unmatched.slice(0, 5).join('、')}`
    );
  }

  const questionIds = new Set(questions.map((question) => question.id));
  for (const questionId of local.accumulators.keys()) {
    if (!questionIds.has(questionId)) {
      throw new Error(`已交卷答卷引用了不存在的题目：${questionId}`);
    }
  }

  const computedAt = new Date();
  const statRows: StatRow[] = [];
  const bucketRows: BucketRow[] = [];
  const involvedQuestionIds = new Set([...baselines.keys(), ...local.accumulators.keys()]);

  for (const questionId of involvedQuestionIds) {
    const baseline = baselines.get(questionId);
    const accumulator = local.accumulators.get(questionId);
    const buckets = accumulator?.buckets ?? new Map<number, number>();
    let timeSampleCount = 0;
    for (const count of buckets.values()) timeSampleCount += count;
    const choiceCounts = {
      A: (baseline?.choiceCounts.A ?? 0) + (accumulator?.choiceCounts.A ?? 0),
      B: (baseline?.choiceCounts.B ?? 0) + (accumulator?.choiceCounts.B ?? 0),
      C: (baseline?.choiceCounts.C ?? 0) + (accumulator?.choiceCounts.C ?? 0),
      D: (baseline?.choiceCounts.D ?? 0) + (accumulator?.choiceCounts.D ?? 0),
    };
    statRows.push({
      questionId,
      exposureCount: (baseline?.exposureCount ?? 0) + (accumulator?.exposureCount ?? 0),
      correctCount: (baseline?.correctCount ?? 0) + (accumulator?.correctCount ?? 0),
      choiceACount: choiceCounts.A,
      choiceBCount: choiceCounts.B,
      choiceCCount: choiceCounts.C,
      choiceDCount: choiceCounts.D,
      timeSampleCount,
      medianTimeMs: medianFromBucketCounts(buckets),
      computedAt,
    });
    for (const [bucketMs, count] of buckets) {
      bucketRows.push({ questionId, bucketMs, count });
    }
  }

  const existingStats = await prisma.questionStat.count();
  const existingBuckets = await prisma.questionTimeBucket.count();

  console.log(`来源目录：${root}`);
  console.log(`读写 module 文件：${raw.files.length}`);
  console.log(`原始题目行：${raw.totalRows}`);
  console.log(`跳过无效选项题目：${raw.skippedInvalidOptions}`);
  console.log(`作答次数为 0 跳过：${raw.skippedZeroExposure}`);
  console.log(`匹配已有题目并回填：${baselines.size}`);
  console.log(`已交卷答卷：${local.attemptCount} 份`);
  console.log(
    `将写入统计：${statRows.length} 道题，用时桶 ${bucketRows.length} 个（现有统计 ${existingStats} 条、用时桶 ${existingBuckets} 个）`
  );

  if (!commit) {
    console.log('当前为预览模式，未写入数据库。确认无误后加 --commit 执行回填。');
    return;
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

  console.log(`回填完成：写入 ${statRows.length} 道题目的统计，${bucketRows.length} 个用时桶`);
}

const isEntryPoint =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isEntryPoint) {
  main()
    .then(async () => {
      await prisma.$disconnect();
    })
    .catch(async (error) => {
      await prisma.$disconnect();
      throw error;
    });
}
