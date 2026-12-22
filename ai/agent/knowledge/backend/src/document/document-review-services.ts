import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository, IsNull } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DocumentReviewEntity,
  ReviewResult,
} from './entities/document-review.entity';
import { DocumentEntity } from './entities/document.entity';
import type { AuthUser } from '../auth/auth-user.interface';
import { canSubmitReview, DocumentStatus } from './document-status';
import { nextSnowFlakeId } from 'src/common/snowflake-id';
import { DocumentPipelinePublisher } from '../mq/document.pipeline.publisher';

@Injectable()
export class DocumentReviewService {
  constructor(
    private readonly config: ConfigService,
    private readonly pipelinePublisher: DocumentPipelinePublisher,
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
    // 检查是否被提交审核 并拿到这篇文档的实体对象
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

  // 审核文档
  async approveReview(
    reviewId: string,
    reviewerId: string,
    reviewerName: string,
    reviewComment?: string,
  ) {
    // 检查是否存在待审核记录，并拿到待审核记录的实体对象
    const review = await this.findPendingReviewOrThrow(reviewId);
    // 记录审核结果
    review.reviewResult = ReviewResult.Approved;
    review.reviewerId = reviewerId;
    review.reviewerName = reviewerName;
    review.reviewComment = reviewComment ?? null;
    review.reviewedAt = new Date();
    // 更新待审核记录
    await this.reviewRepository.save(review);

    // 更新文档状态
    const doc = await this.findDocumentOrThrow(review.documentId);
    doc.status = DocumentStatus.Published;
    doc.publishTime = new Date();
    const saved = await this.documentRepository.save(doc);

    // 发布成功后，通过mq 投递 向量化、es、neo4j 生产消息
    await this.safePublish(saved);
    return saved;
  }

  private async findPendingReviewOrThrow(reviewId: string) {
    const review = await this.reviewRepository.findOne({
      where: {
        id: reviewId,
      },
    });
    if (!review) {
      throw new NotFoundException('待审核记录不存在');
    }
    if (review.reviewResult !== null) {
      throw new BadRequestException('待审核记录已处理');
    }
    return review;
  }

  // 发送发布消息到mq
  async safePublish(saved: DocumentEntity) {
    try {
      // document 模块到 mq 模块的对接
      await this.pipelinePublisher.afterPublish(saved);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `审核通过后，文档${saved.id}发布消息到mq失败: error=${message}`,
      );
      throw new BadRequestException(
        `文档${saved.id}发布消息到mq失败: ${message}`,
      );
    }
  }
}
