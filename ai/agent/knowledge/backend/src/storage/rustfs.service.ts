import {
  Injectable,
  // 日志记录器
  Logger,
  // 模块初始化时调用
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { extname, format } from 'path';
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
import { randomUUID } from 'crypto';

export interface UploadBytesOptions {
  fileName: string;
  contentType: string;
  // 指定bucket 区域
  prefix?: string;
}

// 清洗、规范化
function sanitizeBaseName(fileName: string): string {
  // 移除文件扩展名
  // 兜底值 file
  const base = fileName.replace(/.[^.]+$/, '') || 'file';
  // 移除特殊字符，保留字母数字下划线中划线点
  // ^ 取反
  // \w：字母、数字、下划线
  // \u4e00-\u9fff：中文字符范围
  return base.replace(/[^\w\u4e00-\u9fff.-]+/g, '_').slice(0, 64); // 截取前64个字符
}

// 格式化日期路径
function formatDatePath(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

@Injectable()
export class RustfsService implements OnModuleInit {
  constructor(private readonly config: ConfigService) {}
  // 日志记录器
  private readonly logger = new Logger(RustfsService.name);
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

  isEnabled(): boolean {
    return this.enabled && this.client !== null;
  }

  // 上传文件到 RustFS
  async uploadBytes(
    bytes: Buffer | Uint8Array,
    options: UploadBytesOptions,
  ): Promise<string> {
    if (!this.isEnabled() || !this.client) {
      throw new ServiceUnavailableException(
        'RustFS 客户端未启用，无法上传文件',
      );
    }

    await this.ensureBucket(); // 确保bucket存在
    // 匹配字符串开头或结尾连续的斜杠，用来去掉首尾斜杆 比如 /documents/ -> documents
    const prefix = (options.prefix || 'documents').replace(/^\/+|\/+$/g, '');
    const ext = extname(options.fileName);
    const safeBase = sanitizeBaseName(options.fileName);
    const key = `${prefix}/${formatDatePath()}/${safeBase}-${randomUUID()}-${ext}`;
    console.log(key, '-----key-----');
    const body = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    // 上传文件到 RustFS bucket
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType,
        ContentLength: body.length,
      }),
    );
    const url = `${this.publicBaseUrl}/${this.bucket}/${key}`;
    this.logger.log(
      `RustFS 文件上传成功：key=${key}, size=${body.length}, url=${url}`,
    );
    return url;
  }
}
