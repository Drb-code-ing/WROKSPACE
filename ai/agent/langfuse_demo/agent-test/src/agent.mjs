import { tool } from "@langchain/core/tools"
import { z } from "zod"
import { createDeepAgent } from "deepagents"
import "dotenv/config"

const getWeather = tool(
  async ({ city }) => {
    const data = {
      shanghai: "31°C，闷热多云",
      tokyo: "28°C，晴",
      beijing: "33°C，晴热",
    }
    return data[city.trim().toLowerCase()] ?? `暂无${city}的天气数据`
  },
  {
    name: "get_weather",
    description: "获取城市的天气（模拟数据）",
    schema: z.object({
      city: z.string().describe("城市英文名， 如 shanghai"),
    }),
  }
)

const calculate = tool(
  async ({ a, b }) => String(a + b),
  {
    name: "calculate",
    description: "计算两个数字的和",
    schema: z.object({
      a: z.number().describe("第一个数字"),
      b: z.number().describe("第二个数字"),
    }),
  }
)

const modelConfig = {
  modelName: process.env.OPENAI_MODEL_NAME,
  baseUrl: process.env.OPENAI_BASE_URL,
}

export function createAgent() {
  return createDeepAgent({
    model: `openai:${modelConfig.modelName}`,
    tools: [getWeather, calculate],
    systemPrompt: "",
  })
}

// 从 agent.invoke 的返回结果里取出最后一条消息的文本
export function extractReply(result) {
  const messages = result?.messages ?? []
  const last = messages[messages.length - 1]
  const content = last?.content
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content
      .filter((block) => block?.type === "text")
      .map((block) => block.text)
      .join("")
  }
  return String(content ?? "")
}
