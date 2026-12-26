import { Injectable, Logger } from '@nestjs/common';

import { RabbitMqService } from './rabbitmq.service';
import { PipelineOrchestrator } from '../pipeline/pipeline.orchestrator';
import {
  RAG_REINDEX_QUEUE,
  SEARCH_INDEX_QUEUE,
  KG_GRAPH_QUEUE,
} from './mq.constants';
import type { ConsumeMessage } from 'amqplib';
import { ReindexMessage } from './messages/pipeline.messages';

@Injectable()
export class DocumentPipelineConsumer {
  private readonly logger = new Logger(DocumentPipelineConsumer.name);
  constructor(
    private readonly rabbit: RabbitMqService,
    // mq 只负责消息队列，具体处理 交给 pipeline orchestrator 模块
    private readonly orchestrator: PipelineOrchestrator,
  ) {
    // 注册消息队列 处理函数
    this.rabbit.registerHandler(RAG_REINDEX_QUEUE, (msg) => {
      this.handleRag(msg);
      // 处理 rag index 消息
      const body = this.parseJson<ReindexMessage>(msg);
      this.orchestrator.handleRagReindex(body.type, body.documentIds);
    });
    this.rabbit.registerHandler(SEARCH_INDEX_QUEUE, (msg) => {
      this.handleSearch(msg);
    });
    this.rabbit.registerHandler(KG_GRAPH_QUEUE, (msg) => {
      this.handleKg(msg);
    });
  }

  private async handleRag(msg: ConsumeMessage) {}
  private async handleSearch(msg: ConsumeMessage) {}
  private async handleKg(msg: ConsumeMessage) {}

  // 解析消息体 二进制 -> json 字符串
  // 从消息体中提取 json 字符串，解析为指定类型
  private parseJson<T>(msg: ConsumeMessage): T {
    return JSON.parse(msg.content.toString('utf-8')) as T;
  }
}
