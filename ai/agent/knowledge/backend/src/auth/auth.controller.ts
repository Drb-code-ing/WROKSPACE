import { Controller, Post, Body, Get, Query } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto, RefreshTokenDto, RegisterDto } from './dto/auth.dto';
// 自定义装饰器 标记是否需要鉴权
import { Public } from './decorators/public.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import type { AccessTokenPayload } from './guards/jwt-auth.guard';
import { Roles } from './decorators/roles.decorator';
import { RoleCode } from '../common/constants/roles';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public() // 公开接口，不需要鉴权
  @Post('login')
  login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Get('verify-email')
  verifyEmail(@Query('token') token: string) {
    return this.authService.verifyEmail(token);
  }

  // 刷新token
  @Public()
  @Post('refresh')
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto);
  }

  // 请求进来，触发全局 APP_GUARD JWT 守卫，通过后返回当前登录用户
  @Get('me')
  me(@CurrentUser() user: AccessTokenPayload) {
    return this.authService.getMe(user.sub);
  }

  @Roles(RoleCode.Admin, RoleCode.REVIEWER) // 效验角色
  @Get('reviewer-ids')
  getReviewerIds() {
    return this.authService.getReviewerIds();
  }
}
