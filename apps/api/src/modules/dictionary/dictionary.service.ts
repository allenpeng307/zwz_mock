import { Injectable } from '@nestjs/common';
import type {
  DictionaryEntry,
  DictionaryLookupResponse,
} from '@satmock/contracts';
import { ApiException } from '../../common/api-error';
import { logger } from '../../common/logger';

const YOUDAO_JSONAPI = 'https://dict.youdao.com/jsonapi';
const YOUDAO_TIMEOUT_MS = 5000;
const YOUDAO_MAX_ATTEMPTS = 4;
const YOUDAO_RETRY_DELAYS_MS = [100, 250, 500];
const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_CLOSED',
  'UND_ERR_ABORTED',
]);

type YoudaoWord = {
  ukphone?: unknown;
  usphone?: unknown;
  prototype?: unknown;
  trs?: unknown;
  'return-phrase'?: { l?: { i?: unknown } };
};

type YoudaoResponse = {
  ec?: {
    word?: YoudaoWord[];
  };
};

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function extractDefinitions(word: YoudaoWord): string[] {
  const trs = Array.isArray(word.trs) ? word.trs : [];
  const definitions: string[] = [];
  for (const item of trs) {
    if (typeof item !== 'object' || item === null) continue;
    const translations = (item as { tr?: unknown }).tr;
    if (!Array.isArray(translations)) continue;
    for (const translation of translations) {
      if (typeof translation !== 'object' || translation === null) continue;
      const content = (translation as { l?: { i?: unknown } }).l?.i;
      if (Array.isArray(content)) {
        for (const line of content) {
          const text = nonEmptyString(line);
          if (text !== null) definitions.push(text);
        }
      } else {
        const text = nonEmptyString(content);
        if (text !== null) definitions.push(text);
      }
    }
  }
  return definitions;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isRetryableLookupError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof SyntaxError) return true;
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return true;
  const cause = (error as { cause?: unknown }).cause;
  if (typeof cause !== 'object' || cause === null) return false;
  const code = (cause as { code?: unknown }).code;
  return typeof code === 'string' && RETRYABLE_NETWORK_CODES.has(code);
}

async function fetchYoudaoResponse(word: string): Promise<YoudaoResponse> {
  for (let attempt = 0; attempt < YOUDAO_MAX_ATTEMPTS; attempt += 1) {
    const isLastAttempt = attempt === YOUDAO_MAX_ATTEMPTS - 1;
    const retryDelay = YOUDAO_RETRY_DELAYS_MS[attempt] ?? 500;
    let response: Response;
    try {
      response = await fetch(`${YOUDAO_JSONAPI}?q=${encodeURIComponent(word)}`, {
        headers: { 'User-Agent': 'SATMock/1.0' },
        signal: AbortSignal.timeout(YOUDAO_TIMEOUT_MS),
      });
    } catch (error) {
      if (!isRetryableLookupError(error) || isLastAttempt) {
        logger.warn({ err: error, word, attempt: attempt + 1 }, 'youdao request failed');
        throw new ApiException('INTERNAL', '有道词典连接失败，请稍后重试', 502);
      }
      await sleep(retryDelay);
      continue;
    }

    if (!response.ok) {
      if (response.status >= 500 && !isLastAttempt) {
        await sleep(retryDelay);
        continue;
      }
      throw new ApiException('INTERNAL', `有道查词接口请求失败（${response.status}）`, 502);
    }

    try {
      return (await response.json()) as YoudaoResponse;
    } catch (error) {
      if (!isRetryableLookupError(error) || isLastAttempt) {
        logger.warn({ err: error, word, attempt: attempt + 1 }, 'youdao response parse failed');
        throw new ApiException('INTERNAL', '有道词典返回内容异常，请稍后重试', 502);
      }
      await sleep(retryDelay);
    }
  }
  throw new ApiException('INTERNAL', '有道词典连接失败，请稍后重试', 502);
}

async function fetchYoudaoEntry(
  word: string
): Promise<{ entry: DictionaryEntry; prototypeWord: string | null }> {
  const data = await fetchYoudaoResponse(word);
  const rawWord = data.ec?.word?.[0];
  if (!rawWord) {
    throw new ApiException('NOT_FOUND', `未查询到单词「${word}」的释义`, 404);
  }
  const definitions = extractDefinitions(rawWord);
  if (definitions.length === 0) {
    throw new ApiException('NOT_FOUND', `未查询到单词「${word}」的释义`, 404);
  }
  const returnPhrase = nonEmptyString(rawWord['return-phrase']?.l?.i);
  const resolvedWord = returnPhrase ?? word;
  const phonetic = nonEmptyString(rawWord.ukphone) ?? nonEmptyString(rawWord.usphone);
  const prototypeRaw = nonEmptyString(rawWord.prototype);
  const prototypeWord =
    prototypeRaw !== null && prototypeRaw.toLowerCase() !== resolvedWord.toLowerCase()
      ? prototypeRaw
      : null;

  return {
    entry: {
      word: resolvedWord,
      phonetic,
      definitions,
    },
    prototypeWord,
  };
}

@Injectable()
export class DictionaryService {
  async lookup(word: string): Promise<DictionaryLookupResponse> {
    const primary = await fetchYoudaoEntry(word);
    if (primary.prototypeWord === null) {
      return { word: primary.entry, prototype: primary.entry };
    }
    const prototype = await fetchYoudaoEntry(primary.prototypeWord);
    return { word: primary.entry, prototype: prototype.entry };
  }
}
