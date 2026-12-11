import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ErrorCode } from '@satmock/contracts';
import { ZodError } from 'zod';
import { logger } from './logger';

export class ApiException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    message: string,
    status: number = HttpStatus.BAD_REQUEST,
    readonly details?: unknown
  ) {
    super(message, status);
  }
}

const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHORIZED',
  403: 'ROLE_FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'ALREADY_SUBMITTED',
  429: 'RATE_LIMITED',
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();
    const traceId = randomUUID();

    if (exception instanceof ApiException) {
      const status = exception.getStatus();
      response.status(status).json({
        ok: false,
        code: exception.code,
        message: exception.message,
        details: exception.details ?? null,
        traceId,
      });
      return;
    }

    if (exception instanceof ZodError) {
      response.status(HttpStatus.BAD_REQUEST).json({
        ok: false,
        code: 'VALIDATION_FAILED',
        message: '请求参数不合法',
        details: exception.issues,
        traceId,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      response.status(status).json({
        ok: false,
        code: STATUS_TO_CODE[status] ?? 'INTERNAL',
        message: exception.message,
        details: null,
        traceId,
      });
      return;
    }

    logger.error({ err: exception, traceId }, 'unhandled exception');
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      ok: false,
      code: 'INTERNAL',
      message: '服务器内部错误',
      details: null,
      traceId,
    });
  }
}
