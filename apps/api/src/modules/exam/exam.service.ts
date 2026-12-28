import { Injectable } from '@nestjs/common';
import { AttemptSnapshotSchema, type AttemptListResponse, type AttemptListItem, type ExamDetail, type ExamDraft, type ExamIssue, type ExamListResponse, type ExamSummary, type RosterImportResult, type SetExamClassesRequest, type UpdateExamReportSettingsRequest } from '@satmock/contracts';
import { Prisma } from '@satmock/db';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';
import { toPlainText } from '../../common/rich-text';
import { flattenSnapshotQuestions } from '../attempt/attempt-report';
import { allocateExamCode } from './exam-code';

const EXAM_TREE_INCLUDE = {
  sections: {
    include: {
      modules: {
        include: { questions: true },
      },
    },
  },
  roster: {
    include: { student: { select: { username: true, displayName: true } } },
  },
  classLinks: {
    include: {
      classGroup: {
        select: {
          id: true,
          name: true,
          members: { select: { studentId: true } },
        },
      },
    },
  },
  attempts: { select: { status: true } },
} satisfies Prisma.ExamInclude;

type ExamWithTree = Prisma.ExamGetPayload<{ include: typeof EXAM_TREE_INCLUDE }>;
type SectionWithModules = ExamWithTree['sections'][number];
type ModuleWithQuestions = SectionWithModules['modules'][number];

function sortedSections(exam: ExamWithTree): SectionWithModules[] {
  return [...exam.sections].sort((a, b) => a.orderIndex - b.orderIndex);
}

function sortedModules(section: SectionWithModules): ModuleWithQuestions[] {
  return [...section.modules].sort((a, b) => a.orderIndex - b.orderIndex);
}

function toDraft(exam: ExamWithTree): ExamDraft {
  return {
    title: exam.title,
    pauseOnExit: exam.pauseOnExit,
    sections: sortedSections(exam).map((section) => ({
      sectionKey: section.id,
      title: section.title,
      modules: sortedModules(section).map((module) => ({
        moduleKey: module.id,
        title: module.title,
        durationSec: module.durationSec,
        allowReview: module.allowReview,
        timed: module.timed,
        questionIds: [...module.questions]
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .map((entry) => entry.questionId),
      })),
    })),
  };
}

function submittedCount(exam: ExamWithTree): number {
  return exam.attempts.filter((attempt) => attempt.status === 'SUBMITTED').length;
}

// 应考名单 = 单独加入的学生 + 已挂班级的全部成员，按人去重
function rosterStudentIds(exam: ExamWithTree): Set<string> {
  const ids = new Set(exam.roster.map((entry) => entry.studentId));
  for (const link of exam.classLinks) {
    for (const member of link.classGroup.members) {
      ids.add(member.studentId);
    }
  }
  return ids;
}

function toSummary(exam: ExamWithTree): ExamSummary {
  const modules = sortedSections(exam).flatMap(sortedModules);
  return {
    id: exam.id,
    title: exam.title,
    status: exam.status,
    code: exam.code,
    questionCount: modules.reduce((total, module) => total + module.questions.length, 0),
    moduleCount: modules.length,
    totalSec: modules.reduce((total, module) => total + module.durationSec, 0),
    rosterCount: rosterStudentIds(exam).size,
    submittedCount: submittedCount(exam),
    attemptCount: exam.attempts.length,
    archivedAt: exam.archivedAt?.toISOString() ?? null,
    updatedAt: exam.updatedAt.toISOString(),
  };
}

function toDetail(exam: ExamWithTree, draft: ExamDraft, issues: ExamIssue[]): ExamDetail {
  return {
    id: exam.id,
    title: exam.title,
    sourceLabel: exam.sourceLabel,
    status: exam.status,
    code: exam.code,
    showResult: exam.showResult,
    showCorrectAnswer: exam.showCorrectAnswer,
    showExplanation: exam.showExplanation,
    pauseOnExit: exam.pauseOnExit,
    reportPublishedAt: exam.reportPublishedAt?.toISOString() ?? null,
    rosterCount: rosterStudentIds(exam).size,
    submittedCount: submittedCount(exam),
    attemptCount: exam.attempts.length,
    archivedAt: exam.archivedAt?.toISOString() ?? null,
    draft,
    issues,
    rosterStudents: exam.roster
      .map((entry) => ({
        studentId: entry.studentId,
        username: entry.student.username,
        displayName: entry.student.displayName,
      }))
      .sort((left, right) => left.username.localeCompare(right.username)),
    classes: exam.classLinks
      .map((link) => ({
        id: link.classGroup.id,
        name: link.classGroup.name,
        memberCount: link.classGroup.members.length,
      }))
      .sort((left, right) => left.name.localeCompare(right.name)),
    createdAt: exam.createdAt.toISOString(),
    updatedAt: exam.updatedAt.toISOString(),
  };
}

