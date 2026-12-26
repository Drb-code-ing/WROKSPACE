// 文档处理等任何异步任务使用
import { Global, Module } from '@nestjs/common';
import { RabbitMqService } from './rabbitmq.service';
import { DocumentPipelinePublisher } from './document.pipeline.publisher';
import { DocumentPipelineConsumer } from './document.pipeline.consumer';

@Global()
@Module({
  imports: [],
  providers: [
    RabbitMqService,
    DocumentPipelinePublisher,
    DocumentPipelineConsumer,
  ],
  exports: [RabbitMqService, DocumentPipelinePublisher],
})
export class MqModule {}
