import { Module, Global } from '@nestjs/common';
import { PipelineOrchestrator } from './pipeline.orchestrator';
import { MongooseModule } from '@nestjs/mongoose';
import {
  DocumentContent,
  DocumentContentSchema,
} from '../document/schemas/document-content.schema';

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
  providers: [PipelineOrchestrator],
  exports: [PipelineOrchestrator],
})
export class PipelineModule {}
