import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import {
  SaveWrongQuestionAnalysisRequestSchema,
  WrongQuestionListQuerySchema,
  type SaveWrongQuestionAnalysisRequest,
  type WrongQuestionAnalysis,
  type WrongQuestionListQuery,
  type WrongQuestionListResponse,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Roles } from '../../common/auth-context';
import { ZodBody, ZodQuery } from '../../common/zod-params';
import { WrongQuestionService } from './wrong-question.service';

@Controller('wrong-questions')
@Roles('STUDENT')
export class WrongQuestionController {
  constructor(private readonly wrongQuestionService: WrongQuestionService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @ZodQuery(WrongQuestionListQuerySchema) query: WrongQuestionListQuery
  ): Promise<WrongQuestionListResponse> {
    return this.wrongQuestionService.list(user.id, query);
  }

  @Get(':attemptId/:questionId/analysis')
  getAnalysis(
    @CurrentUser() user: AuthUser,
    @Param('attemptId') attemptId: string,
    @Param('questionId') questionId: string
  ): Promise<WrongQuestionAnalysis> {
    return this.wrongQuestionService.getAnalysis(user.id, attemptId, questionId);
  }

  @Put(':attemptId/:questionId/analysis')
  saveAnalysis(
    @CurrentUser() user: AuthUser,
    @Param('attemptId') attemptId: string,
    @Param('questionId') questionId: string,
    @ZodBody(SaveWrongQuestionAnalysisRequestSchema) dto: SaveWrongQuestionAnalysisRequest
  ): Promise<WrongQuestionAnalysis> {
    return this.wrongQuestionService.saveAnalysis(user.id, attemptId, questionId, dto);
  }
}
