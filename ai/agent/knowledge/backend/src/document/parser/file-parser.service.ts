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
    this.logger.log(
      `文件解析完成，解析耗时：${end - start}ms，name：${file.originalname}， format：${file.extension}，chars=${result.length}`,
    );
    console.log(result, '----------zipUrl----------');

    if (!result?.trim()) {
      throw new BadRequestException('解析结果为空, 请确认文件包含可提取的内容');
    }

    return result;
  }

  isSupported(extension: string): boolean {
    return SUPPORTED_EXTENSIONS.has(extension?.toLowerCase());
  }

  supportedList(): string {
    return Array.from(SUPPORTED_EXTENSIONS).join(', ');
  }
}
