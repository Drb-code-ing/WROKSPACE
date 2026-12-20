import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository, IsNull } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { DocumentReviewEntity } from './entities/document-review.entity';
import { DocumentEntity } from './entities/document.entity';
import type { AuthUser } from '../auth/auth-user.interface';
import { canSubmitReview, DocumentStatus } from './document-status';
import { nextSnowFlakeId } from 'src/common/snowflake-id';

@Injectable()
export class DocumentReviewService {
  constructor(
    private readonly config: ConfigService,
    @InjectRepository(DocumentEntity)
    private readonly documentRepository: Repository<DocumentEntity>,
    @InjectRepository(DocumentReviewEntity)
    private readonly reviewRepository: Repository<DocumentReviewEntity>,
  ) {}

  private readonly logger = new Logger(DocumentReviewService.name);

  isRequiredApproval(): boolean {
    return (
      this.config.get<string>('DOCUMENT_REQUIRE_APPROVAL', 'true') !== 'false'
    );
  }

  async submitReview(documentId: string, actor: AuthUser) {
    // 拿到这篇文档的实体
    const doc = await this.findDocumentOrThrow(documentId);

    if (!canSubmitReview(doc.status)) {
      throw new BadRequestException(`文档状态${doc.status}不允许提交审核`);
    }

    // 检查是否已提交待审核记录 防止重复提交审核
    const pending = await this.reviewRepository.findOne({
      where: {
        documentId,
        reviewResult: IsNull(),
      },
    });
    if (pending) {
      throw new BadRequestException(`文档${documentId}已提交待审核记录`);
    }
    // 记录提交前的文档状态
    const beforeStatus = doc.status;
    const review = this.reviewRepository.create({
      id: nextSnowFlakeId(),
      documentId,
      beforeStatus,
    });
    await this.reviewRepository.save(review);

    // 别忘了更新文档表的status
    doc.status = DocumentStatus.PendingReview;
    if (actor?.userId) doc.updatedBy = actor.userId;
    const saved = await this.documentRepository.save(doc);

    this.logger.log(`文档${documentId}提交审核成功`);
    return saved;
  }

  private async findDocumentOrThrow(documentId: string) {
    const doc = await this.documentRepository.findOne({
      where: {
        id: documentId,
        deleted: false,
      },
    });
    if (!doc) {
      throw new NotFoundException('文档不存在');
    }
    return doc;
  }
}