@Injectable()
export class ExamService {
  constructor(private readonly prisma: PrismaService) {}

  async list(archived: boolean, keyword?: string): Promise<ExamListResponse> {
    const trimmed = keyword?.trim() ?? '';
    const exams = await this.prisma.client.exam.findMany({
      where: {
        ...(archived ? { archivedAt: { not: null } } : { archivedAt: null }),
        ...(trimmed.length === 0
          ? {}
          : {
              OR: [
                { title: { contains: trimmed, mode: 'insensitive' as const } },
                { code: { contains: trimmed, mode: 'insensitive' as const } },
              ],
            }),
      },
      include: EXAM_TREE_INCLUDE,
      orderBy: { updatedAt: 'desc' },
    });
    return { items: exams.map(toSummary) };
  }

  /** 归档：从默认列表隐藏、短码不再接受新的入场，已有答卷与报告保持可读。 */
  async archive(id: string): Promise<ExamDetail> {
    const exam = await this.findTree(id);
    if (exam.archivedAt === null) {
      await this.prisma.client.exam.update({
        where: { id },
        data: { archivedAt: new Date() },
      });
    }
    return this.detail(id);
  }

  async restore(id: string): Promise<ExamDetail> {
    await this.findTree(id);
    await this.prisma.client.exam.update({
      where: { id },
      data: { archivedAt: null },
    });
    return this.detail(id);
  }

  /**
   * 永久删除。答卷通过外键阻止删除；没有答卷时连同分节、Module、选题与名单一起清除，
   * 套题短码随之释放。
   */
  async remove(id: string): Promise<{ id: string }> {
    const exam = await this.prisma.client.exam.findUnique({
      where: { id },
      select: { id: true, _count: { select: { attempts: true } } },
    });
    if (!exam) {
      throw new ApiException('NOT_FOUND', '套题不存在', 404);
    }
    if (exam._count.attempts > 0) {
      throw new ApiException(
        'EXAM_HAS_ATTEMPTS',
        `本套题已有 ${exam._count.attempts} 份答卷，只能归档不能删除`,
        409
      );
    }
    await this.prisma.client.exam.delete({ where: { id } });
    return { id };
  }

  async detail(id: string): Promise<ExamDetail> {
    const exam = await this.findTree(id);
    const draft = toDraft(exam);
    return toDetail(exam, draft, await this.evaluateIssues(draft));
  }

  async create(title: string, createdById: string, sourceLabel?: string): Promise<ExamDetail> {
    const exam = await this.prisma.client.exam.create({
      data: {
        title,
        sourceLabel,
        createdById,
        sections: {
          create: [{ title: 'Reading & Writing', orderIndex: 1 }],
        },
      },
    });
    return this.detail(exam.id);
  }

