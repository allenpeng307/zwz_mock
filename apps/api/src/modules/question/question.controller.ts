import { Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import {
  CreateQuestionRequestSchema,
  QuestionListQuerySchema,
  UpdateQuestionRequestSchema,
  UpdateQuestionStatusRequestSchema,
  type QuestionInput,
  type QuestionListQuery,
  type QuestionListResponse,
  type QuestionRecord,
  type UpdateQuestionStatusRequest,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Roles } from '../../common/auth-context';
import { ZodBody, ZodQuery } from '../../common/zod-params';
import { QuestionService } from './question.service';

@Controller('questions')
@Roles('TEACHER', 'ADMIN')
export class QuestionController {
  constructor(private readonly questionService: QuestionService) {}

  @Get()
  list(@ZodQuery(QuestionListQuerySchema) query: QuestionListQuery): Promise<QuestionListResponse> {
    return this.questionService.list(query);
  }

  @Get(':id')
  detail(@Param('id') id: string): Promise<QuestionRecord> {
    return this.questionService.detail(id);
  }

  @Post()
  create(
    @ZodBody(CreateQuestionRequestSchema) dto: QuestionInput,
    @CurrentUser() user: AuthUser
  ): Promise<QuestionRecord> {
    return this.questionService.create(dto, user.id);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @ZodBody(UpdateQuestionRequestSchema) dto: QuestionInput
  ): Promise<QuestionRecord> {
    return this.questionService.update(id, dto);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @ZodBody(UpdateQuestionStatusRequestSchema) dto: UpdateQuestionStatusRequest
  ): Promise<QuestionRecord> {
    return this.questionService.updateStatus(id, dto.status);
  }
}
