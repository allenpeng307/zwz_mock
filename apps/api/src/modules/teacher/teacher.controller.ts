import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import {
  CreateTeacherRequestSchema,
  TeacherListQuerySchema,
  UpdateTeacherRequestSchema,
  type CreateTeacherRequest,
  type DeleteTeacherResponse,
  type Teacher,
  type TeacherListQuery,
  type TeacherListResponse,
  type UpdateTeacherRequest,
} from '@satmock/contracts';
import { CurrentUser, Roles, type AuthUser } from '../../common/auth-context';
import { ZodBody, ZodQuery } from '../../common/zod-params';
import { TeacherService } from './teacher.service';

@Controller('teachers')
@Roles('ADMIN')
export class TeacherController {
  constructor(private readonly teacherService: TeacherService) {}

  @Get()
  list(@ZodQuery(TeacherListQuerySchema) query: TeacherListQuery): Promise<TeacherListResponse> {
    return this.teacherService.list(query);
  }

  @Post()
  create(@ZodBody(CreateTeacherRequestSchema) dto: CreateTeacherRequest): Promise<Teacher> {
    return this.teacherService.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @ZodBody(UpdateTeacherRequestSchema) dto: UpdateTeacherRequest
  ): Promise<Teacher> {
    return this.teacherService.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthUser): Promise<DeleteTeacherResponse> {
    return this.teacherService.remove(id, actor.id);
  }
}
