import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import { RustfsService } from '../../storage/rustfs.service';
import { getExtension } from './utils/markdown.util';
// 生成随机uuid 字符串
import { randomUUID } from 'crypto';

const IMAGE_CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jp2: 'image/jp2',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

export class MineruParseInput {
  originalname: string;
  buffer: Buffer;
}

const MAX_FILE_BYTES = 1024 * 1024 * 200; // 200MB

interface BatchCreated {
  batch_id?: string;
  file_urls?: string[];
}

interface MineruEnvelope<T> {
  code?: number;
  msg?: string;
  data?: T;
}

// 书生浦语开源的文档解析工具，PDF/图片等转Markdown | JSON，支持 公式、表格、OCR 提取
@Injectable()
export class MineruParser {
  constructor(
    private readonly config: ConfigService,
    private readonly rustfs: RustfsService,
  ) {}

  private readonly logger = new Logger(MineruParser.name);

  async parse(file: MineruParseInput): Promise<string> {
    if (file.buffer.length > MAX_FILE_BYTES) {
      throw new BadRequestException('文件大小超过MinerU 最大限制(200MB)');
    }

    // submit 得到 url  隔多久 轮询 是否解析完成
    const zipUrl = await this.submitAndWait(file);
    return zipUrl;
  }

  private async submitAndWait(file: MineruParseInput): Promise<string> {
    const token = this.token();
    const base = this.baseUrl();
    // posix 格式的路径，避免 Windows 下的反斜杠问题，强制用Linux路径格式
    const filename =
      path.posix.basename(file.originalname) ||
      `file.${getExtension(file.originalname)}`;
    const extension = getExtension(file.originalname);
    const dataId = randomUUID();

    const created = await this.requestJson<BatchCreated>(
      // 申请上传链接 + 创建解析批次batch
      `${base}/api/v4/file-urls/batch`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          files: [
            {
              name: filename,
              data_id: dataId,
              // 是否开启OCR识别 图片文件默认开启
              is_ocr: isImageExtension(extension),
            },
          ],
        }),
      },
    );

    const batchId = created.batch_id; // 解析批次ID
    const uploadUrl = created.file_urls?.[0]; // 预上传链接
    if (!batchId || !uploadUrl) {
      throw new BadRequestException(
        'MinerU API 返回的解析批次ID或预上传链接为空',
      );
    }
    this.logger.log(`MinerU 已申请上传：batchId=${batchId}, name=${filename}`);
    return uploadUrl;
  }

  // mineru 有两个请求，封装fetch 便于复用
  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const response = await fetch(url, {
      ...init,
      // AbortSignal 可以用来取消请求
      signal: init.signal ?? AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    console.log(text, '----------text----------');

    let body: MineruEnvelope<T> | null = null;
    try {
      body = text ? (JSON.parse(text) as MineruEnvelope<T>) : null;
    } catch (err) {
      body = null;
    }

    if (!response.ok || !body || body.code !== 0 || body.data == null) {
      const reason = body?.msg || text.slice(0, 180) || response.statusText;
      throw new BadRequestException(
        `MinerU API 请求失败(${response.status}):  ${reason}`,
      );
    }
    return body.data;
  }

  private token(): string {
    const token = this.config.get<string>('MINERU_API_TOKEN')?.trim();
    if (!token) {
      throw new BadRequestException('MinerU API Token 未配置');
    }
    return token;
  }
  private baseUrl(): string {
    return (
      this.config.get<string>('MINERU_API_BASE_URL') || 'https://mineru.net'
    ).replace(/\/$/, '');
  }
}

function isImageExtension(extension: string): boolean {
  return Object.prototype.hasOwnProperty.call(IMAGE_CONTENT_TYPES, extension);
}
