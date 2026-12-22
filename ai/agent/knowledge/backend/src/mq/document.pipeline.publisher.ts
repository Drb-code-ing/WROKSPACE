import { Injectable, Logger } from '@nestjs/common';
import { RabbitMqService } from './rabbitmq.service';
import { DocumentEntity } from '../document/entities/document.entity';
import type { ReindexMessage } from './messages/pipeline.messages';
import { randomUUID } from 'crypto';
import { RAG_REINDEX_EXCHANGE, RAG_RK_BY_IDS } from './mq.constants';

@Injectable()
export class DocumentPipelinePublisher {
  private readonly logger = new Logger(DocumentPipelinePublisher.name);
  constructor(private readonly rabbit: RabbitMqService) {}

  // 发布消息后
  async afterPublish(doc: DocumentEntity) {
    // 像 rabbitmq 发送一条消息
    // 并发处理
    await Promise.all([
      this.triggerRagReindex(doc.id),
      this.triggerSearchIndex(doc.id),
      this.triggerKgBuilder(doc.id),
    ]);
  }

  private async triggerRagReindex(docId: string) {
    // 准备消息
    const message: ReindexMessage = {
      taskId: randomUUID(),
      type: 'BY_DOC_IDS',
      documentIds: [docId],
    };

    const ok = await this.rabbit.publish(
      RAG_REINDEX_EXCHANGE,
      RAG_RK_BY_IDS,
      message,
    );
    // 生产者发送 rag index 消息
  }

  private async triggerSearchIndex(docId: string) {
    // 生产者发送 es index 消息
  }

  private async triggerKgBuilder(docId: string) {
    // 生产者发送 kg builder 消息
  }
}
