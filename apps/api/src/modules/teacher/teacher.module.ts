import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { AdminController } from './admin.controller';
import { TeacherController } from './teacher.controller';
import { TeacherService } from './teacher.service';

@Module({
  controllers: [TeacherController, AdminController],
  providers: [TeacherService, PrismaService],
})
export class TeacherModule {}
