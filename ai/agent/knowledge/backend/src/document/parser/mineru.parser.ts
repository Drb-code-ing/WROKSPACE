import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import { RustfsService } from '../../storage/rustfs.service';
import { getExtension } from './utils/markdown.util';
// 生成随机uuid 字符串
import { randomUUID } from 'crypto';
import JSZip from 'jszip';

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

// 解析批次中的文件状态
interface ExtractItem {
  file_name?: string;
  // running | success | failed | unknown
  status?: string;
  // 解析完成后的压缩包下载地址
  full_zip_url?: string;
  err_msg?: string;
  extract_progress?: {
    extract_pages?: number;
    total_pages?: number;
  };
}

interface BatchResult {
  extract_results?: ExtractItem[];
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
    // 下载zip
    // images -> rustfs -> full.md  relative -> rustfs
    const zipBytes = await this.downloadZip(zipUrl);
    return this.markdownFromZip(zipBytes);
  }

  // 从mineru 通过url下载zip包，返回字节流Buffer
  private async downloadZip(zipUrl: string): Promise<Buffer> {
    const response = await fetch(zipUrl, {
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      throw new BadRequestException(
        `MinerU 下载zip包失败: ${response.status} ${response.statusText}`,
      );
    }

    // 得到zip包的字节流Buffer
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) {
      throw new BadRequestException('MinerU 下载zip包为空');
    }

    this.logger.log(`MinerU 下载zip包成功: size=${bytes.length}`);
    return bytes;
  }

  // 解压buffer -> 找出full.md -> 一张张图片，上传rustfs，替换相对地址
  private async markdownFromZip(zipBytes: Buffer): Promise<string> {
    // 解压zip包buffer
    const zip = await JSZip.loadAsync(zipBytes);
    console.log(zip, '-------zip-------');
    // 查找full.md 文件 待上传待切片
    const mdEntry = Object.values(zip.files).find(
      (entry) => !entry.dir && /(^|\/)full\.md$/.test(entry.name),
    );
    if (!mdEntry) {
      throw new BadRequestException('MinerU 解析结果中未找到full.md 文件');
    }

    // 处理图片
    // 读成字符串
    const markdown = await mdEntry.async('string');
    // 找到目录下图片文件
    const imageEntries = Object.values(zip.files).filter((entry) => {
      if (!isZipImage(entry.name, entry.dir)) return false;
      // 计算相对路径 只有在full.md里面引用过的图片才需要做处理
      const rel = relativeImagePath(mdEntry.name, entry.name);
      return markdown.includes(rel) || markdown.includes(`./${rel}`);
    });

    if (!imageEntries.length) {
      return markdown;
    }

    if (!this.rustfs.isEnabled()) {
      throw new BadRequestException(
        '解析结果包含图片，但RustFS 未启用，无法替换图片地址',
      );
    }

    // hash 表数据结构
    // rel 原地址和rustfs 地址一一映射
    const urlByPath = new Map<string, string>();

    // 上传图片到rustfs
    for (const entry of imageEntries) {
      const rel = relativeImagePath(mdEntry.name, entry.name);
      // 异步读取zip 里这个文件条目，buffer，用来上传
      const bytes = await entry.async('nodebuffer');
      const ext = getExtension(entry.name);
      const url = await this.rustfs.uploadBytes(bytes, {
        fileName: path.posix.basename(entry.name),
        contentType: IMAGE_CONTENT_TYPES[ext] ?? 'application/octet-stream',
        prefix: 'document-images',
      });
      urlByPath.set(rel, url);
    }

    this.logger.log(`MinerU 照片已上传 RustFS: count=${urlByPath.size}`);
    // 将md 里面的图片地址替换为rustfs 地址
    return rewriteImageUrls(markdown, urlByPath);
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
    // 上传文件到mineru 服务器
    await this.uploadFile(uploadUrl, file.buffer);
    const interval = 3000;
    const timeout = 600_000; // 超时时间
    const deadline = Date.now() + timeout; // 最大等待时间点
    let lastState = '';
    // 不断轮询获取解析状态
    while (Date.now() < deadline) {
      let items: ExtractItem[] = [];

      try {
        const result = await this.requestJson<BatchResult>(
          `${base}/api/v4/extract-results/batch/${batchId}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        console.log(result, '----------result----------');
        items = result.extract_results ?? [];
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.error(`MinerU API 轮询解析状态失败: ${msg}`);
      }
      await sleep(interval); // 每3秒轮询一次

      const item = items[0];
      const state = item?.status ?? 'waiting';
      if (state !== lastState) {
        // 状态改变了
        const progress = item?.extract_progress;
        // 解析进度 格式化为 0/0 或 0/100 等格式
        const pages =
          progress?.total_pages != null
            ? `${progress.extract_pages ?? 0}/${progress.total_pages}`
            : '';
        this.logger.log(`MinerU 解析状态改变: ${state}, 进度: ${pages}`);
        lastState = state;
      }

      if (item?.status === 'done') {
        if (!item.full_zip_url) {
          throw new BadRequestException('MinerU API 返回的解析结果为空');
        }
        return item.full_zip_url;
      }

      if (item?.status === 'failed') {
        throw new BadRequestException('MinerU API 解析失败');
      }
    }
    return '';
  }

  // 上传文件到mineru 服务器
  private async uploadFile(url: string, bytes: Buffer) {
    // - PUT 资源地址已知，客户端把内容整体写进去（创建或覆盖）
    // - POST 资源地址未知，由服务器分配ID 后才返回新资源的地址
    const response = await fetch(url, {
      method: 'PUT',
      body: new Uint8Array(bytes), // 八位无符号整型数组，用来存放原始二进制字节
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new BadRequestException(
        `MinerU API 上传文件失败(${response.status}):  ${response.statusText}，详情: ${detail.slice(0, 180) || response.statusText}`,
      );
    }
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
    } catch {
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
  return Object.hasOwn(IMAGE_CONTENT_TYPES, extension);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 判断是否是图片文件
function isZipImage(name: string, dir: boolean): boolean {
  if (dir) return false;
  // \：在正则里，反斜杠是转义字符，所以要用两个反斜杠 \ 来表示“一个真实的反斜杠”
  // windows \ 统一为linux
  // 转为 /
  const normalized = name.replace(/\\/g, '/');
  // 过滤 macOS 特殊文件
  if (normalized.includes('__MACOSX/') || normalized.endsWith('.DS_Store')) {
    return false;
  }
  // (^|\/)：字符串开头 或者 /
  // images\/：字面 images/
  // [^/]+：一串不是斜杠的字符（文件名）
  // $：末尾
  // i：大小写不敏感
  if (!/(^|\/)images\/[^/]+$/i.test(normalized)) return false;
  return isImageExtension(getExtension(normalized));
}

// 计算相对路径 只有在full.md里面出现过的图片才需要做处理
function relativeImagePath(
  mdEntryName: string,
  imageEntryName: string,
): string {
  // 转换为 linux 格式路径 \ 替换为 /
  const mdPath = mdEntryName.replace(/\\/g, '/');
  const imagePath = imageEntryName.replace(/\\/g, '/');
  // 目录名称 例如 full.md 所在目录
  const mdDir = path.posix.dirname(mdPath);
  // 计算imagePath 相对 full.md 目录的相对路径
  const rel = path.posix.relative(mdDir === '.' ? '' : mdDir, imagePath);

  if (rel && !rel.startsWith('..')) return rel;
  // 相对路径以 .. 开头，说明图片在full.md 目录的上一级目录下
  const idx = imagePath.toLowerCase().lastIndexOf('images/');
  return idx >= 0 ? imagePath.slice(idx) : path.posix.basename(imagePath);
}

// 把 Markdown 里引用的本地图片路径替换成 RustFS 的访问地址
// urlByPath：key 是 full.md 里的相对路径（如 images/a.png），value 是上传后的 RustFS 地址
function rewriteImageUrls(
  markdown: string,
  urlByPath: Map<string, string>,
): string {
  // 按路径长度降序：长路径先替换，避免 images/a.png 误伤 xxximages/a.png 里的子串
  const entries = [...urlByPath.entries()].sort(
    ([a], [b]) => b.length - a.length,
  );

  let result = markdown;
  for (const [rel, url] of entries) {
    // 先替换带 ./ 前缀的写法，否则先替换 rel 会留下孤立的 ./
    result = result.replaceAll(`./${rel}`, url);
    // 再替换普通的相对路径写法
    result = result.replaceAll(rel, url);
  }

  return result;
}
