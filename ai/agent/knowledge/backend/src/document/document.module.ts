import { Module } from '@nestjs/common';
import { DocumentService } from './document.service';
import { DocumentController } from './document.controller';
import { FileParserService } from './parser/file-parser.service';
import { MineruParser } from './parser/mineru.parser';

import { TypeOrmModule } from '@nestjs/typeorm';
import { DocumentEntity } from './entities/document.entity';
import { DocumentReviewEntity } from './entities/document-review.entity';
import { MongooseModule } from '@nestjs/mongoose';
import {
  DocumentContent,
  DocumentContentSchema,
} from './schemas/document-content.schema';
// 文档审核服务
import { DocumentReviewService } from './document-review-services';

@Module({
  imports: [
    TypeOrmModule.forFeature([DocumentEntity, DocumentReviewEntity]),
    MongooseModule.forFeature([
      {
        name: DocumentContent.name,
        schema: DocumentContentSchema,
      },
    ]),
  ],
  controllers: [DocumentController],
  providers: [
    DocumentService,
    FileParserService,
    MineruParser,
    DocumentReviewService,
  ],
})
export class DocumentModule {}
