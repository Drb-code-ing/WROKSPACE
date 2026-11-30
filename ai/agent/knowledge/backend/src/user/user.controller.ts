import { Controller, Delete, Param } from '@nestjs/common';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { UserService } from './user.service';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Delete(':id')
  @RequirePermission('system:user') // 拿到当前登录用户权限进行校验
  async deleteUser(@Param('id') id: string) {
    await this.userService.deleteUser(id);
    return { message: '用户删除成功' };
  }
}
