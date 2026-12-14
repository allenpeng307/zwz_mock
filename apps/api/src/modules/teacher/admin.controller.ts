import { Controller, Get } from '@nestjs/common';
import type { AdminOverview } from '@satmock/contracts';
import { Roles } from '../../common/auth-context';
import { TeacherService } from './teacher.service';

@Controller('admin')
@Roles('ADMIN')
export class AdminController {
  constructor(private readonly teacherService: TeacherService) {}

  @Get('overview')
  overview(): Promise<AdminOverview> {
    return this.teacherService.overview();
  }
}
