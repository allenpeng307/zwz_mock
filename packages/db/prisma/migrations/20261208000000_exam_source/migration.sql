-- 题库页「来源」树：Exam 增加来源标签
ALTER TABLE "Exam" ADD COLUMN "sourceLabel" TEXT NOT NULL DEFAULT '未分类';

-- CreateIndex
CREATE INDEX "Exam_sourceLabel_idx" ON "Exam"("sourceLabel");
