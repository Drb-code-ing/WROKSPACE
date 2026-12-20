import { DocumentEntity } from './entities/document.entity';
import { AuthUser } from '../auth/auth-user.interface';
import { RoleCode } from 'src/common/constants/roles';

export function canWriteDocument(
  doc: Pick<DocumentEntity, 'authorId'>, // 只需要作者 id
  user: AuthUser,
): boolean {
  // 管理员可以写任意文档
  if (user.roles?.includes(RoleCode.Admin)) return true;
  // 普通用户只能写自己写的文档
  return Boolean(doc.authorId && doc.authorId === user.userId);
}
