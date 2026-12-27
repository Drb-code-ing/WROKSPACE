// 向量索引服务
import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from '@elastic/elasticsearch';
import type { DocumentChunk } from './types/pipeline.types';

const CHUNK_INDEX = 'kh_chunk';

@Injectable()
export class VectorIndexService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VectorIndexService.name);
  private es: Client | null = null;
  private readonly esEnabled: boolean;
  private readonly embeddingDims: number;

  constructor(private readonly config: ConfigService) {
    this.esEnabled =
      this.config.get<string>('ELASTICSEARCH_ENABLE', 'true') !== 'false';
    this.embeddingDims = Number(
      this.config.get<number>('EMBEDDING_DIMENSION', 1024),
    );
  }

  async onModuleInit() {
    this.logger.log('向量索引服务初始化');
    if (!this.esEnabled) {
      this.logger.warn('Elasticsearch 未启用，向量索引服务未初始化');
      return;
    }

    const node = this.config.get<string>(
      'ELASTICSEARCH_NODE',
      'http://localhost:9200',
    );
    this.es = new Client({ node });
    try {
      const health = await this.es.cluster.health();
      this.logger.log(`Elasticsearch 连接成功: ${health.status}`);
      // 建集合
      await this.createIndexIfNotExist();
      await this.ensureVisibilityMapping();
    } catch (error) {
      this.logger.error(
        `Elasticsearch 连接失败: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new Error('Elasticsearch 连接失败');
    }
  }

  async onModuleDestroy() {
    if (!this.es) return;
    await this.es.close();
    this.logger.log('VerctorIdex ES 已关闭');
  }

  // 创建集合
  private async createIndexIfNotExist() {
    if (!this.es) return;
    const exists = await this.es.indices.exists({ index: CHUNK_INDEX });
    if (exists) return;

    try {
      await this.es.indices.create({
        index: CHUNK_INDEX,
        // 索引设置
        settings: {
          number_of_shards: 1,
          number_of_replicas: 0,
          refresh_interval: '5s',
        },
        mappings: {
          properties: {
            // 当成一个完整的字符串，别拆词
            chunk_id: { type: 'keyword' },
            document_id: { type: 'keyword' },
            document_title: {
              type: 'text',
              // 存进去，细一点拆词 召回，粗一点拆词
              analyzer: 'ik_max_word',
              search_analyzer: 'ik_smart',
              // 同时支持完整匹配
              fields: { keyword: { type: 'keyword' } },
            },
            content: {
              type: 'text',
              analyzer: 'ik_max_word',
              search_analyzer: 'ik_smart',
            },
            headers: { type: 'keyword' },
            chunk_index: { type: 'integer' },
            total_chunks: { type: 'integer' },
            category_id: { type: 'keyword' },
            author_id: { type: 'keyword' },
            team_id: { type: 'keyword' },
            is_public: { type: 'boolean' },
            doc_status: { type: 'integer' },
            publish_time: { type: 'date' },
            embedding: {
              type: 'dense_vector',
              dims: this.embeddingDims,
              index: true,
              similarity: 'cosine',
            },
          },
        },
      });

      this.logger.log(`es 索引 ${CHUNK_INDEX} 创建成功`);
    } catch (err) {
      this.logger.error(
        `创建集合失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async ensureVisibilityMapping() {
    if (!this.es) return;

    try {
      await this.es.indices.putMapping({
        index: CHUNK_INDEX,
        properties: {
          is_public: { type: 'boolean' },
          author_id: { type: 'keyword' },
          team_id: { type: 'keyword' },
        },
      });
    } catch (err) {
      this.logger.error(
        `确保可见映射失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async indexChunks(chunks: DocumentChunk[]) {
    if (!chunks.length) return;
    if (!this.es) {
      this.logger.warn('Elasticsearch 未启用，向量索引服务未初始化');
      return;
    }

    await this.createIndexIfNotExist(); // 确保集合存在
    const operations = chunks.flatMap((chunk) => [
      // 动作类型 index(存在覆盖，不存在创建) _index 写哪个索引 _id 写哪个文档(幂等关键)
      { index: { _index: CHUNK_INDEX, _id: chunk.chunkId } },
      // 元数据
      this.buildDocMap(chunk),
    ]);

    // bulk 批量写入
    const response = await this.es.bulk({
      refresh: true,
      operations,
    });

    if (response.errors) {
      const failedCount = response.items.filter((item) => {
        const op = item.index ?? item.create ?? item.update ?? item.delete;
        return Boolean(op?.error);
      }).length;
      this.logger.error(
        `es 批量写入部分失败: failed=${failedCount}, total=${chunks.length}`,
      );
      return;
    }

    this.logger.log(`es 批量写入索引成功: count=${chunks.length}`);
  }

  private buildDocMap(chunk: DocumentChunk): Record<string, unknown> {
    const doc: Record<string, unknown> = {
      chunk_id: chunk.chunkId,
      document_id: chunk.documentId,
      document_title: chunk.documentTitle,
      content: chunk.content,
      headers: chunk.heading ?? null,
      chunk_index: chunk.chunkIndex,
      total_chunks: chunk.totalChunks,
      category_id: chunk.categoryId ?? null,
      author_id: chunk.authorId ?? null,
      team_id: chunk.teamId ?? null,
      is_public: chunk.isPublic ?? false,
      doc_status: chunk.docStatus ?? null,
      publish_time: chunk.publishTime ?? null,
      indexed_at: new Date().toISOString(),
    };
    if (chunk.embedding) {
      doc.embedding = chunk.embedding;
    }
    return doc;
  }
}
