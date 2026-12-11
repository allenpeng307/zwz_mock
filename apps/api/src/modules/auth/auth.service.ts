import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { LoginRequest, LoginResponse, PublicUser } from '@satmock/contracts';
import { verifyPassword, type User } from '@satmock/db';
import { ApiException } from '../../common/api-error';
import { env } from '../../common/env';
import { PrismaService } from '../../common/prisma.service';

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService
  ) {}

  async login(dto: LoginRequest): Promise<LoginResponse> {
    const username = dto.username.trim().toLowerCase();
    const user = await this.prisma.client.user.findUnique({ where: { username } });

    if (!user) {
      throw new ApiException('UNAUTHORIZED', '用户名或密码错误', 401);
    }
    if (user.status !== 'ACTIVE') {
      throw new ApiException('UNAUTHORIZED', '账号已禁用', 401);
    }
    if (!verifyPassword(dto.password, user.passwordHash)) {
      throw new ApiException('UNAUTHORIZED', '用户名或密码错误', 401);
    }

    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const accessToken = await this.jwtService.signAsync(
      { sub: user.id, role: user.role },
      { secret: env.JWT_SECRET, expiresIn: env.JWT_ACCESS_TTL_SECONDS }
    );

    return { accessToken, user: toPublicUser(user) };
  }
}
