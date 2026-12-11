-- 模块增加不计时练习模式
ALTER TABLE "ExamModule" ADD COLUMN "timed" BOOLEAN NOT NULL DEFAULT true;
