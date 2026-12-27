// 分块服务
import { Injectable, Logger } from '@nestjs/common';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { ConfigService } from '@nestjs/config';
import { DocumentChunk } from './types/pipeline.types';
import { createHash } from 'crypto';

@Injectable()
export class ChunkingService {
  private readonly logger = new Logger(ChunkingService.name);
  private readonly splitter: RecursiveCharacterTextSplitter;
  // 英文单词 中文  token -> 字符的换算关系 1 token = 2 字符
  private static readonly CHARS_PER_TOKEN = 2.0;
  // 标题行正则表达式 # ##
  private static readonly HEADING_LINE = /^(#{1, 6})\s+(.+)$/m;

  constructor(private readonly config: ConfigService) {
    const chunkSizeTokens = Number(config.get('RAG_CHUNK_SIZE', 512));
    const chunkOverlapTokens = Number(config.get('RAG_CHUNK_OVERLAP', 128));
    const chunkSize = Math.floor(
      chunkSizeTokens * ChunkingService.CHARS_PER_TOKEN,
    );
    const chunkOverlap = Math.floor(
      chunkOverlapTokens * ChunkingService.CHARS_PER_TOKEN,
    );

    // 初始化分块器
    this.splitter = new RecursiveCharacterTextSplitter({
      chunkSize,
      chunkOverlap,
      // 保持分隔符 避免切割标题行
      keepSeparator: true,
      separators: [
        '\n# ',
        ...RecursiveCharacterTextSplitter.getSeparatorsForLanguage('markdown'),
      ],
    });
  }

  // 分块方法
  async chunk(params: {
    content: string;
    documentId: string;
    documentTitle: string;
    categoryId?: string | null;
    authorId?: string | null;
    teamId?: string | null;
    isPublic?: boolean;
    docStatus?: number | null;
    publishTime?: string | null;
  }) {
    // rag 业务要注意点啥
    const { content, documentId, documentTitle } = params;
    if (!content.trim()) {
      this.logger.warn(
        `跳过内容为空的文档: id=${documentId}, title=${documentTitle}`,
      );
      return [];
    }

    // 具体的切割
    const texts = (await this.splitter.splitText(content))
      .map((text) => text.trim())
      .filter(Boolean);
    const totalChunks = texts.length;
    const chunks: DocumentChunk[] = [];
    let currentHeading: string | null = null; // 相当于记下当前在哪个标题下
    for (const text of texts) {
      const trimmed = text.trim();
      if (!trimmed) continue;

      const headingInChunk = this.extractHeading(trimmed);
      if (headingInChunk) {
        currentHeading = headingInChunk;
      }

      let chunkContent = trimmed;
      // 上面记下了当前在哪个标题下
      // 因此如果chunk 中不包含标题，拼接标题增强语义
      if (currentHeading && !ChunkingService.HEADING_LINE.test(trimmed)) {
        chunkContent = `${currentHeading}\n\n${trimmed}`;
      }

      chunks.push({
        chunkId: createHash('sha256')
          .update(`${documentId}:${chunks.length}`)
          .digest('hex')
          .slice(0, 64),
        documentId,
        documentTitle,
        content: chunkContent,
        heading: currentHeading,
        chunkIndex: chunks.length,
        totalChunks,
        categoryId: params.categoryId,
        authorId: params.authorId,
        teamId: params.teamId,
        isPublic: params.isPublic,
        docStatus: params.docStatus,
        publishTime: params.publishTime,
        embedding: [], // 向量化后的向量
      });
    }

    this.logger.log(
      `文档分块完成: id=${documentId}, title=${documentTitle}, chunks=${chunks.length}`,
    );
    return chunks;
  }

  // 提取当前chunk 属于哪个标题 遇到新的，更新 相当于我们看书看到第几章
  private extractHeading(text: string): string | null {
    const match = text.match(ChunkingService.HEADING_LINE);
    return match?.[2]?.trim() || null;
  }
}
