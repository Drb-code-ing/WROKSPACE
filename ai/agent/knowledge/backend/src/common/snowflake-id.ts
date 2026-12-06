import SnowflakeId from 'snowflake-id';

// 雪花ID 生成器
const snowflake = new SnowflakeId({
  // 工作节点ID，用于区分不同服务实例 范围 0-31
  // 分布式ID 用于区分不同节点
  mid: Number(process.env.SNOWFLAKE_WORKER_ID ?? 1),
  // 时间戳偏移量，用于调整时间戳，避免与系统时间冲突 1704067200000 = 2024-01-01 00:00:00
  offset: Number(process.env.SNOWFLAKE_OFFSET ?? 1704067200000),
});

export function nextSnowFlakeId(): string {
  return snowflake.generate();
}