  async save(id: string, draft: ExamDraft): Promise<ExamDetail> {
    const exam = await this.prisma.client.exam.findUnique({ where: { id } });
    if (!exam) {
      throw new ApiException('NOT_FOUND', '套题不存在', 404);
    }
    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '套题已归档，恢复后才能修改', 409);
    }
    if (exam.status === 'READY') {
      throw new ApiException('VALIDATION_FAILED', '套题已就绪，要修改请新建套题', 409);
    }

    await this.prisma.client.$transaction(async (tx) => {
      await tx.exam.update({
        where: { id },
        data: {
          title: draft.title,
          pauseOnExit: draft.pauseOnExit,
          ...(draft.sourceLabel === undefined ? {} : { sourceLabel: draft.sourceLabel }),
        },
      });
      await tx.examSection.deleteMany({ where: { examId: id } });

      for (const [sectionIndex, section] of draft.sections.entries()) {
        const createdSection = await tx.examSection.create({
          data: { examId: id, title: section.title, orderIndex: sectionIndex + 1 },
        });

        for (const [moduleIndex, module] of section.modules.entries()) {
          const createdModule = await tx.examModule.create({
            data: {
              sectionId: createdSection.id,
              title: module.title,
              orderIndex: moduleIndex + 1,
              durationSec: module.durationSec,
              allowReview: module.allowReview,
              timed: module.timed,
            },
          });

          if (module.questionIds.length > 0) {
            await tx.examModuleQuestion.createMany({
              data: module.questionIds.map((questionId, index) => ({
                moduleId: createdModule.id,
                questionId,
                orderIndex: index + 1,
              })),
            });
          }
        }
      }
    });

    return this.detail(id);
  }

  async ready(id: string): Promise<ExamDetail> {
    const exam = await this.findTree(id);
    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '套题已归档，恢复后才能置为就绪', 409);
    }
    if (exam.status === 'READY') {
      throw new ApiException('VALIDATION_FAILED', '套题已经是就绪状态', 409);
    }

    const draft = toDraft(exam);
    const issues = await this.evaluateIssues(draft);
    const errors = issues.filter((issue) => issue.level === 'error');
    if (errors.length > 0) {
      throw new ApiException('VALIDATION_FAILED', errors[0].message, 400, { issues });
    }

    await this.prisma.client.exam.update({
      where: { id },
      data: {
        status: 'READY',
        code: exam.code ?? (await allocateExamCode(this.prisma)),
        publishedAt: exam.publishedAt ?? new Date(),
      },
    });
    return this.detail(id);
  }

  async updateReportSettings(
    id: string,
    dto: UpdateExamReportSettingsRequest
  ): Promise<ExamDetail> {
    const exam = await this.findTree(id);
    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '套题已归档，恢复后才能修改报告设置', 409);
    }
    await this.prisma.client.exam.update({
      where: { id },
      data: {
        showResult: dto.showResult,
        showCorrectAnswer: dto.showCorrectAnswer,
        showExplanation: dto.showExplanation,
      },
    });
    return this.detail(id);
  }

  async publishReport(id: string): Promise<ExamDetail> {
    const exam = await this.findTree(id);
    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '套题已归档，恢复后才能发布报告', 409);
    }
    if (exam.status !== 'READY') {
      throw new ApiException('VALIDATION_FAILED', '套题尚未就绪，不能发布报告', 409);
    }
    if (exam.reportPublishedAt === null) {
      await this.prisma.client.exam.update({
        where: { id },
        data: { reportPublishedAt: new Date() },
      });
    }
    return this.detail(id);
  }

  async setClasses(id: string, dto: SetExamClassesRequest): Promise<ExamDetail> {
    const exam = await this.findTree(id);
    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '套题已归档，恢复后才能调整应考班级', 409);
    }
    const classIds = [...new Set(dto.classIds)];
    if (classIds.length > 0) {
      const found = await this.prisma.client.classGroup.count({
        where: { id: { in: classIds } },
      });
      if (found !== classIds.length) {
        throw new ApiException('VALIDATION_FAILED', '存在无效的班级', 400);
      }
    }
    const ops = [this.prisma.client.examClass.deleteMany({ where: { examId: id } })];
    if (classIds.length > 0) {
      ops.push(
        this.prisma.client.examClass.createMany({
          data: classIds.map((classId) => ({ examId: id, classId })),
          skipDuplicates: true,
        })
      );
    }
    await this.prisma.client.$transaction(ops);
    return this.detail(id);
  }

  async importRoster(id: string, usernames: string[]): Promise<RosterImportResult> {
    const exam = await this.findTree(id);
    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '套题已归档，恢复后才能导入名单', 409);
    }

    const normalized = [
      ...new Set(
        usernames.map((name) => name.trim().toLowerCase()).filter((name) => name.length > 0)
      ),
    ];
    if (normalized.length === 0) {
      throw new ApiException('VALIDATION_FAILED', '请填写学生用户名', 400);
    }

    const students = await this.prisma.client.user.findMany({
      where: { username: { in: normalized }, role: 'STUDENT', status: 'ACTIVE' },
      select: { id: true, username: true },
    });
    const foundNames = new Set(students.map((student) => student.username));
    const notFound = normalized.filter((name) => !foundNames.has(name));

    const created = await this.prisma.client.examRoster.createMany({
      data: students.map((student) => ({ examId: id, studentId: student.id })),
      skipDuplicates: true,
    });

    return {
      added: created.count,
      skipped: students.length - created.count,
      notFound,
    };
  }

  async removeRosterStudent(id: string, studentId: string): Promise<ExamDetail> {
    const exam = await this.findTree(id);
    if (exam.archivedAt !== null) {
      throw new ApiException('EXAM_ARCHIVED', '套题已归档，恢复后才能移出应考学生', 409);
    }
    const existing = await this.prisma.client.examRoster.findUnique({
      where: { examId_studentId: { examId: id, studentId } },
    });
    if (!existing) {
      throw new ApiException('NOT_FOUND', '该学生不在单独加入的应考名单中', 404);
    }
    await this.prisma.client.examRoster.delete({
      where: { examId_studentId: { examId: id, studentId } },
    });
    return this.detail(id);
  }

  async listAttempts(id: string): Promise<AttemptListResponse> {
    await this.findTree(id);
    const classLinks = await this.prisma.client.examClass.findMany({
      where: { examId: id },
      select: { classId: true },
    });
    const classIds = classLinks.map((link) => link.classId);
    const [roster, classMembers, rows] = await Promise.all([
      this.prisma.client.examRoster.findMany({
        where: { examId: id },
        include: { student: { select: { username: true, displayName: true } } },
      }),
      classIds.length === 0
        ? Promise.resolve([])
        : this.prisma.client.classMember.findMany({
            where: { classId: { in: classIds } },
            include: { student: { select: { username: true, displayName: true } } },
          }),
      this.prisma.client.attempt.findMany({
        where: { examId: id },
        include: {
          student: { select: { username: true, displayName: true } },
          answers: { select: { questionId: true, choiceKey: true } },
          wrongQuestionNotes: { select: { questionId: true, contentHtml: true } },
        },
        orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const rosterStudents = new Map<string, { username: string; displayName: string }>();
    for (const entry of roster) rosterStudents.set(entry.studentId, entry.student);
    for (const member of classMembers) rosterStudents.set(member.studentId, member.student);

    const attemptByStudent = new Map(rows.map((row) => [row.studentId, row]));
    const items: AttemptListItem[] = [];

    const orderedRoster = [...rosterStudents.entries()].sort((left, right) =>
      left[1].username.localeCompare(right[1].username)
    );
    for (const [studentId, student] of orderedRoster) {
      const attempt = attemptByStudent.get(studentId) ?? null;
      attemptByStudent.delete(studentId);
      items.push(this.toAttemptItem(studentId, student, attempt));
    }

    // 已被移出名单但仍有答卷的学生继续保留在列表里
    for (const attempt of attemptByStudent.values()) {
      items.push(this.toAttemptItem(attempt.studentId, attempt.student, attempt));
    }

    return { items };
  }

  private toAttemptItem(
    studentId: string,
    student: { username: string; displayName: string },
    attempt: {
      id: string;
      status: string;
      rawScore: number | null;
      maxScore: number | null;
      startedAt: Date;
      submittedAt: Date | null;
      snapshot: Prisma.JsonValue;
      answers: { questionId: string; choiceKey: string | null }[];
      wrongQuestionNotes: { questionId: string; contentHtml: string }[];
    } | null
  ): AttemptListItem {
    if (!attempt) {
      return {
        attemptId: null,
        studentId,
        username: student.username,
        displayName: student.displayName,
        status: 'NOT_STARTED',
        rawScore: null,
        maxScore: null,
        wrongQuestionCount: 0,
        analyzedWrongQuestionCount: 0,
        startedAt: null,
        submittedAt: null,
      };
    }

    if (attempt.status !== 'SUBMITTED') {
      return {
        attemptId: attempt.id,
        studentId,
        username: student.username,
        displayName: student.displayName,
        status: attempt.status,
        rawScore: attempt.rawScore,
        maxScore: attempt.maxScore,
        wrongQuestionCount: 0,
        analyzedWrongQuestionCount: 0,
        startedAt: attempt.startedAt.toISOString(),
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
      };
    }

    const { wrongQuestionCount, analyzedWrongQuestionCount } = this.wrongAnalysisProgress(attempt);
    const reviewed = analyzedWrongQuestionCount === wrongQuestionCount;
    return {
      attemptId: attempt.id,
      studentId,
      username: student.username,
      displayName: student.displayName,
      status: reviewed ? 'REVIEWED' : 'SUBMITTED',
      rawScore: attempt.rawScore,
      maxScore: attempt.maxScore,
      wrongQuestionCount,
      analyzedWrongQuestionCount,
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
    };
  }

  private wrongAnalysisProgress(attempt: {
    snapshot: Prisma.JsonValue;
    answers: { questionId: string; choiceKey: string | null }[];
    wrongQuestionNotes: { questionId: string; contentHtml: string }[];
  }): { wrongQuestionCount: number; analyzedWrongQuestionCount: number } {
    const snapshot = AttemptSnapshotSchema.parse(attempt.snapshot);
    const flat = flattenSnapshotQuestions(snapshot);
    const answerByQuestion = new Map(
      attempt.answers.map((answer) => [answer.questionId, answer.choiceKey])
    );
    const wrongQuestionIds = new Set<string>();
    const seen = new Set<string>();
    for (const item of flat) {
      if (seen.has(item.questionId)) continue;
      seen.add(item.questionId);
      const question = snapshot.questions[item.questionId];
      if (!question) {
        throw new Error(`答卷快照缺少题目 ${item.questionId}`);
      }
      const choice = answerByQuestion.get(item.questionId) ?? null;
      if (choice !== question.correct) wrongQuestionIds.add(item.questionId);
    }
    const analyzedIds = new Set<string>();
    for (const note of attempt.wrongQuestionNotes) {
      if (wrongQuestionIds.has(note.questionId) && toPlainText(note.contentHtml).length > 0) {
        analyzedIds.add(note.questionId);
      }
    }
    return {
      wrongQuestionCount: wrongQuestionIds.size,
      analyzedWrongQuestionCount: analyzedIds.size,
    };
  }

  private async findTree(id: string): Promise<ExamWithTree> {
    const exam = await this.prisma.client.exam.findUnique({
      where: { id },
      include: EXAM_TREE_INCLUDE,
    });
    if (!exam) {
      throw new ApiException('NOT_FOUND', '套题不存在', 404);
    }
    return exam;
  }

  private async evaluateIssues(draft: ExamDraft): Promise<ExamIssue[]> {
    const issues: ExamIssue[] = [];
    const questionIds = [
      ...new Set(draft.sections.flatMap((section) => section.modules.flatMap((module) => module.questionIds))),
    ];
    const rows = await this.prisma.client.question.findMany({
      where: { id: { in: questionIds } },
      select: { id: true, status: true },
    });
    const statusById = new Map(rows.map((row) => [row.id, row.status]));

    if (draft.sections.length === 0) {
      issues.push({ level: 'error', message: '套题没有任何分节' });
      return issues;
    }

    for (const section of draft.sections) {
      if (section.modules.length === 0) {
        issues.push({
          level: 'error',
          message: `分节「${section.title}」没有任何 Module`,
          sectionKey: section.sectionKey,
        });
      }

      for (const module of section.modules) {
        if (module.timed && module.durationSec < 60) {
          issues.push({
            level: 'error',
            message: `Module 未设置时长（${module.title}）`,
            sectionKey: section.sectionKey,
            moduleKey: module.moduleKey,
          });
        }
        if (module.questionIds.length === 0) {
          issues.push({
            level: 'error',
            message: `Module 没有题目（${module.title}）`,
            sectionKey: section.sectionKey,
            moduleKey: module.moduleKey,
          });
        }

        for (const questionId of module.questionIds) {
          const status = statusById.get(questionId);
          if (!status) {
            issues.push({
              level: 'error',
              message: `题目 ${questionId} 不存在`,
              sectionKey: section.sectionKey,
              moduleKey: module.moduleKey,
            });
            continue;
          }
          if (status === 'RETIRED') {
            issues.push({
              level: 'error',
              message: `题目 ${questionId} 已下线，不能参与组卷`,
              sectionKey: section.sectionKey,
              moduleKey: module.moduleKey,
            });
          }
          if (status === 'FLAGGED') {
            issues.push({
              level: 'error',
              message: `题目 ${questionId} 已被标记为 FLAGGED，不参与组卷`,
              sectionKey: section.sectionKey,
              moduleKey: module.moduleKey,
            });
          }
          if (status === 'DRAFT') {
            issues.push({
              level: 'warning',
              message: `题目 ${questionId} 仍是草稿状态`,
              sectionKey: section.sectionKey,
              moduleKey: module.moduleKey,
            });
          }
        }
      }
    }

    return issues;
  }
}
