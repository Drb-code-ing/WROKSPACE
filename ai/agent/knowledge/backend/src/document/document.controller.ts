import {
  Controller,
  Post,
  Put,
  Param,
  UseInterceptors, // 请求拦截器
  UploadedFile, // 上传的文件
  Body, // 请求体
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentService } from './document.service';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PermissionCode } from '../common/constants/permissions';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth-user.interface';
import { UploadParseDto } from './dto/upload-parse.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { RoleCode } from '../common/constants/roles';

@Controller('document')
export class DocumentController {
  constructor(private readonly documentService: DocumentService) {}

  @RequirePermission(PermissionCode.documentCreate)
  // 请求拦截，文件的类型和大小上限做校验
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 1024 * 1024 * 200, // 200MB
      },
    }),
  )
  @Post('upload/parse')
  uploadAndParse(
    @UploadedFile() file: Express.Multer.File,
    @Body() meta: UploadParseDto,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) {
      throw new BadRequestException('请上传文件（form-data 字段名：file）');
    }
    return this.documentService.uploadAndParse(file, meta, user);
  }

  // 点击发布 -> 待审核
  @RequirePermission(PermissionCode.documentEdit)
  @Put(':id/publish')
  publish(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.documentService.publish(id, user);
  }

  // 审核
  @Roles(RoleCode.REVIEWER, RoleCode.Admin)
  @RequirePermission(PermissionCode.documentReview)
  @Post('review/tasks/:taskId/approve')
  approveReview() {}
}
