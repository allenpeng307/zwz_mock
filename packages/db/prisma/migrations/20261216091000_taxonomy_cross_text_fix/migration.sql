-- 旧 skillSub 拆分时，题型名本身带连字符的 Cross-Text Connections 被切成了 Cross + Text Connections-...
UPDATE "Question"
SET "questionType" = 'Cross-Text Connections',
    "knowledgePoint" = substr("knowledgePoint", length('Text Connections-') + 1)
WHERE "questionType" = 'Cross'
  AND "knowledgePoint" LIKE 'Text Connections-%';
