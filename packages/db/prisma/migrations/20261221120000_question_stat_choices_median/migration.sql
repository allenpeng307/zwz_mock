-- QuestionStat: 增加选项计数、中位用时与用时样本数，移除平均用时
ALTER TABLE "QuestionStat"
DROP COLUMN "avgTimeMs",
ADD COLUMN "choiceACount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "choiceBCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "choiceCCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "choiceDCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "timeSampleCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "medianTimeMs" INTEGER;

-- 单题用时直方图：按秒分桶，交卷时 O(1) 增量维护，读取中位用时无需排序全部答卷
CREATE TABLE "QuestionTimeBucket" (
  "questionId" TEXT NOT NULL,
  "bucketMs" INTEGER NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,

  CONSTRAINT "QuestionTimeBucket_pkey" PRIMARY KEY ("questionId", "bucketMs")
);

ALTER TABLE "QuestionTimeBucket"
ADD CONSTRAINT "QuestionTimeBucket_questionId_fkey"
FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
