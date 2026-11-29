// 副作用导入 ：它不导入任何名字，唯一目的就是让该模块的代码被执行一遍。
import "./instrumentation.mjs" // langfuse 配置
// invoke 是 langchain 调用agent 的方法
// 导入 LangfuseCallbackHandler 用于在llm 自动上报trace
import { CallbackHandler } from "@langfuse/langchain"
import {
  createAgent,
  extractReply,
} from "./agent.mjs"
import { shutdownTracing } from "./instrumentation.mjs"

async function main() {
  const agent = createAgent()
  // 埋点器，负责在 span 中写入内容
  const langfuseHandler = new CallbackHandler({
    sessionId: "deepagents-demo",
    userId: "local-dev",
    tags: ["deepagents"],
  })

  const query = "查一下上海和Tokyo的天气， 再用计算器把两地天气气温数字相加，最后总结"
  const result = await agent.invoke(
    {
      messages: [{ role: "user", content: query }],
    },
    {
      callbacks: [langfuseHandler],
      recursionLimit: 30,
    }
  )
  console.log("\n reply", extractReply(result))
  console.log(langfuseHandler.last_trace_id)
}

main()
  .catch(err => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => {
    shutdownTracing()
  })