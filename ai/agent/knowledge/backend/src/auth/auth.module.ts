import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from '../user/user.module';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
// 全局守卫 拦截所有请求 authorization
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionGuard } from './guards/permission.guard';
import { RolesGuard } from './guards/roles.guard';
import { UserLoaderGuard } from './guards/user-loader.guard';
import { EmailActivationService } from './email-activation.service';
import { EmailService } from './email.service';

@Module({
  imports: [
    UserModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET', 'dev-secret-change-me'),
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    EmailActivationService,
    EmailService,
    {
      provide: APP_GUARD, // 全局守卫
      useClass: JwtAuthGuard, // 守卫方式
    },
    {
      provide: APP_GUARD, // 认证通过后，按 sub 加载完整用户信息
      useClass: UserLoaderGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionGuard,
    },
  ],
})
export class AuthModule {}
