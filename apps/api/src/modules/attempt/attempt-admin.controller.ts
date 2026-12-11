import { Controller, Get, Param } from '@nestjs/common';
import type { AttemptReview } from '@satmock/contracts';
import { Roles } from '../../common/auth-context';
import { AttemptService } from './attempt.service';

@Controller('attempts')
@Roles('TEACHER', 'ADMIN')
export class AttemptAdminController {
  constructor(private readonly attemptService: AttemptService) {}

  @Get(':id')
  review(@Param('id') id: string): Promise<AttemptReview> {
    return this.attemptService.review(id);
  }
}
