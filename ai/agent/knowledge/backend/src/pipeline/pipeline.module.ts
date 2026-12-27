import { Module, Global } from '@nestjs/common';
import { PipelineOrchestrator } from './pipeline.orchestrator';
import { MongooseModule } from '@nestjs/mongoose';
import {
  DocumentContent,
  DocumentContentSchema,
} from '../document/schemas/document-content.schema';
import { ChunkingService } from './chunking.service';
import { EmbeddingService } from './embedding.service';
import { VectorIndexService } from './vector-index.service';

@Global()
@Module({
  imports: [
    // 引入 mongoose 模块
    MongooseModule.forFeature([
      {
        name: DocumentContent.name,
        schema: DocumentContentSchema,
      },
    ]),
  ],
  providers: [
    PipelineOrchestrator,
    ChunkingService,
    EmbeddingService,
    VectorIndexService,
  ],
  exports: [PipelineOrchestrator],
})
export class PipelineModule {}
