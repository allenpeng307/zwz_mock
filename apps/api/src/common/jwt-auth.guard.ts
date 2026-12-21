import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ApiException } from './api-error';
import { AuthUser, IS_PUBLIC_KEY } from './auth-context';
import { PrismaService } from './prisma.service';

type JwtPayload = { sub: string; role: string };

type GuardRequest = {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthUser;
};

type GuardResponse = {
  setHeader: (name: string, value: string) => void;
};

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<GuardRequest>();
    const header = request.headers.authorization;
    const rawHeader = Array.isArray(header) ? header[0] : header;
    if (!rawHeader || !rawHeader.startsWith('Bearer ')) {
      throw new ApiException('UNAUTHORIZED', '缺少登录凭证', 401);
    }

    const token = rawHeader.slice('Bearer '.length);
    const payload = await this.verifyToken(token);

    const user = await this.prisma.client.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== 'ACTIVE') {
      throw new ApiException('UNAUTHORIZED', '账号不可用', 401);
    }

    request.user = {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
    };

    // 滑动续期：每次已认证操作重新签发 1 小时有效的令牌，由响应头回传给客户端
    const response = context.switchToHttp().getResponse<GuardResponse>();
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      role: user.role,
    });
    response.setHeader('x-access-token', accessToken);
    return true;
  }

  private async verifyToken(token: string): Promise<JwtPayload> {
    try {
      return await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch (error) {
      const expired = error instanceof Error && error.name === 'TokenExpiredError';
      throw new ApiException(
        expired ? 'TOKEN_EXPIRED' : 'UNAUTHORIZED',
        expired ? '登录已过期' : '登录凭证无效',
        401
      );
    }
  }
}
