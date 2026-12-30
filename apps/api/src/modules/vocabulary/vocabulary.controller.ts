import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  SaveRosterVocabularyEntryRequestSchema,
  SaveVocabularyEntryRequestSchema,
  VocabularyEntryListQuerySchema,
  type SaveRosterVocabularyEntryRequest,
  type SaveRosterVocabularyEntryResponse,
  type SaveVocabularyEntryRequest,
  type VocabularyEntry,
  type VocabularyEntryListQuery,
  type VocabularyEntryListResponse,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Roles } from '../../common/auth-context';
import { ZodBody, ZodQuery } from '../../common/zod-params';
import { VocabularyService } from './vocabulary.service';

@Controller('vocabulary-entries')
@Roles('STUDENT')
export class VocabularyController {
  constructor(private readonly vocabularyService: VocabularyService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @ZodQuery(VocabularyEntryListQuerySchema) query: VocabularyEntryListQuery
  ): Promise<VocabularyEntryListResponse> {
    return this.vocabularyService.list(user.id, query);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @ZodBody(SaveVocabularyEntryRequestSchema) dto: SaveVocabularyEntryRequest
  ): Promise<VocabularyEntry> {
    return this.vocabularyService.create(user.id, dto);
  }

  @Post('roster')
  @Roles('TEACHER', 'ADMIN')
  createForRoster(
    @ZodBody(SaveRosterVocabularyEntryRequestSchema) dto: SaveRosterVocabularyEntryRequest
  ): Promise<SaveRosterVocabularyEntryResponse> {
    return this.vocabularyService.createForRoster(dto.attemptId, dto);
  }
}
