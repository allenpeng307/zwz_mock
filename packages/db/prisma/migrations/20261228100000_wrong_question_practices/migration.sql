-- 学生错题重做练习：不生成新的套卷或答卷，单独保存练习快照与结果
CREATE TYPE "WrongPracticeStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED');

CREATE TABLE "WrongQuestionPractice" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "sourceAttemptId" TEXT NOT NULL,
    "status" "WrongPracticeStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "snapshot" JSONB NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '[]',
    "questionCount" INTEGER NOT NULL,
    "correctCount" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WrongQuestionPractice_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WrongQuestionPractice_studentId_sourceAttemptId_status_idx"
ON "WrongQuestionPractice"("studentId", "sourceAttemptId", "status");

CREATE INDEX "WrongQuestionPractice_studentId_startedAt_idx"
ON "WrongQuestionPractice"("studentId", "startedAt");

ALTER TABLE "WrongQuestionPractice"
ADD CONSTRAINT "WrongQuestionPractice_studentId_fkey"
FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WrongQuestionPractice"
ADD CONSTRAINT "WrongQuestionPractice_sourceAttemptId_fkey"
FOREIGN KEY ("sourceAttemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
