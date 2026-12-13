import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { parsePlainText } from './parsers/plain-text.parser';
import { MineruParser } from './mineru.parser';

const MINERU_EXTENSIONS = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'jp2',
  'gif',
  'bmp',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'xls',
  'xlsx',
]);
const LOCAL_TEXT_EXTENSIONS = new Set(['md', 'txt']);

const SUPPORTED_EXTENSIONS = new Set([
  ...MINERU_EXTENSIONS,
  ...LOCAL_TEXT_EXTENSIONS,
]);

export interface ParseInput {
  originalname: string;
  extension: string;
  buffer: Buffer;
  size?: number;
}

@Injectable()
export class FileParserService {
  constructor(private readonly mineru: MineruParser) {}
  private readonly logger = new Logger(FileParserService.name);

  async parse(file: ParseInput): Promise<string> {
    if (!file.buffer?.length) {
      throw new BadRequestException('文件内容为空, 无法解析');
    }

    const start = Date.now();

    const result = MINERU_EXTENSIONS.has(file.extension.toLowerCase())
      ? await this.mineru.parse(file)
      : parsePlainText(file.buffer);

    const end = Date.now();
    this.logger.log(`解析耗时：${end - start}ms`);

    return '解析完成';
  }

  isSupported(extension: string): boolean {
    return SUPPORTED_EXTENSIONS.has(extension?.toLowerCase());
  }

  supportedList(): string {
    return Array.from(SUPPORTED_EXTENSIONS).join(', ');
  }
}
