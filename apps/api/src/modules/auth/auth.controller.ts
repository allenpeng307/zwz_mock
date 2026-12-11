import { Controller, Get, Post } from '@nestjs/common';
import {
  LoginRequestSchema,
  type LoginRequest,
  type LoginResponse,
  type PublicUser,
} from '@satmock/contracts';
import { AuthUser, CurrentUser, Public } from '../../common/auth-context';
import { ZodBody } from '../../common/zod-params';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  login(@ZodBody(LoginRequestSchema) dto: LoginRequest): Promise<LoginResponse> {
    return this.authService.login(dto);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): PublicUser {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
    };
  }
}
