import { message } from 'antd';
import { ApiError } from './apiClient';

export function reportApiError(error: unknown, fallback: string): void {
  if (error instanceof ApiError && error.status === 401) {
    // 令牌失效时由 RequireAuth 统一跳到登录页，这里不再逐条弹出提示
    return;
  }
  message.error(error instanceof ApiError ? error.message : fallback);
}
