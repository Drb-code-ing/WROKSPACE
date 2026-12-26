// 编排器
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  DocumentContent,
  DocumentContentDocument,
} from '../document/schemas/document-content.schema';
import { Model } from 'mongoose';
import type { ReindexType } from '../mq/messages/pipeline.messages';

@Injectable()
export class PipelineOrchestrator {
  private readonly logger = new Logger(PipelineOrchestrator.name);
  constructor(
    @InjectModel(DocumentContent.name)
    private readonly documentContentModel: Model<DocumentContentDocument>,
  ) {}

  // 处理 rag index 消息
  async handleRagReindex(type: ReindexType, documentIds?: string[]) {
    console.log('orchestrator handleRagReindex', type, documentIds);
  }
}
