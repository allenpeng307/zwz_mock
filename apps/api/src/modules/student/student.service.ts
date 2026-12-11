import { Injectable } from '@nestjs/common';
import type {
  CreateStudentRequest,
  Student,
  StudentListQuery,
  StudentListResponse,
  UpdateStudentRequest,
} from '@satmock/contracts';
import { hashPassword, Prisma, type User } from '@satmock/db';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';

type CountMap = Map<string, number>;

function toCountMap(rows: { studentId: string; _count: { _all: number } }[]): CountMap {
  return new Map(rows.map((row) => [row.studentId, row._count._all]));
}

@Injectable()
export class StudentService {
  constructor(private readonly prisma: PrismaService) {}

  private toStudent(user: User, attemptCount: number, submittedCount: number): Student {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      attemptCount,
      submittedCount,
    };
  }

  // 学生列表只查 STUDENT 角色：老师账号不在这里维护，避免误停用教师
  async list(query: StudentListQuery): Promise<StudentListResponse> {
    const keyword = query.keyword?.trim() ?? '';
    const where = {
      role: 'STUDENT' as const,
      ...(query.status ? { status: query.status } : {}),
      ...(keyword.length === 0
        ? {}
        : {
            OR: [
              { username: { contains: keyword, mode: 'insensitive' as const } },
              { displayName: { contains: keyword, mode: 'insensitive' as const } },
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

    const ids = users.map((user) => user.id);
    const [attemptRows, submittedRows] = await Promise.all([
      ids.length === 0
        ? Promise.resolve([])
        : this.prisma.client.attempt.groupBy({
            by: ['studentId'],
            where: { studentId: { in: ids } },
            _count: { _all: true },
          }),
      ids.length === 0
        ? Promise.resolve([])
        : this.prisma.client.attempt.groupBy({
            by: ['studentId'],
            where: { studentId: { in: ids }, status: 'SUBMITTED' },
            _count: { _all: true },
          }),
    ]);
    const attemptCounts = toCountMap(attemptRows);
    const submittedCounts = toCountMap(submittedRows);

    return {
      items: users.map((user) =>
        this.toStudent(user, attemptCounts.get(user.id) ?? 0, submittedCounts.get(user.id) ?? 0)
      ),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async create(dto: CreateStudentRequest): Promise<Student> {
    // 登录时用户名会被转成小写，这里同样统一，避免出现两个只差大小写的账号
    const username = dto.username.trim().toLowerCase();
    const user = await this.prisma.client.user
      .create({
        data: {
          role: 'STUDENT',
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
    return this.toStudent(user, 0, 0);
  }

  async update(id: string, dto: UpdateStudentRequest): Promise<Student> {
    if (dto.displayName === undefined && dto.status === undefined && dto.password === undefined) {
      throw new ApiException('VALIDATION_FAILED', '没有需要修改的内容', 400);
    }
    const target = await this.prisma.client.user.findUnique({ where: { id } });
    if (!target || target.role !== 'STUDENT') {
      throw new ApiException('NOT_FOUND', '学生不存在', 404);
    }

    const user = await this.prisma.client.user.update({
      where: { id },
      data: {
        ...(dto.displayName === undefined ? {} : { displayName: dto.displayName.trim() }),
        ...(dto.status === undefined ? {} : { status: dto.status }),
        ...(dto.password === undefined ? {} : { passwordHash: hashPassword(dto.password) }),
      },
    });

    const [attemptCount, submittedCount] = await Promise.all([
      this.prisma.client.attempt.count({ where: { studentId: id } }),
      this.prisma.client.attempt.count({ where: { studentId: id, status: 'SUBMITTED' } }),
    ]);
    return this.toStudent(user, attemptCount, submittedCount);
  }
}
