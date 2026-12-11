import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { UploadParseDto } from './dto/upload-parse.dto';
import { AuthUser } from '../auth/auth-user.interface';
import { FileParserService } from './parser/file-parser.service';
import { decodeUploadFilename } from './parser/utils/markdown.util';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { DocumentEntity } from './entities/document.entity';

@Injectable()
export class DocumentService {
  constructor(
    private readonly fileParserService: FileParserService,
    @InjectRepository(DocumentEntity)
    private readonly documentRepository: Repository<DocumentEntity>,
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
  }
}
