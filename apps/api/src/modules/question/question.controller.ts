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
  type QuestionTaxonomyResponse,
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

  // 必须声明在 :id 之前，否则 taxonomy 会被当成题目 id
  @Get('taxonomy')
  taxonomy(): Promise<QuestionTaxonomyResponse> {
    return this.questionService.taxonomy();
  }

  @Get(':id')
  detail(@Param('id') id: string): Promise<QuestionRecord> {
    return this.questionService.detail(id);
  }

  @Post()
  @Roles('ADMIN')
  create(
    @ZodBody(CreateQuestionRequestSchema) dto: QuestionInput,
    @CurrentUser() user: AuthUser
  ): Promise<QuestionRecord> {
    return this.questionService.create(dto, user.id);
  }

  @Put(':id')
  @Roles('ADMIN')
  update(
    @Param('id') id: string,
    @ZodBody(UpdateQuestionRequestSchema) dto: QuestionInput
  ): Promise<QuestionRecord> {
    return this.questionService.update(id, dto);
  }

  @Patch(':id/status')
  @Roles('ADMIN')
  updateStatus(
    @Param('id') id: string,
    @ZodBody(UpdateQuestionStatusRequestSchema) dto: UpdateQuestionStatusRequest
  ): Promise<QuestionRecord> {
    return this.questionService.updateStatus(id, dto.status);
  }
}
