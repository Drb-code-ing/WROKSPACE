import {
  Injectable,
  UnauthorizedException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { compare, hash } from 'bcryptjs';
import { UserEntity } from './entities/user.entity';
import { UserRoleEntity } from './entities/user-role.entity';
import { RoleEntity } from './entities/role.entity';
import { PermissionEntity } from './entities/permission.entity';
import { RolePermissionEntity } from './entities/role-permission.entity';
import { UserPermissionEntity } from './entities/user-permission.entity';
import { PermissionService } from './permission.service';
import { TeamService } from '../team/team.service';
import { AuthUser } from '../auth/auth-user.interface';
import { nextSnowFlakeId } from '../common/snowflake-id';
import { RoleCode } from '../common/constants/roles';

@Injectable()
// 导出 UserService，方便auth 等模块鉴权使用
export class UserService {
  // 注入用户仓库 服务等依赖
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepo: Repository<UserRoleEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(PermissionEntity)
    private readonly permissionRepo: Repository<PermissionEntity>,
    @InjectRepository(RolePermissionEntity)
    private readonly rolePermissionRepo: Repository<RolePermissionEntity>,
    @InjectRepository(UserPermissionEntity)
    private readonly userPermissionRepo: Repository<UserPermissionEntity>,
    private readonly permissionService: PermissionService,
    private readonly teamService: TeamService,
  ) {}

  async validateCredentials(username: string, password: string) {
    const user = await this.findByUsername(username);
    if (!user) {
      throw new UnauthorizedException('用户名或密码错误');
    }
    // 校验用户状态 1 正常 0 禁用
    if (user.status !== 1) {
      throw new UnauthorizedException('用户已被禁用');
    }
    if (user.emailVerified === 0) {
      throw new UnauthorizedException('用户邮箱未验证');
    }
    // 校验密码（实体里 password 允许为 null，先兜底避免 compare 收到 null）
    if (!user.password) {
      throw new UnauthorizedException('用户名或密码错误');
    }
    const ok = await compare(password, user.password);
    if (!ok) {
      throw new UnauthorizedException('用户名或密码错误');
    }
    // 获得用户角色编码
    const roles = await this.getRoleCodes(user.id);
    // 获取用户权限编码
    const permissions = await this.permissionService.getUserPermissionCodes(
      user.id,
    );

    return await this.toAuthUser(user, roles, permissions);
  }

  // ts 可以通过函数返回值约束 数据库操作 promise 一行用户记录
  // 根据用户名查询用户，不存在返回 null
  async findByUsername(username: string): Promise<UserEntity | null> {
    return this.userRepo.findOne({
      where: { username, deleted: false },
    });
  }
  // 获得用户角色编码
  async getRoleCodes(userId: string): Promise<string[]> {
    const rows = await this.userRoleRepo
      // 复杂查询，手动拼SQL?
      // ur 是user-role 实体类的别名
      .createQueryBuilder('ur')
      // 内联
      .innerJoin(RoleEntity, 'r', 'r.id = ur.role_id')
      // :userId 是占位符，防止SQL注入
      .where('ur.user_id = :userId', { userId })
      // andWhere 附加条件，只查询正常状态的角色
      .andWhere('r.status = 1')
      // 只要角色编码，不要其他字段，roleCode 是角色编码的别名，方便后续使用
      .select('r.role_code', 'roleCode')
      .getRawMany<{ roleCode: string }>();

    return rows.map((item) => item.roleCode);
  }

  // 更新用户最后登录时间
  async touchLastLogin(userId: string): Promise<void> {
    await this.userRepo.update(userId, {
      lastLoginAt: new Date(),
    });
  }

  // 转换为认证用户
  // 包含用户角色、权限、团队ID列表
  async toAuthUser(
    user: UserEntity,
    roles: string[],
    permissions: string[],
  ): Promise<AuthUser> {
    // 获得用户可访问的团队ID列表
    const teamIds = await this.teamService.listAccessibleTeamIds(user.id);
    return {
      userId: user.id,
      username: user.username,
      realName: user.realName,
      email: user.email,
      avatar: user.avatar,
      roles,
      permissions,
      teamIds,
    };
  }

  // refreshToken 认证成功，调用该方法重新颁发 accessToken等
  async buildAuthUser(userId: string): Promise<AuthUser> {
    const user = await this.findByIdOrThrow(userId);
    if (user.status !== 1) {
      throw new UnauthorizedException('用户已被禁用');
    }
    const roles = await this.getRoleCodes(user.id);
    const permissions = await this.permissionService.getUserPermissionCodes(
      user.id,
    );
    return await this.toAuthUser(user, roles, permissions);
  }

  // 根据用户ID查询用户，不存在抛出异常
  async findByIdOrThrow(userId: string): Promise<UserEntity> {
    const user = await this.userRepo.findOne({
      where: { id: userId, deleted: false },
    });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }
    return user;
  }

  // 删除用户
  async deleteUser(userId: string): Promise<void> {
    const user = await this.findByIdOrThrow(userId);
    user.deleted = true;
    await this.userRepo.save(user);
  }

  // 邮箱验证通过后激活用户：置为已验证、启用状态
  async activateEmail(userId: string): Promise<string> {
    const user = await this.findByIdOrThrow(userId);
    if (user.emailVerified === 1) return '邮箱账户已激活，请直接登录';
    user.emailVerified = 1;
    user.status = 1;
    await this.userRepo.save(user);
    return '邮箱账户激活成功，请登录';
  }

  // 注册用户
  async register(input: {
    username: string;
    password: string;
    email?: string;
    realName?: string;
    requireEmailVerification?: boolean;
  }): Promise<{
    userId: string;
    message: string;
    emailVerificationRequired?: boolean;
  }> {
    const exists = await this.findByUsername(input.username);
    if (exists) {
      throw new ConflictException('用户名已存在');
    }
    if (input.email) {
      const emailExists = await this.findByEmail(input.email);
      if (emailExists) {
        throw new ConflictException('邮箱已存在');
      }
    }

    // 生成用户雪花ID
    const userId = nextSnowFlakeId();
    const needVerify = input.requireEmailVerification ?? !!input.email;
    // 创建用户实例
    const user = this.userRepo.create({
      id: userId,
      username: input.username,
      password: await hash(input.password, 10),
      email: input.email ?? null,
      realName: input.realName ?? null,
      status: needVerify ? 0 : 1,
      emailVerified: needVerify ? 0 : 1,
    });
    // 保存用户
    await this.userRepo.save(user);
    // 为用户分配角色 最初默认分配 USER 角色
    await this.assignRole(userId, RoleCode.USER);

    return {
      userId,
      message: '注册成功',
      emailVerificationRequired: needVerify,
    };
  }

  // 为用户分配角色
  async assignRole(userId: string, roleCode: string): Promise<void> {
    const role = await this.roleRepo.findOne({ where: { roleCode } });
    if (!role) {
      throw new NotFoundException(`角色 ${roleCode} 不存在`);
    }
    const exists = await this.userRoleRepo.findOne({
      where: { userId, roleId: role.id },
    });
    if (exists) {
      throw new ConflictException(`用户 ${userId} 已有角色 ${roleCode}`);
    }

    await this.userRoleRepo.save({
      userId,
      roleId: role.id,
    });
  }

  // 判断邮箱是否已存在
  async findByEmail(email: string): Promise<UserEntity | null> {
    return this.userRepo.findOne({
      where: { email, deleted: false },
    });
  }
}
