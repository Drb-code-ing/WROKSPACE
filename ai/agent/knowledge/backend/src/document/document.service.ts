import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { UploadParseDto } from './dto/upload-parse.dto';
import { AuthUser } from '../auth/auth-user.interface';
import { FileParserService } from './parser/file-parser.service';
import {
  decodeUploadFilename,
  getExtension,
} from './parser/utils/markdown.util';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { DocumentEntity } from './entities/document.entity';
import { DocumentReviewEntity } from './entities/document-review.entity';
import { Model } from 'mongoose'; // 引入 mongoose 模型 相当于 typeorm 中的 Repository
import {
  DocumentContent,
  DocumentContentDocument,
} from './schemas/document-content.schema';
import { InjectModel } from '@nestjs/mongoose';

@Injectable()
export class DocumentService {
  constructor(
    private readonly fileParserService: FileParserService,
    @InjectRepository(DocumentEntity)
    private readonly documentRepository: Repository<DocumentEntity>,
    @InjectRepository(DocumentReviewEntity)
    private readonly documentReviewRepository: Repository<DocumentReviewEntity>,
    @InjectModel(DocumentContent.name)
    private readonly documentContentModel: Model<DocumentContentDocument>,
  ) {}
  private readonly logger = new Logger(DocumentService.name);
  async uploadAndParse(
    file: Express.Multer.File,
    meta: UploadParseDto,
    user: AuthUser,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('文件不能为空');
    }

    const originalFilename = decodeUploadFilename(file.originalname);

    const extension = getExtension(originalFilename);
    // mineru 支持的格式
    if (!this.fileParserService.isSupported(extension)) {
      throw new BadRequestException(
        `不支持的文件格式: ${extension}，支持的格式: ${this.fileParserService.supportedList()}`,
      );
    }

    this.logger.log(
      `上传并解析文件: name=${originalFilename}, size=${file.size}, ext=${extension}`,
    );

    let parsedContent: string;
    try {
      parsedContent = await this.fileParserService.parse({
        originalname: originalFilename,
        extension: extension,
        // file 文件对象，mineru 只认字节，file.buffer 是字节流
        buffer: file.buffer,
        size: file.size,
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `文件解析失败: name=${originalFilename}, error=${message}`,
      );
      throw new BadRequestException(`文件解析失败: ${message}`);
    }
  }
}
