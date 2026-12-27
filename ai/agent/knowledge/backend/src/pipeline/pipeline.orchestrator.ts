// 编排器
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  DocumentContent,
  DocumentContentDocument,
} from '../document/schemas/document-content.schema';
import { Model } from 'mongoose';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { DocumentEntity } from '../document/entities/document.entity';
import type { ReindexType } from '../mq/messages/pipeline.messages';
import type { PipelineDocument } from './types/pipeline.types';
import { ChunkingService } from './chunking.service';
import { EmbeddingService } from './embedding.service';
import { VectorIndexService } from './vector-index.service';

@Injectable()
export class PipelineOrchestrator {
  private readonly logger = new Logger(PipelineOrchestrator.name);
  constructor(
    @InjectModel(DocumentContent.name)
    private readonly documentContentModel: Model<DocumentContentDocument>,
    @InjectRepository(DocumentEntity)
    private readonly documentRepository: Repository<DocumentEntity>,
    private readonly chunkingService: ChunkingService,
    private readonly embeddingService: EmbeddingService,
    private readonly vectorIndexService: VectorIndexService,
  ) {}

  // 处理 rag index 消息
  async handleRagReindex(type: ReindexType, documentIds?: string[]) {
    console.log('orchestrator handleRagReindex', type, documentIds);
    // rag 队列中  建立 和 删除 两种消息
    if (type === 'DELETE_BY_DOC_IDS' && documentIds?.length) {
      // 删除
      return;
    }

    if (type !== 'BY_DOC_IDS' || !documentIds?.length) {
      this.logger.warn(`忽略未支持的RAG 消息: type=${type}`);
      return;
    }

    // 拿到文档
    const docs = await this.loadDocumentsByIds(documentIds);

    this.logger.log(`RAG 开始索引: type=${type}, total=${docs.length}`);

    for (const doc of docs) {
      try {
        await this.reindexOne(doc);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `RAG 索引失败: documentId=${doc.id}, error=${message}`,
        );
      }
    }
  }

  // 单篇文章 分块 + 批量嵌入 + 存储
  private async reindexOne(doc: PipelineDocument) {
    if (!doc.content.trim()) {
      this.logger.warn(`忽略内容为空的文档: id=${doc.id}`);
      return;
    }

    // 分块
    const chunks = await this.chunkingService.chunk({
      content: doc.content,
      documentId: doc.id,
      documentTitle: doc.title,
      categoryId: doc.categoryId,
      authorId: doc.authorId,
      teamId: doc.teamId,
      isPublic: doc.isPublic,
      docStatus: doc.status,
      publishTime: this.toIsoDate(doc.publishTime),
    });
    if (!chunks.length) return;

    // embedding 批量嵌入
    const embeddings = await this.embeddingService.embedBatch(
      chunks.map((c) => c.content),
    );

    for (let i = 0; i < chunks.length; i++) {
      chunks[i].embedding = embeddings[i];
    }

    // es 8.x 开始也支持 vector 字段类型，专门用于存浮点向量
    // 把向量和文本存在同一索引中，同一套查询搞定，不用单独再搭一个Milvus
    // PSQL 不需要牺牲了 适合中小型项目，缺点是超大规模不如专业的向量数据库 Milvus
    await this.vectorIndexService.indexChunks(chunks);
    this.logger.log(
      `RAG 索引完成: documentId=${doc.id}, total=${chunks.length}`,
    );
  }

  // 加载相关文档
  // 因为审核可以多选，一次性审核通过多个文档，所以需要批量查询
  private async loadDocumentsByIds(
    docIds: string[],
  ): Promise<PipelineDocument[]> {
    const result: PipelineDocument[] = [];
    for (const id of docIds) {
      const doc = await this.documentRepository.findOne({
        where: {
          id,
          deleted: false,
        },
      });
      if (!doc) continue;
      const contentDoc = await this.documentContentModel
        .findOne({
          _id: doc.contentId,
          deleted: false,
        })
        .lean(); // lean() 把 mongoose 文档实例对象转换为普通对象
      result.push(this.toPipelineDoc(doc, contentDoc?.content ?? ''));
    }

    return result;
  }

  // 组装pipeline document
  private toPipelineDoc(
    doc: DocumentEntity,
    content: string,
  ): PipelineDocument {
    return {
      id: doc.id,
      title: doc.title,
      contentId: doc.contentId,
      content,
      summary: doc.summary,
      categoryId: doc.categoryId,
      teamId: doc.teamId,
      authorId: doc.authorId,
      coverImage: doc.coverImage,
      tags: doc.tags,
      status: doc.status,
      remark: doc.remark,
      isPublic: doc.isPublic,
      viewCount: doc.viewCount,
      likeCount: doc.likeCount,
      commentCount: doc.commentCount,
      favoriteCount: doc.favoriteCount,
      wordCount: doc.wordCount,
      publishTime: doc.publishTime,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      createdBy: doc.createdBy,
      updatedBy: doc.updatedBy,
    };
  }

  // 转换为 iso 日期格式
  private toIsoDate(date?: Date | string | null): string | null {
    if (date == null) return null;
    if (date instanceof Date) {
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }
    const parsed = new Date(date);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
}
