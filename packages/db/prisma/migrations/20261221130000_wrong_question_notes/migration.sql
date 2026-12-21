-- 学生错题分析：按答卷与题目唯一，保存净化后的分析 HTML
CREATE TABLE "WrongQuestionNote" (
  "id" TEXT NOT NULL,
  "attemptId" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "contentHtml" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "WrongQuestionNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WrongQuestionNote_attemptId_questionId_key"
ON "WrongQuestionNote"("attemptId", "questionId");

CREATE INDEX "WrongQuestionNote_questionId_idx"
ON "WrongQuestionNote"("questionId");

ALTER TABLE "WrongQuestionNote"
ADD CONSTRAINT "WrongQuestionNote_attemptId_fkey"
FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WrongQuestionNote"
ADD CONSTRAINT "WrongQuestionNote_questionId_fkey"
FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
