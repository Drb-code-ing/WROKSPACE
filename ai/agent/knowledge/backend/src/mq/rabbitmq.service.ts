// 启动 RabbitMQ 服务
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  // 应用启动后 -> 挂载模块 -> 实例化service -> 初始化Module
  OnModuleInit,
} from '@nestjs/common';
import amqp, {
  // 连接管理器
  AmqpConnectionManager,
  // 通道包装器
  ChannelWrapper,
} from 'amqp-connection-manager';
import { ConfigService } from '@nestjs/config';
import {
  // 确认模式通道
  ConfirmChannel,
  // 消费消息
  ConsumeMessage,
} from 'amqplib';
// topic 是direct 的升级版，支持模糊匹配
// exchange key queue
import {
  RAG_REINDEX_EXCHANGE,
  RAG_REINDEX_QUEUE,
  RAG_RK_BY_IDS,
  RAG_RK_DELETE,
  SEARCH_INDEX_EXCHANGE,
  SEARCH_INDEX_QUEUE,
  SEARCH_RK_BY_IDS,
  SEARCH_RK_DELETE,
  KG_GRAPH_EXCHANGE,
  KG_GRAPH_QUEUE,
  KG_RK_BUILD_BY_IDS,
  KG_RK_DELETE,
} from './mq.constants';

export type MessageHandler = (msg: ConsumeMessage) => Promise<void> | void;

@Injectable()
export class RabbitMqService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqService.name);
  private readonly enabled: boolean;
  private connection: AmqpConnectionManager | null;
  private channel: ChannelWrapper | null;
  private readonly handlers = new Map<string, MessageHandler>();

  constructor(private readonly config: ConfigService) {
    this.enabled =
      this.config.get<string>('RABBITMQ_ENABLED', 'true') !== 'false';
  }

  onModuleInit() {
    if (!this.enabled) {
      this.logger.log('RabbitMQ 服务已禁用');
      return;
    }

    const url = this.config.get<string>(
      'RABBITMQ_URL',
      'amqp://guest:guest@localhost:5672',
    );
    // 隐藏密码
    // 如 amqp://guest:guest@localhost:5672 -> amqp://guest:***@localhost:5672
    const safeUrl = this.redactAmqpUrl(url);
    const timeoutMs = Number(
      this.config.get<string>('RABBITMQ_CONNECT_TIMEOUT_MS', '15000'),
    );
    this.logger.log(
      `RabbitMQ 正在连接 URL: ${safeUrl}, 超时时间: ${timeoutMs}ms`,
    );
    // 创建连接器
    this.connection = amqp.connect([url]);
    this.connection.on('connect', () => {
      this.logger.log('RabbitMQ 连接成功');
    });
    this.connection.on('connectFailed', (err) => {
      this.logger.error('RabbitMQ 连接失败', err);
    });
    this.connection.on('disconnect', (err) => {
      this.logger.warn('RabbitMQ 连接断开', err);
    });

    // 创建通道
    this.channel = this.connection.createChannel({
      // 自动序列化发送对象为JSON，收到消息自动自动解析
      json: true,
      setup: async (ch: ConfirmChannel) => {
        this.logger.log('RabbitMQ channel setup: 声明拓扑并绑定消费者');
        // 创建拓扑
        await this.assertTopology(ch);
        // 绑定消费者
        await this.bindConsumers(ch);
      },
    });
  }

  async onModuleDestroy() {
    await this.channel?.close();
    await this.connection?.close();
  }

  private redactAmqpUrl(url: string) {
    return url.replace(/\/\/([^:/@]+):([^@]+)@/, '//$1:***@');
  }

  private async assertTopology(ch: ConfirmChannel) {
    // 创建 topic 类型rag交换机
    await ch.assertExchange(RAG_REINDEX_EXCHANGE, 'topic', { durable: true });
    // 创建 rag.reindex.*  topic 交换机的队列
    await ch.assertQueue(RAG_REINDEX_QUEUE, { durable: true });
    // 绑定对应路由键的队列到交换机上
    await ch.bindQueue(RAG_REINDEX_QUEUE, RAG_REINDEX_EXCHANGE, RAG_RK_BY_IDS);
    await ch.bindQueue(RAG_REINDEX_QUEUE, RAG_REINDEX_EXCHANGE, RAG_RK_DELETE);

    // elastic search 交换机
    await ch.assertExchange(SEARCH_INDEX_EXCHANGE, 'topic', { durable: true });
    await ch.assertQueue(SEARCH_INDEX_QUEUE, { durable: true });
    await ch.bindQueue(
      SEARCH_INDEX_QUEUE,
      SEARCH_INDEX_EXCHANGE,
      SEARCH_RK_BY_IDS,
    );
    await ch.bindQueue(
      SEARCH_INDEX_QUEUE,
      SEARCH_INDEX_EXCHANGE,
      SEARCH_RK_DELETE,
    );

    // 知识图谱交换机
    await ch.assertExchange(KG_GRAPH_EXCHANGE, 'topic', { durable: true });
    await ch.assertQueue(KG_GRAPH_QUEUE, { durable: true });
    await ch.bindQueue(KG_GRAPH_QUEUE, KG_GRAPH_EXCHANGE, KG_RK_BUILD_BY_IDS);
    await ch.bindQueue(KG_GRAPH_QUEUE, KG_GRAPH_EXCHANGE, KG_RK_DELETE);

    this.logger.log('RabbitMQ 拓扑声明完成(RAG+search+kg)');
  }

  // 绑定消费者
  private async bindConsumers(ch: ConfirmChannel) {
    for (const [queue, handler] of this.handlers.entries()) {
      await ch.consume(queue, (msg) => {
        if (!msg) return;
        // consume 的回调必须是 void，异步处理逻辑放到独立方法里
        void this.handleMessage(ch, queue, handler, msg);
      });
      this.logger.log(`RabbitMQ 消费者绑定完成: ${queue}`);
    }
  }

  // 处理单条消息：成功 ack，失败 nack
  private async handleMessage(
    ch: ConfirmChannel,
    queue: string,
    handler: MessageHandler,
    msg: ConsumeMessage,
  ) {
    try {
      await handler(msg);
      // 手动确认消息
      ch.ack(msg);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`处理消息失败(queue=${queue}): ${message}`);
      // 手动拒绝消息
      ch.nack(msg, false, false);
    }
  }

  // 发布消息
  // mq 不止用于document 异步，还可以用于别的
  // 因此使用payload: unknown 接收任意类型的消息
  async publish(
    exchange: string,
    routingKey: string,
    payload: unknown,
  ): Promise<boolean> {
    if (!this.enabled || !this.channel) {
      this.logger.warn(
        `跳过发消息(MQ 不可用):exchange=${exchange}, routingKey=${routingKey}`,
      );
      return false;
    }

    try {
      await this.channel.publish(exchange, routingKey, payload, {
        contentType: 'application/json',
        persistent: true,
      });
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `发布消息失败(exchange=${exchange}, routingKey=${routingKey}): ${message}`,
      );
      return false;
    }
  }

  // 注册消息处理函数
  registerHandler(queue: string, handler: MessageHandler) {
    this.handlers.set(queue, handler);
  }
}
