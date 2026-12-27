// 批量嵌入服务
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OpenAIEmbeddings } from '@langchain/openai';

@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly dimension: number; // 嵌入维度 1024 1536
  private readonly embeddings: OpenAIEmbeddings;

  constructor(private readonly config: ConfigService) {
    this.dimension = Number(this.config.get('EMBEDDING_DIMENSION', 1024));
    // 配置的一次批量大小
    const configuredBatch = Number(this.config.get('EMBEDDING_BATCH_SIZE', 10));
    const batchSize = Math.min(
      Number.isFinite(configuredBatch) && configuredBatch > 0
        ? configuredBatch
        : 10,
      10,
    );
    if (configuredBatch > 10) {
      this.logger.warn(
        `配置的一次批量大小 ${configuredBatch} 超过最大支持上限，已调整为 10`,
      );
    }
    const apiKey = this.config.get<string>('EMBEDDING_API_KEY');

    if (!apiKey) {
      throw new Error('Embedding API Key 未配置');
    }

    const baseUrl = this.config.get<string>(
      'EMBEDDING_BASE_URL',
      'https://dashscope.aliyuncs.com/compatible-mode/v1',
    );
    const model = this.config.get<string>(
      'EMBEDDING_MODEL',
      'text-embedding-v4',
    );

    this.embeddings = new OpenAIEmbeddings({
      apiKey,
      model,
      dimensions: this.dimension,
      batchSize,
      stripNewLines: true,
      configuration: {
        baseURL: baseUrl,
      },
    });
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    const vectors = await this.embeddings.embedDocuments(texts);
    this.logger.log(
      `批量嵌入 ${texts.length} 条文本，嵌入维度 ${this.dimension}`,
    );
    return vectors;
  }
}
