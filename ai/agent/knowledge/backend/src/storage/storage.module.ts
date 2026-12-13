// 向外全局提供文件存储服务
import { Module, Global } from '@nestjs/common';
import { RustfsService } from './rustfs.service';

@Global()
@Module({
  providers: [RustfsService],
  exports: [RustfsService],
})
export class StorageModule {}
