import { Injectable } from '@nestjs/common';
import type {
  AddClassMembersRequest,
  ClassGroup,
  ClassGroupListResponse,
  ClassMemberListResponse,
  CreateClassRequest,
  DeleteClassResponse,
  RemoveClassMemberResponse,
  UpdateClassRequest,
} from '@satmock/contracts';
import { Prisma } from '@satmock/db';
import { ApiException } from '../../common/api-error';
import { PrismaService } from '../../common/prisma.service';

@Injectable()
export class ClassesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(keyword?: string): Promise<ClassGroupListResponse> {
    const kw = keyword?.trim() ?? '';
    const rows = await this.prisma.client.classGroup.findMany({
      where: kw.length === 0 ? {} : { name: { contains: kw, mode: 'insensitive' } },
      orderBy: { name: 'asc' },
      include: { _count: { select: { members: true } } },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        memberCount: row._count.members,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async create(dto: CreateClassRequest): Promise<ClassGroup> {
    const name = dto.name.trim();
    const row = await this.prisma.client.classGroup
      .create({ data: { name }, include: { _count: { select: { members: true } } } })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ApiException('VALIDATION_FAILED', `班级 ${name} 已存在`, 400);
        }
        throw error;
      });
    return {
      id: row.id,
      name: row.name,
      memberCount: row._count.members,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async rename(id: string, dto: UpdateClassRequest): Promise<ClassGroup> {
    const target = await this.prisma.client.classGroup.findUnique({ where: { id } });
    if (!target) {
      throw new ApiException('NOT_FOUND', '班级不存在', 404);
    }
    const name = dto.name.trim();
    const row = await this.prisma.client.classGroup
      .update({ where: { id }, data: { name }, include: { _count: { select: { members: true } } } })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ApiException('VALIDATION_FAILED', `班级 ${name} 已存在`, 400);
        }
        throw error;
      });
    return {
      id: row.id,
      name: row.name,
      memberCount: row._count.members,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async remove(id: string): Promise<DeleteClassResponse> {
    const target = await this.prisma.client.classGroup.findUnique({ where: { id } });
    if (!target) {
      throw new ApiException('NOT_FOUND', '班级不存在', 404);
    }
    // 成员与套题关联由外键级联删除；已开考的学生仍保有各自答卷
    await this.prisma.client.classGroup.delete({ where: { id } });
    return { id };
  }

  private async ensureClass(id: string): Promise<void> {
    const exists = await this.prisma.client.classGroup.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) {
      throw new ApiException('NOT_FOUND', '班级不存在', 404);
    }
  }

  async members(id: string, keyword?: string): Promise<ClassMemberListResponse> {
    await this.ensureClass(id);
    const kw = keyword?.trim() ?? '';
    const rows = await this.prisma.client.classMember.findMany({
      where: {
        classId: id,
        ...(kw.length === 0
          ? {}
          : {
              student: {
                OR: [
                  { username: { contains: kw, mode: 'insensitive' as const } },
                  { displayName: { contains: kw, mode: 'insensitive' as const } },
                ],
              },
            }),
      },
      include: { student: { select: { id: true, username: true, displayName: true, status: true } } },
      orderBy: { student: { username: 'asc' } },
    });
    return {
      items: rows.map((row) => ({
        id: row.student.id,
        username: row.student.username,
        displayName: row.student.displayName,
        status: row.student.status,
      })),
    };
  }

  async addMembers(id: string, dto: AddClassMembersRequest): Promise<ClassMemberListResponse> {
    await this.ensureClass(id);
    const studentIds = [...new Set(dto.studentIds)];
    const students = await this.prisma.client.user.findMany({
      where: { id: { in: studentIds }, role: 'STUDENT' },
      select: { id: true },
    });
    if (students.length !== studentIds.length) {
      throw new ApiException('VALIDATION_FAILED', '名单中包含不存在或非学生的账号', 400);
    }
    await this.prisma.client.classMember.createMany({
      data: studentIds.map((studentId) => ({ classId: id, studentId })),
      skipDuplicates: true,
    });
    return this.members(id);
  }

  async removeMember(id: string, studentId: string): Promise<RemoveClassMemberResponse> {
    await this.ensureClass(id);
    await this.prisma.client.classMember.deleteMany({ where: { classId: id, studentId } });
    return { classId: id, studentId };
  }
}
