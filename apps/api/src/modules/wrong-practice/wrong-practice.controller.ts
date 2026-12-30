import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import {
  SaveWrongPracticeProgressRequestSchema,
  StartWrongPracticeRequestSchema,
  SubmitWrongPracticeRequestSchema,
  type SaveWrongPracticeProgressRequest,
  type SaveWrongPracticeProgressResponse,
  type StartWrongPracticeRequest,
  type SubmitWrongPracticeRequest,
  type WrongPracticeResult,
  type WrongPracticeSession,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Roles } from '../../common/auth-context';
import { ZodBody } from '../../common/zod-params';
import { WrongPracticeService } from './wrong-practice.service';

@Controller('wrong-question-practices')
@Roles('STUDENT')
export class WrongPracticeController {
  constructor(private readonly wrongPracticeService: WrongPracticeService) {}

  @Post()
  start(
    @CurrentUser() user: AuthUser,
    @ZodBody(StartWrongPracticeRequestSchema) dto: StartWrongPracticeRequest
  ): Promise<WrongPracticeSession> {
    return this.wrongPracticeService.start(user.id, dto.sourceAttemptId);
  }

  @Get(':id')
  session(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string
  ): Promise<WrongPracticeSession> {
    return this.wrongPracticeService.session(user.id, id);
  }

  @Put(':id/progress')
  saveProgress(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @ZodBody(SaveWrongPracticeProgressRequestSchema) dto: SaveWrongPracticeProgressRequest
  ): Promise<SaveWrongPracticeProgressResponse> {
    return this.wrongPracticeService.saveProgress(user.id, id, dto);
  }

  @Post(':id/submit')
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @ZodBody(SubmitWrongPracticeRequestSchema) dto: SubmitWrongPracticeRequest
  ): Promise<WrongPracticeResult> {
    return this.wrongPracticeService.submit(user.id, id, dto);
  }

  @Get(':id/result')
  result(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string
  ): Promise<WrongPracticeResult> {
    return this.wrongPracticeService.result(user.id, id);
  }
}
