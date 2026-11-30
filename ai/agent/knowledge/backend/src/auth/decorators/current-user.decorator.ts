// 自定义装饰器 CurrentUser 用于从req.user 中获取当前用户信息
// 函数  return
import {
  // 请求参数装饰器基类
  createParamDecorator,
  // 执行上下文
  ExecutionContext,
} from '@nestjs/common';
import type { AccessTokenPayload } from '../guards/jwt-auth.guard';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AccessTokenPayload => {
    // 从请求参数中基于http上下文获取请求对象
    const request = ctx
      .switchToHttp()
      .getRequest<{ user: AccessTokenPayload }>();
    // 守卫挂载的是 token 载荷（sub/username/type），不是完整用户对象
    return request.user;
  },
);
