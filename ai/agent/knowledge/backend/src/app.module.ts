import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
// 全局 DTO 校验：通过 APP_PIPE 注册，等效于 app.useGlobalPipes()
import { APP_PIPE } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UserModule } from './user/user.module';
import { AuthModule } from './auth/auth.module';
import { TeamModule } from './team/team.module';
import { DocumentModule } from './document/document.module';
import { RedisModule } from './redis/redis.module';
// 引入 TypeOrm 模块
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from './user/entities/user.entity';
import { UserRoleEntity } from './user/entities/user-role.entity';
import { RoleEntity } from './user/entities/role.entity';
import { PermissionEntity } from './user/entities/permission.entity';
import { RolePermissionEntity } from './user/entities/role-permission.entity';
import { UserPermissionEntity } from './user/entities/user-permission.entity';
import { TeamEntity } from './team/entities/team.entity';
import { TeamMemberEntity } from './team/entities/team-member.entity';
import { DocumentEntity } from './document/entities/document.entity';
import { DocumentReviewEntity } from './document/entities/document-review.entity';
// 邮件服务模块 nodemailer
import { MailerModule } from '@nestjs-modules/mailer';
// RustFS 文件对象存储模块
import { StorageModule } from './storage/storage.module';
// 引入 Mongoose 模块 ODM
import { MongooseModule } from '@nestjs/mongoose';
// 引入 RabbitMQ 模块
import { MqModule } from './mq/mq.module';
// 引入 Pipeline 模块
import { PipelineModule } from './pipeline/pipeline.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }), // 全局配置模块
    // 引入 TypeOrm 模块
    TypeOrmModule.forRootAsync({
      inject: [ConfigService], // 从配置服务中获取数据库配置
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        host: config.get<string>('POSTGRES_HOST', 'localhost'),
        port: config.get<number>('POSTGRES_PORT', 5432),
        username: config.get<string>('POSTGRES_USER', 'user'),
        password: config.get<string>('POSTGRES_PASSWORD', '123456'),
        database: config.get<string>('POSTGRES_DB', 'knowledge_hub'),
        // 实体类数组，用于自动加载实体类
        entities: [
          UserEntity,
          UserRoleEntity,
          RoleEntity,
          PermissionEntity,
          RolePermissionEntity,
          UserPermissionEntity,
          TeamEntity,
          TeamMemberEntity,
          DocumentEntity,
          DocumentReviewEntity,
        ],
        // 是否自动同步数据库表结构
        synchronize: false,
        // 是否开启日志记录
        logging: true,
      }),
    }),
    // 引入 Mongoose 模块 ODM
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.get<string>(
          'MONGODB_URI',
          'mongodb://mongo_user:mongo_pass123@localhost:27017/knowledge_hub?authSource=admin',
        ),
      }),
    }),
    // 引入 Redis 模型模块
    RedisModule, // 引入 Redis 模型模块
    StorageModule, // 引入 RustFS 文件对象存储模块
    MqModule, // 引入 RabbitMQ 模型模块
    PipelineModule, // 引入 Pipeline 模型模块
    // 全局配置邮件服务模块
    MailerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        // 邮件传输配置
        transport: {
          host: config.get<string>('MAIL_HOST'),
          port: Number(config.get<string>('MAIL_PORT')),
          secure: config.get<string>('MAIL_SECURE') === 'true',
          auth: {
            user: config.get<string>('MAIL_USER'),
            pass: config.get<string>('MAIL_PASS'),
          },
        },
        defaults: {
          from: config.get<string>('MAIL_FROM'), // 默认发送方邮箱
        },
      }),
    }),
    AuthModule,
    UserModule,
    TeamModule,
    DocumentModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // 全局 DTO 校验：通过 APP_PIPE 注册，等效于 app.useGlobalPipes()
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        transform: true, // 按 DTO 类型自动转换（如字符串转数字）
        whitelist: true, // 剔除 DTO 中未声明的字段
        forbidNonWhitelisted: true, // 出现多余字段直接报 400
        transformOptions: { enableImplicitConversion: true },
      }),
    },
  ],
})
export class AppModule {}
