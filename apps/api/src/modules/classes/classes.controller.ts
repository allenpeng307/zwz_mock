import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import {
  AddClassMembersRequestSchema,
  ClassListQuerySchema,
  CreateClassRequestSchema,
  UpdateClassRequestSchema,
  type AddClassMembersRequest,
  type ClassGroup,
  type ClassGroupListResponse,
  type ClassListQuery,
  type ClassMemberListResponse,
  type CreateClassRequest,
  type DeleteClassResponse,
  type RemoveClassMemberResponse,
  type UpdateClassRequest,
} from '@satmock/contracts';
import { Roles } from '../../common/auth-context';
import { ZodBody, ZodQuery } from '../../common/zod-params';
import { ClassesService } from './classes.service';

@Controller('classes')
@Roles('TEACHER', 'ADMIN')
export class ClassesController {
  constructor(private readonly classesService: ClassesService) {}

  @Get()
  list(@ZodQuery(ClassListQuerySchema) query: ClassListQuery): Promise<ClassGroupListResponse> {
    return this.classesService.list(query.keyword);
  }

  @Post()
  create(@ZodBody(CreateClassRequestSchema) dto: CreateClassRequest): Promise<ClassGroup> {
    return this.classesService.create(dto);
  }

  @Patch(':id')
  rename(
    @Param('id') id: string,
    @ZodBody(UpdateClassRequestSchema) dto: UpdateClassRequest
  ): Promise<ClassGroup> {
    return this.classesService.rename(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string): Promise<DeleteClassResponse> {
    return this.classesService.remove(id);
  }

  @Get(':id/members')
  members(
    @Param('id') id: string,
    @ZodQuery(ClassListQuerySchema) query: ClassListQuery
  ): Promise<ClassMemberListResponse> {
    return this.classesService.members(id, query.keyword);
  }

  @Post(':id/members')
  addMembers(
    @Param('id') id: string,
    @ZodBody(AddClassMembersRequestSchema) dto: AddClassMembersRequest
  ): Promise<ClassMemberListResponse> {
    return this.classesService.addMembers(id, dto);
  }

  @Delete(':id/members/:studentId')
  removeMember(
    @Param('id') id: string,
    @Param('studentId') studentId: string
  ): Promise<RemoveClassMemberResponse> {
    return this.classesService.removeMember(id, studentId);
  }
}
