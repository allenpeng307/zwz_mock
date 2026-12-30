import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AllExceptionsFilter } from './common/api-error';
import { JwtAuthGuard } from './common/jwt-auth.guard';
import { PrismaService } from './common/prisma.service';
import { RolesGuard } from './common/roles.guard';
import { AttemptModule } from './modules/attempt/attempt.module';
import { AuthModule } from './modules/auth/auth.module';
import { ClassesModule } from './modules/classes/classes.module';
import { DictionaryModule } from './modules/dictionary/dictionary.module';
import { ExamModule } from './modules/exam/exam.module';
import { QuestionModule } from './modules/question/question.module';
import { StudentModule } from './modules/student/student.module';
import { SystemModule } from './modules/system/system.module';
import { TeacherModule } from './modules/teacher/teacher.module';
import { VocabularyModule } from './modules/vocabulary/vocabulary.module';
import { WrongPracticeModule } from './modules/wrong-practice/wrong-practice.module';
import { WrongQuestionModule } from './modules/wrong-question/wrong-question.module';

@Module({
  imports: [
    AuthModule,
    SystemModule,
    QuestionModule,
    ExamModule,
    AttemptModule,
    StudentModule,
    TeacherModule,
    ClassesModule,
    DictionaryModule,
    WrongQuestionModule,
    WrongPracticeModule,
    VocabularyModule,
  ],
  providers: [
    PrismaService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
