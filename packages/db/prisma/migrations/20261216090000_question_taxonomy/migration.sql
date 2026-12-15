-- 题目分类细化为：A 领域（保留）+ B 题型 + C 知识点
ALTER TABLE "Question" ADD COLUMN "questionType" TEXT;
ALTER TABLE "Question" ADD COLUMN "knowledgePoint" TEXT;

-- 旧数据里 skillSub 存的是 B-C 或只有 B，按第一个连字符拆成两列
UPDATE "Question"
SET "questionType" = CASE
        WHEN position('-' in "skillSub") > 0 THEN substr("skillSub", 1, position('-' in "skillSub") - 1)
        ELSE "skillSub"
    END,
    "knowledgePoint" = CASE
        WHEN position('-' in "skillSub") > 0 THEN substr("skillSub", position('-' in "skillSub") + 1)
        ELSE NULL
    END
WHERE "skillSub" IS NOT NULL AND "skillSub" <> '';

ALTER TABLE "Question" DROP COLUMN "skillSub";

CREATE INDEX "Question_questionType_idx" ON "Question"("questionType");
CREATE INDEX "Question_knowledgePoint_idx" ON "Question"("knowledgePoint");
