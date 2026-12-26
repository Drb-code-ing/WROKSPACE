import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { UploadParseDto } from './dto/upload-parse.dto';
import { AuthUser } from '../auth/auth-user.interface';
import { FileParserService } from './parser/file-parser.service';
import {
  decodeUploadFilename,
  getExtension,
  titleFromFilename,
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
// 引入 RustFS 服务
import { RustfsService } from '../storage/rustfs.service';
import { DocumentStatus } from './document-status';
import { CreateDocumentDto } from './dto/create-document.dto';
import { nextSnowFlakeId } from '../common/snowflake-id';
// 文档审核服务
import { DocumentReviewService } from './document-review-services';
import { canWriteDocument } from './document-access';
import { canPublishFrom } from './document-status';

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
    private readonly rustfs: RustfsService,
    private readonly reviewService: DocumentReviewService,
  ) {}

  private readonly logger = new Logger(DocumentService.name);

  async uploadAndParse(
    file: Express.Multer.File,
    meta: UploadParseDto,
    actor: AuthUser,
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

    let fileUrl: string | null = null;
    if (this.rustfs.isEnabled()) {
      try {
        // 解析前的原文件先上传到 RustFS
        fileUrl = await this.rustfs.uploadBytes(file.buffer, {
          fileName: originalFilename,
          contentType: file.mimetype || 'application/octet-stream',
          prefix: 'documents', // 划分documents bucket 区域存放原文件
        });
      } catch (error) {
        const messages = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `RustFS 文件上传失败: name=${originalFilename}, error=${messages}`,
        );
        throw new BadRequestException(`RustFS 文件上传失败: ${messages}`);
      }
    } else {
      this.logger.log(
        `RustFS 未启用，文件未上传到 RustFS: name=${originalFilename}`,
      );
    }

    const title = titleFromFilename(originalFilename);
    // 双写
    const created = await this.create(
      {
        title,
        content: parsedContent,
        categoryId: meta.categoryId,
        teamId: meta.teamId,
        tags: meta.tags,
        remark: meta.remark,
        // 是否公开
        isPublic: meta.isPublic,
        status: DocumentStatus.Draft,
      },
      actor,
    );
    return { ...created, fileUrl };
  }

  async create(dto: CreateDocumentDto, actor: AuthUser) {
    const requestedStatus = dto.status ?? DocumentStatus.Draft;

    const id = nextSnowFlakeId();
    const wordCount = this.countWords(dto.content);
    const status = requestedStatus;
    const contentSummary = dto.summary ?? this.buildContentSummary(dto.content);

    // mongodb 自动生成_id 字段  这个文件这条记录的id
    const contentDoc = await this.documentContentModel.create({
      documentId: id,
      content: dto.content,
      contentSummary,
      contentLength: dto.content.length,
      version: 1,
      deleted: false,
    });

    // 关联到psql
    const contentId = String(contentDoc._id);
    try {
      const doc = this.documentRepository.create({
        id,
        title: dto.title,
        contentId,
        summary: dto.summary,
        categoryId: dto.categoryId,
        teamId: dto.teamId,
        authorId: actor.userId,
        coverImage: dto.coverImage,
        tags: dto.tags,
        status,
        remark: dto.remark,
        isPublic: dto.isPublic ?? false,
        wordCount,
        publishTime: null,
        createdBy: actor.userId,
        updatedBy: actor.userId,
        deleted: false,
      });
      const saved = await this.documentRepository.save(doc);
      return { ...saved, content: dto.content };
    } catch (error) {
      // 如果psql 保存失败，回滚mongodb 记录
      await this.documentContentModel.deleteOne({ _id: contentDoc._id });
      throw error;
    }
  }

  /**
   •统计正文字数（中英混合）
   •
   ◦中日韩汉字：每个字符计 1 字
   •
   ◦英文等拉丁文本：按空白分词，每个单词计 1 字 */
  private countWords(content: string): number {
    const trimmed = content.trim();
    if (!trimmed) return 0;
    // 匹配所有 CJK 统一汉字（U+4E00–U+9FFF），每个汉字算 1
    const cjk = (trimmed.match(/[\u4e00-\u9fff]/g) ?? []).length;

    // 去掉汉字后，剩余按空白切分为英文单词再计数
    const latin = trimmed
      .replace(/[\u4e00-\u9fff]/g, ' ') // 汉字替换为空格，避免与英文粘连
      .trim()
      .split(/\s+/) // 按连续空白分词
      .filter(Boolean).length; // 去掉空串

    return cjk + latin;
  }

  /**
   * •从正文截取预览摘要
   * •压缩连续空白后截断到 maxLen，超出则追加省略号
   */
  private buildContentSummary(content: string, maxLen = 200): string {
    const trimmed = content.trim().replace(/\s+/g, ' ');
    return trimmed.length <= maxLen
      ? trimmed
      : `${trimmed.slice(0, maxLen)}...`;
  }

  // 发布 document  status  Draft -> PendingReview
  async publish(id: string, actor: AuthUser) {
    this.logger.log(`发布文档: documentId=${id}`);
    const doc = await this.documentRepository.findOne({ where: { id } });
    if (!doc) {
      // 404
      throw new NotFoundException(`文档不存在: documentId=${id}`);
    }

    // 确认权限  只有作者和管理员才能发布
    this.assertWritable(doc, actor);

    // 确认当前文档状态是否可以发布
    if (!canPublishFrom(doc.status)) {
      throw new BadRequestException(`文档状态${doc.status}不能发布`);
    }

    // 还在审核中，不允许再一次发布
    if (doc.status === DocumentStatus.PendingReview) {
      throw new BadRequestException('文档已在审核中，请等待审核结果');
    }

    // 系统需要审核 .env  草稿走审核队列  document_review 插入一条记录
    // 或 直接status publish 进入 消息队列流程
    if (this.reviewService.isRequiredApproval()) {
      if (
        doc.status === DocumentStatus.Draft ||
        doc.status === DocumentStatus.Published // 已发布文档也可以打回重新审核
      ) {
        const saved = await this.reviewService.submitReview(id, actor);
        return saved;
      }
    }
  }

  private assertWritable(doc: DocumentEntity, actor: AuthUser) {
    if (!canWriteDocument(doc, actor)) {
      throw new ForbiddenException('没有权限发布文档');
    }
  }
}
