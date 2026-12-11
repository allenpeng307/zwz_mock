-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Exam_archivedAt_idx" ON "Exam"("archivedAt");
