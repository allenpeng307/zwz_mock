-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "refCorrectRate" INTEGER,
ADD COLUMN     "refDiscrimination" DOUBLE PRECISION,
ADD COLUMN     "refSampleSize" INTEGER,
ADD COLUMN     "sourceModuleId" TEXT,
ADD COLUMN     "sourceOrder" INTEGER;

-- CreateTable
CREATE TABLE "SourceExam" (
    "id" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "series" TEXT,
    "category" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceExam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceModule" (
    "id" TEXT NOT NULL,
    "sourceExamId" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "refCorrectRate" INTEGER,
    "refMedianScore" INTEGER,
    "refDiscrimination" DOUBLE PRECISION,
    "refLevel" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceModule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionImage" (
    "questionId" TEXT NOT NULL,
    "file" TEXT NOT NULL,
    "md5" TEXT NOT NULL,
    "ext" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "field" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionImage_pkey" PRIMARY KEY ("questionId","file")
);

-- CreateIndex
CREATE UNIQUE INDEX "SourceExam_externalId_key" ON "SourceExam"("externalId");

-- CreateIndex
CREATE INDEX "SourceExam_series_idx" ON "SourceExam"("series");

-- CreateIndex
CREATE INDEX "SourceModule_sourceExamId_orderIndex_idx" ON "SourceModule"("sourceExamId", "orderIndex");

-- CreateIndex
CREATE UNIQUE INDEX "SourceModule_sourceExamId_externalKey_key" ON "SourceModule"("sourceExamId", "externalKey");

-- CreateIndex
CREATE INDEX "QuestionImage_md5_idx" ON "QuestionImage"("md5");

-- CreateIndex
CREATE INDEX "Question_sourceModuleId_sourceOrder_idx" ON "Question"("sourceModuleId", "sourceOrder");

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_sourceModuleId_fkey" FOREIGN KEY ("sourceModuleId") REFERENCES "SourceModule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceModule" ADD CONSTRAINT "SourceModule_sourceExamId_fkey" FOREIGN KEY ("sourceExamId") REFERENCES "SourceExam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionImage" ADD CONSTRAINT "QuestionImage_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
