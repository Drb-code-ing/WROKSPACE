// 向外全局提供文件存储服务
import { Module, Global } from '@nestjs/common';
import { RestfsService } from './restfs.service';

@Global()
@Module({
  providers: [RestfsService],
  exports: [RestfsService],
})
export class StorageModule {}
