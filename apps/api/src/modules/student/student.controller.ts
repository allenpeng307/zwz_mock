import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {
  CreateStudentRequestSchema,
  StudentListQuerySchema,
  UpdateStudentRequestSchema,
  type CreateStudentRequest,
  type Student,
  type StudentListQuery,
  type StudentListResponse,
  type UpdateStudentRequest,
} from '@satmock/contracts';
import { Roles } from '../../common/auth-context';
import { ZodBody, ZodQuery } from '../../common/zod-params';
import { StudentService } from './student.service';

@Controller('students')
@Roles('TEACHER', 'ADMIN')
export class StudentController {
  constructor(private readonly studentService: StudentService) {}

  @Get()
  list(@ZodQuery(StudentListQuerySchema) query: StudentListQuery): Promise<StudentListResponse> {
    return this.studentService.list(query);
  }

  @Post()
  create(@ZodBody(CreateStudentRequestSchema) dto: CreateStudentRequest): Promise<Student> {
    return this.studentService.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @ZodBody(UpdateStudentRequestSchema) dto: UpdateStudentRequest
  ): Promise<Student> {
    return this.studentService.update(id, dto);
  }
}
