import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import {
  ProgressPayloadSchema,
  ResponseEventBatchSchema,
  SubmitPayloadSchema,
  type AttemptPauseAck,
  type AttemptQuestionsResponse,
  type AttemptReview,
  type EventsAck,
  type ModuleStateForStudent,
  type MyAttemptListResponse,
  type ProgressAck,
  type ProgressPayload,
  type ResponseEventBatch,
  type SubmitPayload,
  type SubmitResult,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Roles } from '../../common/auth-context';
import { ZodBody } from '../../common/zod-params';
import { AttemptService } from './attempt.service';

@Controller('attempts')
@Roles('STUDENT')
export class AttemptController {
  constructor(private readonly attemptService: AttemptService) {}

  @Get('mine')
  mine(@CurrentUser() user: AuthUser): Promise<MyAttemptListResponse> {
    return this.attemptService.myAttempts(user.id);
  }

  @Get(':id/questions')
  questions(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser
  ): Promise<AttemptQuestionsResponse> {
    return this.attemptService.questions(id, user.id);
  }

  @Post(':id/modules/:moduleId/start')
  startModule(
    @Param('id') id: string,
    @Param('moduleId') moduleId: string,
    @CurrentUser() user: AuthUser
  ): Promise<ModuleStateForStudent> {
    return this.attemptService.startModule(id, moduleId, user.id);
  }

  @Put(':id/progress')
  saveProgress(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @ZodBody(ProgressPayloadSchema) payload: ProgressPayload
  ): Promise<ProgressAck> {
    return this.attemptService.saveProgress(id, user.id, payload);
  }

  @Post(':id/events')
  appendEvents(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @ZodBody(ResponseEventBatchSchema) payload: ResponseEventBatch
  ): Promise<EventsAck> {
    return this.attemptService.appendEvents(id, user.id, payload);
  }

  @Get(':id/review')
  review(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser
  ): Promise<AttemptReview> {
    return this.attemptService.studentReview(id, user.id);
  }

  @Post(':id/pause')
  pause(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser
  ): Promise<AttemptPauseAck> {
    return this.attemptService.pause(id, user.id);
  }

  @Post(':id/submit')
  submit(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @ZodBody(SubmitPayloadSchema) payload: SubmitPayload
  ): Promise<SubmitResult> {
    return this.attemptService.submit(id, user.id, payload);
  }
}
