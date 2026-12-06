import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { randomBytes } from 'crypto';

export const ACTIVATION_TOKEN_TTL = 300;
const TOKEN_PREFIX = 'email:activation:token';
const USER_PREFIX = 'email:activation:user_id';

@Injectable()
export class EmailActivationService {
  constructor(private readonly redisService: RedisService) {}
  // 邮箱验证令牌key
  private tokenKey(token: string): string {
    return `${TOKEN_PREFIX}:${token}`;
  }
  // 用户验证令牌key
  private userKey(userId: string): string {
    return `${USER_PREFIX}:${userId}`;
  }

  async createToken(userId: string): Promise<string> {
    // 防止重复创建激活令牌
    const existing = await this.redisService.get(this.userKey(userId));
    if (existing) {
      await this.redisService.del(this.tokenKey(existing));
    }

    // 生成32字节随机二进制数据，转成16进制字符串作为激活令牌
    const token = randomBytes(32).toString('hex');
    // token -> userId 用户激活链接时，用token查询要激活的账号
    await this.redisService.set(
      this.tokenKey(token),
      userId,
      ACTIVATION_TOKEN_TTL,
    );
    await this.redisService.set(
      this.userKey(userId),
      token,
      ACTIVATION_TOKEN_TTL,
    );
    return token;
  }

  // 消费激活令牌以验证邮箱
  async consumeToken(token: string): Promise<string | null> {
    const userId = await this.redisService.get(this.tokenKey(token));
    if (!userId) {
      return null;
    }
    await this.redisService.del(this.tokenKey(token));
    await this.redisService.del(this.userKey(userId));
    return userId;
  }
}
