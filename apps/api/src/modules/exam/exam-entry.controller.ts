import { Controller, Get, Param, Post } from '@nestjs/common';
import {
  JoinRequestSchema,
  type ExamEntryPreview,
  type JoinRequest,
  type JoinResponse,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Roles } from '../../common/auth-context';
import { ZodBody } from '../../common/zod-params';
import { ExamEntryService } from './exam-entry.service';

@Controller('student')
@Roles('STUDENT')
export class ExamEntryController {
  constructor(private readonly examEntryService: ExamEntryService) {}

  @Get('exam/:code')
  preview(@Param('code') code: string, @CurrentUser() user: AuthUser): Promise<ExamEntryPreview> {
    return this.examEntryService.preview(code, user.id);
  }

  @Post('join')
  join(
    @ZodBody(JoinRequestSchema) dto: JoinRequest,
    @CurrentUser() user: AuthUser
  ): Promise<JoinResponse> {
    return this.examEntryService.join(dto.code, user.id);
  }
}
