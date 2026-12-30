import { Controller, Get } from '@nestjs/common';
import {
  DictionaryLookupQuerySchema,
  type DictionaryLookupQuery,
  type DictionaryLookupResponse,
} from '@satmock/contracts';
import { Roles } from '../../common/auth-context';
import { ZodQuery } from '../../common/zod-params';
import { DictionaryService } from './dictionary.service';

@Controller('dictionary')
@Roles('STUDENT', 'TEACHER', 'ADMIN')
export class DictionaryController {
  constructor(private readonly dictionaryService: DictionaryService) {}

  @Get()
  lookup(
    @ZodQuery(DictionaryLookupQuerySchema) query: DictionaryLookupQuery
  ): Promise<DictionaryLookupResponse> {
    return this.dictionaryService.lookup(query.word);
  }
}
