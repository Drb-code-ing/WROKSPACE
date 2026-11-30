// 用户信息加载守卫：把 token 载荷（sub）换成完整用户对象（角色、权限、团队）
// 必须排在 JwtAuthGuard 之后、RolesGuard / PermissionGuard 之前
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { UserService } from '../../user/user.service';
import type { AuthUser } from '../auth-user.interface';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

// JwtAuthGuard 挂上去的只有 sub
type AccessPayload = { sub: string };
type LoaderRequest = Request & { user?: AccessPayload | AuthUser };

@Injectable()
export class UserLoaderGuard implements CanActivate {
  constructor(
    private readonly userService: UserService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // @Public() 接口没有登录态，直接放行，避免多查一次库
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<LoaderRequest>();
    const payload = request.user as AccessPayload | undefined;
    if (!payload?.sub) {
      throw new UnauthorizedException('未登录');
    }

    // 按 sub 查库，拿到最新的角色 / 权限 / 团队，替换掉 payload
    request.user = await this.userService.buildAuthUser(payload.sub);
    return true;
  }
}
