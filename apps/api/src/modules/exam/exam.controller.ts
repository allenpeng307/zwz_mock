import { Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import {
  BankQuerySchema,
  SourceBankQuerySchema,
  CreateExamRequestSchema,
  RosterImportRequestSchema,
  SaveExamRequestSchema,
  SetExamClassesRequestSchema,
  UpdateExamReportSettingsRequestSchema,
  type AttemptListResponse,
  type BankExamDetail,
  type BankListResponse,
  type BankQuery,
  type CreateExamRequest,
  type ExamDetail,
  type ExamListResponse,
  type RosterImportRequest,
  type RosterImportResult,
  type SaveExamRequest,
  type SetExamClassesRequest,
  type SourceBankListResponse,
  type SourceBankQuery,
  type SourceExamDetail,
  type UpdateExamReportSettingsRequest,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Roles } from '../../common/auth-context';
import { ZodBody, ZodQuery } from '../../common/zod-params';
import { ExamBankService } from './exam-bank.service';
import { ExamService } from './exam.service';

@Controller('exams')
@Roles('TEACHER', 'ADMIN')
export class ExamController {
  constructor(
    private readonly examService: ExamService,
    private readonly examBankService: ExamBankService
  ) {}

  @Get()
  list(
    @Query('archived') archived?: string,
    @Query('keyword') keyword?: string
  ): Promise<ExamListResponse> {
    return this.examService.list(archived === '1' || archived === 'true', keyword);
  }

  // 必须声明在 :id 之前，否则 bank 会被当成 id
  @Get('bank')
  bank(@ZodQuery(BankQuerySchema) query: BankQuery): Promise<BankListResponse> {
    return this.examBankService.list(query);
  }

  // 真题卷与系统组卷并列，同属题库，但来源是导入的原始考号
  @Get('bank/source')
  sourceBank(@ZodQuery(SourceBankQuerySchema) query: SourceBankQuery): Promise<SourceBankListResponse> {
    return this.examBankService.sourceList(query);
  }

  @Get('bank/source/:id')
  sourceBankDetail(@Param('id') id: string): Promise<SourceExamDetail> {
    return this.examBankService.sourceDetail(id);
  }

  @Get(':id/bank')
  bankDetail(@Param('id') id: string): Promise<BankExamDetail> {
    return this.examBankService.detail(id);
  }

  @Get(':id')
  detail(@Param('id') id: string): Promise<ExamDetail> {
    return this.examService.detail(id);
  }

  @Post()
  create(
    @ZodBody(CreateExamRequestSchema) dto: CreateExamRequest,
    @CurrentUser() user: AuthUser
  ): Promise<ExamDetail> {
    return this.examService.create(dto.title, user.id, dto.sourceLabel);
  }

  @Put(':id')
  save(@Param('id') id: string, @ZodBody(SaveExamRequestSchema) dto: SaveExamRequest): Promise<ExamDetail> {
    return this.examService.save(id, dto);
  }

  @Post(':id/ready')
  ready(@Param('id') id: string): Promise<ExamDetail> {
    return this.examService.ready(id);
  }

  @Patch(':id/report-settings')
  updateReportSettings(
    @Param('id') id: string,
    @ZodBody(UpdateExamReportSettingsRequestSchema) dto: UpdateExamReportSettingsRequest
  ): Promise<ExamDetail> {
    return this.examService.updateReportSettings(id, dto);
  }

  @Post(':id/publish-report')
  publishReport(@Param('id') id: string): Promise<ExamDetail> {
    return this.examService.publishReport(id);
  }

  @Post(':id/roster')
  importRoster(
    @Param('id') id: string,
    @ZodBody(RosterImportRequestSchema) dto: RosterImportRequest
  ): Promise<RosterImportResult> {
    return this.examService.importRoster(id, dto.usernames);
  }

  @Delete(':id/roster/:studentId')
  removeRosterStudent(
    @Param('id') id: string,
    @Param('studentId') studentId: string
  ): Promise<ExamDetail> {
    return this.examService.removeRosterStudent(id, studentId);
  }

  @Put(':id/classes')
  setClasses(
    @Param('id') id: string,
    @ZodBody(SetExamClassesRequestSchema) dto: SetExamClassesRequest
  ): Promise<ExamDetail> {
    return this.examService.setClasses(id, dto);
  }

  @Post(':id/archive')
  archive(@Param('id') id: string): Promise<ExamDetail> {
    return this.examService.archive(id);
  }

  @Post(':id/restore')
  restore(@Param('id') id: string): Promise<ExamDetail> {
    return this.examService.restore(id);
  }

  @Delete(':id')
  remove(@Param('id') id: string): Promise<{ id: string }> {
    return this.examService.remove(id);
  }

  @Get(':id/attempts')
  listAttempts(@Param('id') id: string): Promise<AttemptListResponse> {
    return this.examService.listAttempts(id);
  }
}
