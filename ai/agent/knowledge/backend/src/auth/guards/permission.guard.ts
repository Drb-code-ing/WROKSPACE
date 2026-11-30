// 权限守卫
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException, // 403 错误
  Injectable,
} from '@nestjs/common';
// 用来读取装饰器挂载在类/方法上的元数据  这里用来读取权限
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../auth-user.interface';
import { RoleCode } from '../../common/constants/roles';
// 获得 @RequirePermission('system:user) 中的 system:user
import { PERMISSIONS_KEY } from '../decorators/require-permission.decorator';

@Injectable()
// 必须实现 CanActivate 接口
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    // 拿到接口需要的权限元数据
    const required = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required) return true; // 没有权限要求 直接放行
    // 拿到请求对象
    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = request.user;
    if (!user) throw new ForbiddenException('用户未登录或权限不足');
    // 校验用户roles 以及权限
    if (user.roles.includes(RoleCode.Admin)) return true;

    const owned = new Set(user.permissions || []);
    // 检查用户是否有required权限中的所有权限
    const ok = required.every((p) => owned.has(p));
    if (!ok) throw new ForbiddenException('用户权限不足');
    return true;
  }
}
