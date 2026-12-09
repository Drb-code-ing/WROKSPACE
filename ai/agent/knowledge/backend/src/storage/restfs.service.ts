import {
  Injectable,
  // 日志记录器
  Logger,
  // 模块初始化时调用
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { extname } from 'path';
import {
  // 创建桶
  CreateBucketCommand,
  // 检查桶是否存在
  HeadBucketCommand,
  // 上传文件
  PutObjectCommand,
  // 下载文件
  GetObjectCommand,
  // S3Client 实例 基于S3 的连接对象
  S3Client,
} from '@aws-sdk/client-s3';

@Injectable()
export class RestfsService implements OnModuleInit {
  constructor(private readonly config: ConfigService) {}
  // 日志记录器
  private readonly logger = new Logger(RestfsService.name);
  private enabled = false;
  private bucket = '';
  private publicBaseUrl = '';
  private client: S3Client | null = null;

  // 生命周期钩子 模块初始化时调用
  onModuleInit() {
    this.enabled =
      this.config.get<string>('RESTFS_ENABLED', 'true').toLowerCase() ===
      'true';
    if (!this.enabled) {
      this.logger.warn(
        'RustFS 已禁用(RESTFS_ENABLED=false)，将无法使用文件存储功能',
      );
      return;
    }

    const endpoint = this.config.get<string>(
      'RESTFS_ENDPOINT',
      'http://localhost:9000',
    );
    const accessKey = this.config.get<string>(
      'RESTFS_ACCESS_KEY',
      'rustfsadmin',
    );
    const secretKey = this.config.get<string>(
      'RESTFS_SECRET_KEY',
      'rustfsadmin',
    );
    const region = this.config.get<string>('RESTFS_REGION', 'us-east-1');
    this.bucket = this.config.get<string>('RESTFS_BUCKET', 'knowledge-hub');
    this.publicBaseUrl = (
      this.config.get<string>('RESTFS_PUBLIC_BASE_URL') || endpoint
    ).replace(/\/$/, '');

    this.client = new S3Client({
      endpoint,
      region,
      credentials: {
        accessKeyId: accessKey,
        secretAccessKey: secretKey,
      },
      forcePathStyle: true, // 强制路径样式，避免域名解析问题
    });
    this.logger.log(
      `RustFS 已初始化，端点：${endpoint}, bucket：${this.bucket}, public： ${this.publicBaseUrl}`,
    );
    this.ensureBucket().catch((err) => {
      this.logger.warn(
        `RustFS 初始化bucket失败(首次上传会重试)，错误：${err instanceof Error ? err.message : err}`,
      );
    });
  }

  private async ensureBucket(): Promise<void> {
    if (!this.client) {
      throw new ServiceUnavailableException('RustFS 客户端未初始化');
    }

    try {
      // 检查bucket是否存在，权限是否正常，不返回对象数据
      await this.client.send(
        new HeadBucketCommand({
          Bucket: this.bucket,
        }),
      );
      return;
    } catch (err) {
      // 只有 404 才是“桶不存在”；403 是权限问题，其它是网络/服务问题
      const status = (err as { $metadata?: { httpStatusCode?: number } })
        ?.$metadata?.httpStatusCode;
      if (status !== 404) {
        const message = err instanceof Error ? err.message : String(err);
        throw new ServiceUnavailableException(
          `RustFS 连接失败（HTTP ${status ?? '无响应'}）：${message}`,
        );
      }
    }

    // 不存在 创建bucket
    try {
      await this.client.send(
        new CreateBucketCommand({
          Bucket: this.bucket,
        }),
      );
      this.logger.log(`RustFS bucket 已创建：${this.bucket}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : err;
      throw new ServiceUnavailableException(message);
    }
  }
}
