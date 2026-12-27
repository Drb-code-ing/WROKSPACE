import type { DocumentStatus } from '../../document/document-status';

// 管线内部使用的文档快照
// PSQL 元数据 + MongoDB 正文 拼一起
export interface PipelineDocument {
  id: string;
  title: string;
  contentId: string; // MongoDB 正文 _id，用于回查原文
  content: string;
  summary?: string | null;
  categoryId?: string | null;
  teamId?: string | null;
  authorId?: string | null;
  coverImage?: string | null;
  tags?: string | null;
  status: DocumentStatus;
  remark?: string | null;
  isPublic?: boolean;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  favoriteCount?: number;
  wordCount?: number;
  publishTime?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
  createdBy?: string | null;
  updatedBy?: string | null;
}

// chunk 的类型
export interface DocumentChunk {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  content: string;
  heading?: string | null;
  chunkIndex: number;
  totalChunks: number;
  categoryId?: string | null;
  authorId?: string | null;
  teamId?: string | null;
  isPublic?: boolean;
  docStatus?: DocumentStatus | null;
  publishTime?: string | null;
  embedding?: number[]; // 向量化后的向量
}
