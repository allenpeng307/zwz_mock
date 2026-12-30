-- 题号使用独立序列，默认值直接生成 S + 至少 5 位数字
CREATE SEQUENCE "question_question_no_seq" START WITH 1 INCREMENT BY 1;

ALTER TABLE "Question" ADD COLUMN "questionNo" TEXT;

-- 已有题目按创建时间顺序补齐题号，从 S00001 开始
WITH numbered AS (
  SELECT "id", row_number() OVER (ORDER BY "createdAt" ASC, "id" ASC) AS seq
  FROM "Question"
)
UPDATE "Question" AS q
SET "questionNo" = 'S' || lpad(numbered.seq::text, 5, '0')
FROM numbered
WHERE q."id" = numbered."id";

SELECT setval(
  'question_question_no_seq',
  COALESCE((SELECT MAX(substring("questionNo" FROM 2)::bigint) FROM "Question"), 0) + 1,
  false
);

ALTER TABLE "Question"
  ALTER COLUMN "questionNo" SET DEFAULT ('S' || lpad(nextval('question_question_no_seq')::text, 5, '0'));
ALTER TABLE "Question" ALTER COLUMN "questionNo" SET NOT NULL;

CREATE UNIQUE INDEX "Question_questionNo_key" ON "Question"("questionNo");
