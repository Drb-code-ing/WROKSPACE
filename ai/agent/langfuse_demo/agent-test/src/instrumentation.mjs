import "dotenv/config"
// 引入 OpenTelemetry Node SDK
import { NodeSDK } from "@opentelemetry/sdk-node"
// otel 全称 OpenTelemetry
// @langfuse/otel 是Langfuse 对接 OpenTelemetry 的包
// LangfuseSpanProcessor 是otel 的处理器，把采集到的链路span 转发给 langfuse，用来记录大模型调用轨迹
// span 一次独立操作记录单元，比如一次llm 调用，一次数据库查询
// 包含它的起止时间、耗时、入参、报错、父子关联关系
// 多个有父子关系的span 拼在一起，就是整条链路 trace
import { LangfuseSpanProcessor } from "@langfuse/otel"

// 导出器，把采集到的链路span 转发给 langfuse，用来记录大模型调用轨迹
export const langfuseSpanProcessor = new LangfuseSpanProcessor({
  publicKey: process.env.LANGFUSE_PUBLIC_KEY,
  secretKey: process.env.LANGFUSE_SECRET_KEY,
  baseUrl: process.env.LANGFUSE_BASE_URL,
  exportMode: "immediate",
})

const sdk = new NodeSDK({
  spanProcessor: langfuseSpanProcessor,
})
// 启动otel sdk，开始自动采集链路span，交给Langfuse 处理器
// 启动后，所有大模型调用、数据库查询等操作，都会被采集到 span 中
sdk.start()

// 关闭otel sdk，停止自动采集链路span
export async function shutdownTracing() {
  await langfuseSpanProcessor.forceFlush()
  await sdk.shutdown()
}