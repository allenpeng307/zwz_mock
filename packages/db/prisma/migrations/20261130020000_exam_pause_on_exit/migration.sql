-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "pauseOnExit" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "AttemptModuleState" ADD COLUMN     "pausedAt" TIMESTAMP(3);
