// 文档状态与流转规则
// kh_document_status
// 0 Draft 草稿  刚创建时，不可检索
// 1 Published 已发布  写入RAG/Search/KG 索引
// 2 Archived 已归档  不再检索，清索引，保留正文
// 3 PendingReview 待审核  不进索引，审核通过后发布
// ts 枚举类型
export enum DocumentStatus {
  Draft = 0,
  Published = 1,
  Archived = 2,
  PendingReview = 3,
}

// 文档状态是否可以发布
export function canPublishFrom(status: DocumentStatus): boolean {
  return (
    status === DocumentStatus.Draft ||
    status === DocumentStatus.Published ||
    status === DocumentStatus.PendingReview ||
    status === DocumentStatus.Archived
  );
}

// 文档状态是否可以提交审核  草稿或已发布
export function canSubmitReview(status: DocumentStatus): boolean {
  return status === DocumentStatus.Draft || status === DocumentStatus.Published;
}
