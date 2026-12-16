import { Injectable } from '@nestjs/common';
import type {
  AdminOverview,
  CreateTeacherRequest,
  DeleteTeacherResponse,
  Teacher,
  TeacherListQuery,
  TeacherListResponse,
  UpdateTeacherRequest,
} from '@satmock/contracts';
import { hashPassword, Prisma, type User } from '@satmock/db';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';

@Injectable()
export class TeacherService {
  constructor(private readonly prisma: PrismaService) {}

  private toTeacher(user: User): Teacher {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role === 'ADMIN' ? 'ADMIN' : 'TEACHER',
      status: user.status,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    };
  }

  private async activeAdminCount(): Promise<number> {
    return this.prisma.client.user.count({
      where: { role: 'ADMIN', status: 'ACTIVE' },
    });
  }

  async list(query: TeacherListQuery): Promise<TeacherListResponse> {
    const keyword = query.keyword?.trim() ?? '';
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role } : { role: { in: ['TEACHER', 'ADMIN'] } }),
      ...(query.status ? { status: query.status } : {}),
      ...(keyword.length === 0
        ? {}
        : {
            OR: [
              { username: { contains: keyword, mode: 'insensitive' } },
              { displayName: { contains: keyword, mode: 'insensitive' } },
            ],
          }),
    };

    const [total, users] = await Promise.all([
      this.prisma.client.user.count({ where }),
      this.prisma.client.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    return {
      items: users.map((user) => this.toTeacher(user)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async create(dto: CreateTeacherRequest): Promise<Teacher> {
    const username = dto.username.trim().toLowerCase();
    const user = await this.prisma.client.user
      .create({
        data: {
          role: dto.role,
          username,
          displayName: dto.displayName.trim(),
          passwordHash: hashPassword(dto.password),
        },
      })
      .catch((error: unknown) => {
        const duplicated =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if (duplicated) {
          throw new ApiException('VALIDATION_FAILED', `用户名 ${username} 已存在`, 400);
        }
        throw error;
      });
    return this.toTeacher(user);
  }

  async update(id: string, dto: UpdateTeacherRequest): Promise<Teacher> {
    if (
      dto.displayName === undefined &&
      dto.status === undefined &&
      dto.password === undefined &&
      dto.role === undefined
    ) {
      throw new ApiException('VALIDATION_FAILED', '没有需要修改的内容', 400);
    }
    const target = await this.prisma.client.user.findUnique({ where: { id } });
    if (!target || (target.role !== 'TEACHER' && target.role !== 'ADMIN')) {
      throw new ApiException('NOT_FOUND', '教师账号不存在', 404);
    }

    // 最后一个可用管理员不能被停用或降级，否则后台再也进不去
    const losingAdmin =
      target.role === 'ADMIN' &&
      target.status === 'ACTIVE' &&
      (dto.role === 'TEACHER' || dto.status === 'DISABLED');
    if (losingAdmin && (await this.activeAdminCount()) <= 1) {
      throw new ApiException('VALIDATION_FAILED', '至少需要保留一个可用的管理员账号', 400);
    }

    const user = await this.prisma.client.user.update({
      where: { id },
      data: {
        ...(dto.displayName === undefined ? {} : { displayName: dto.displayName.trim() }),
        ...(dto.status === undefined ? {} : { status: dto.status }),
        ...(dto.role === undefined ? {} : { role: dto.role }),
        ...(dto.password === undefined ? {} : { passwordHash: hashPassword(dto.password) }),
      },
    });
    return this.toTeacher(user);
  }

  async remove(id: string, actorId: string): Promise<DeleteTeacherResponse> {
    if (id === actorId) {
      throw new ApiException('VALIDATION_FAILED', '不能删除当前登录的账号', 400);
    }
    const target = await this.prisma.client.user.findUnique({ where: { id } });
    if (!target || (target.role !== 'TEACHER' && target.role !== 'ADMIN')) {
      throw new ApiException('NOT_FOUND', '教师账号不存在', 404);
    }
    if (target.role === 'ADMIN' && (await this.activeAdminCount()) <= 1) {
      throw new ApiException('VALIDATION_FAILED', '至少需要保留一个可用的管理员账号', 400);
    }
    await this.prisma.client.user.delete({ where: { id } });
    return { id };
  }

  async overview(): Promise<AdminOverview> {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      students,
      teachers,
      admins,
      disabled,
      questionTotal,
      questionActive,
      questionDraft,
      questionFlagged,
      examTotal,
      examReady,
      examDraft,
      examArchived,
      attemptTotal,
      attemptInProgress,
      attemptSubmitted,
      attemptToday,
      recent,
    ] = await Promise.all([
      this.prisma.client.user.count({ where: { role: 'STUDENT' } }),
      this.prisma.client.user.count({ where: { role: 'TEACHER' } }),
      this.prisma.client.user.count({ where: { role: 'ADMIN' } }),
      this.prisma.client.user.count({ where: { status: 'DISABLED' } }),
      this.prisma.client.question.count(),
      this.prisma.client.question.count({ where: { status: 'ACTIVE' } }),
      this.prisma.client.question.count({ where: { status: 'DRAFT' } }),
      this.prisma.client.question.count({ where: { status: 'FLAGGED' } }),
      this.prisma.client.exam.count(),
      this.prisma.client.exam.count({ where: { status: 'READY', archivedAt: null } }),
      this.prisma.client.exam.count({ where: { status: 'DRAFT', archivedAt: null } }),
      this.prisma.client.exam.count({ where: { archivedAt: { not: null } } }),
      this.prisma.client.attempt.count(),
      this.prisma.client.attempt.count({ where: { status: 'IN_PROGRESS' } }),
      this.prisma.client.attempt.count({ where: { status: 'SUBMITTED' } }),
      this.prisma.client.attempt.count({ where: { startedAt: { gte: startOfToday } } }),
      this.prisma.client.attempt.findMany({
        orderBy: { startedAt: 'desc' },
        take: 8,
        include: {
          exam: { select: { title: true, code: true } },
          student: { select: { displayName: true, username: true } },
        },
      }),
    ]);

    return {
      users: { students, teachers, admins, disabled },
      questions: {
        total: questionTotal,
        active: questionActive,
        draft: questionDraft,
        flagged: questionFlagged,
      },
      exams: {
        total: examTotal,
        ready: examReady,
        draft: examDraft,
        archived: examArchived,
      },
      attempts: {
        total: attemptTotal,
        inProgress: attemptInProgress,
        submitted: attemptSubmitted,
        today: attemptToday,
      },
      recentAttempts: recent.map((attempt) => ({
        attemptId: attempt.id,
        examTitle: attempt.exam.title,
        examCode: attempt.exam.code,
        studentName: attempt.student.displayName || attempt.student.username,
        status: attempt.status,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        rawScore: attempt.rawScore,
        maxScore: attempt.maxScore,
      })),
    };
  }
}
