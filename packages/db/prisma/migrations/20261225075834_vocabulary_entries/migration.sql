-- CreateTable
CREATE TABLE "VocabularyEntry" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "word" TEXT NOT NULL,
    "phonetic" TEXT,
    "prototype" TEXT,
    "definition" TEXT NOT NULL,
    "sentence" TEXT NOT NULL,
    "sourceExamTitle" TEXT,
    "sourceModuleTitle" TEXT,
    "sourceAttemptId" TEXT,
    "sourceQuestionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VocabularyEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VocabularyEntry_studentId_createdAt_idx" ON "VocabularyEntry"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "VocabularyEntry_studentId_word_idx" ON "VocabularyEntry"("studentId", "word");

-- AddForeignKey
ALTER TABLE "VocabularyEntry" ADD CONSTRAINT "VocabularyEntry_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
