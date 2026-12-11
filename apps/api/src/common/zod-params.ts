import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { ZodType } from 'zod';
import { ApiException } from './api-error';

type HttpRequestLike = {
  body?: unknown;
  query?: unknown;
};

function parseOrThrow<T>(schema: ZodType<T>, raw: unknown, label: string): T {
  const result = schema.safeParse(raw ?? {});
  if (!result.success) {
    throw new ApiException('VALIDATION_FAILED', `${label}不合法`, 400, result.error.issues);
  }
  return result.data;
}

export function ZodBody<T>(schema: ZodType<T>) {
  return createParamDecorator((_data: unknown, context: ExecutionContext): T => {
    const request = context.switchToHttp().getRequest<HttpRequestLike>();
    return parseOrThrow(schema, request.body, '请求体');
  })();
}

export function ZodQuery<T>(schema: ZodType<T>) {
  return createParamDecorator((_data: unknown, context: ExecutionContext): T => {
    const request = context.switchToHttp().getRequest<HttpRequestLike>();
    return parseOrThrow(schema, request.query, '查询参数');
  })();
}
