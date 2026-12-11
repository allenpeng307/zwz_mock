-- DropForeignKey
ALTER TABLE "Attempt" DROP CONSTRAINT "Attempt_sessionId_fkey";

-- DropForeignKey
ALTER TABLE "ExamSession" DROP CONSTRAINT "ExamSession_examId_fkey";

-- DropForeignKey
ALTER TABLE "SessionRoster" DROP CONSTRAINT "SessionRoster_sessionId_fkey";

-- DropForeignKey
ALTER TABLE "SessionRoster" DROP CONSTRAINT "SessionRoster_studentId_fkey";

-- DropIndex
DROP INDEX "Attempt_sessionId_status_idx";

-- DropIndex
DROP INDEX "Attempt_sessionId_studentId_key";

-- AlterTable
ALTER TABLE "Attempt" DROP COLUMN "sessionId",
ADD COLUMN     "examId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "code" TEXT,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "showCorrectAnswer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showExplanation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showResult" BOOLEAN NOT NULL DEFAULT false;

-- DropTable
DROP TABLE "ExamSession";

-- DropTable
DROP TABLE "SessionRoster";

-- DropEnum
DROP TYPE "SessionStatus";

-- CreateTable
CREATE TABLE "ExamRoster" (
    "examId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExamRoster_pkey" PRIMARY KEY ("examId","studentId")
);

-- CreateIndex
CREATE INDEX "Attempt_examId_status_idx" ON "Attempt"("examId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Attempt_examId_studentId_key" ON "Attempt"("examId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "Exam_code_key" ON "Exam"("code");

-- AddForeignKey
ALTER TABLE "ExamRoster" ADD CONSTRAINT "ExamRoster_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamRoster" ADD CONSTRAINT "ExamRoster_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
