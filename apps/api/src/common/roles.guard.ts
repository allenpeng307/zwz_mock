import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@satmock/contracts';
import { ApiException } from './api-error';
import { AuthUser, ROLES_KEY } from './auth-context';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (!request.user) {
      throw new ApiException('UNAUTHORIZED', '缺少登录凭证', 401);
    }
    if (!requiredRoles.includes(request.user.role)) {
      throw new ApiException('ROLE_FORBIDDEN', '当前角色无权访问该接口', 403);
    }
    return true;
  }
}
