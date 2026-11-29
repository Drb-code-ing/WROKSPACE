import "./instrumentation.mjs"
// 导入 langfuse 客户端
import { LangfuseClient } from "@langfuse/client"
import { CallbackHandler } from "@langfuse/langchain"
import { createAgent, extractReply } from "./agent.mjs"
import { shutdownTracing } from "./instrumentation.mjs"
import "dotenv/config"
import { evaluators } from "@langfuse/core"

// 数据集
const DATASET_NAME = process.env.LANGFUSE_DATASET_NAME
// 问题 正确答案
const SEED_ITEMS = [
  {
    id: "weather-shanghai",
    input: "用工具查一下 Shanhai 的天气，直接告诉我结果",
    expectedOutput: {
      contains: ["31", "上海", "shanghai", "闷热", "多云"],
      minHit: 1, // 最少包含一个关键词
    },
    metadata: { case: "weather" } // 标签，用于分类属于哪个数据集
  },
  {
    id: "weather-tokyo",
    input: "用工具查一下 Tokyo 的天气，直接告诉我结果",
    expectedOutput: {
      contains: ["28", "东京", "tokyo", "晴"],
      minHit: 1,
    },
    metadata: { case: "weather" }
  },
  {
    id: "weather-beijing",
    input: "用工具查一下 Beijing 的天气，直接告诉我结果",
    expectedOutput: {
      contains: ["33", "北京", "beijing", "晴热"],
      minHit: 1,
    },
    metadata: { case: "weather" }
  },
  {
    id: "calculate-sum",
    input: "用计算器把31和28相加，只告诉我结果。",
    expectedOutput: {
      contains: ["59"],
      minHit: 1,
    },
    metadata: { case: "calculate" }
  },
  {
    id: "weather-then-sum",
    input: "查一下Shanghai和Tokyo的天气， 再用计算器把两地天气气温数字相加，最后总结",
    expectedOutput: {
      contains: ["Shanghai", "Tokyo", "31", "28", "59", "上海", "东京"],
      minHit: 3,
    },
    metadata: { case: "e2e" }
  }
]

async function ensureDataset(langfuse) {
  try {
    await langfuse.api.datasets.create({
      name: DATASET_NAME,
      description: "Deep Agents 天气/计算工具评测集",
      metadata: {
        app: "langfuse-test",
        version: "1.0.0",
      }
    })
    console.log("数据集创建成功", DATASET_NAME)
  } catch (err) {
    console.error(err)
  }
  // 插入数据集项
  for (const item of SEED_ITEMS) {
    await langfuse.dataset.createItem({
      datasetName: DATASET_NAME,
      id: `${DATASET_NAME}:${item.id}`,
      input: item.input,
      expectedOutput: item.expectedOutput,
      metadata: item.metadata,
    })
  }
  console.log(`上传了 ${SEED_ITEMS.length} 条数据集项`)
}

// 跑agent，会收到每条测试数据，返回最终回复的字符串
async function runAgentTask(item) {
  const agent = createAgent()
  const query = 
    typeof item.input === "string" ? item.input : String(item.input)
  // 汇报
  const handler = new CallbackHandler({
    sessionId: `eval-${DATASET_NAME}`,
    userId: "eval-runner",
    tags: ["deepagents", "evaluation"],
    traceMetadata: {
      dataset: DATASET_NAME,
      itemId: item.id,
      case: item.metadata.case,
    }
  })

  const result = await agent.invoke(
    {
      messages: [{ role: "user", content: query }],
    },
    {
      callbacks: [handler],
      recursionLimit: 30,
    }
  )
  return extractReply(result)
}

// 关键词命中评估器
async function keywordHitEvaluator({ output, expectedOutput }) {
  const text = String(output ?? "").toLowerCase()
  const needles = expectedOutput.contains || []
  const minHits = expectedOutput.minHit ?? 1
  const hits = needles.filter(k => text.includes(String(k).toLowerCase()))
  const passed = hits.length >= minHits // 是否命中了足够的关键词
  return {
    name: "keyword_hit",
    value: passed ? 1 : 0,
    comment: passed ? `命中 ${hits.length}/${needles.length}: 
    ${hits.join(", ") || "-"}`
    : `未达minHit: ${minHits}，仅命中: ${hits.join(", ") || "无"}`
  }
}

// 回复非空评估器
async function nonEmptyEvaluator(output) {
  const text = String(output ?? "").trim()
  const ok = text.length > 4
  return {
    name: "non_empty",
    value: ok ? 1 : 0,
    comment: ok ? `长度 ${text.length}` : "回复为空",
  }
}

// 综合评估器
// itemResults 是每个用例跑完后的评估结果数组
async function averageKeywordHit({itemResults}) {
  console.log(itemResults, "-----------")
  const scores = itemResults
    .flatMap(r => r.evaluations ?? [])
    .filter(e => e.name === "keyword_hit")
    .map(e => Number(e.value))
    .filter(v => Number.isFinite(v))

  if (scores.length === 0) {
    return { name: "avg_keyword_hit", value: null, comment: "无 keyword_hit 分数"}
  }

  const avg = scores.reduce((acc, cur) => acc + cur, 0) / scores.length
  return { 
    name: "avg_keyword_hit", 
    value: avg, 
    comment: `平均命中 ${avg.toFixed(2)}` 
  }
}

async function main() {
  const langfuse = new LangfuseClient()
  // await ensureDataset(langfuse)
  const dataset = await langfuse.dataset.get(DATASET_NAME)
  const result = await dataset.runExperiment({
    name: "Deep Agents Tool Eval2",
    description: "天气查询 + 计算器工具调用评测",
    runName: `run-${new Date().toISOString().replace(/[:.]/g, "-")}`,
    task: runAgentTask, // 评测任务，用于调用agent
    // 评测指标 评估器 每个用例跑完后的评估
    evaluators: [keywordHitEvaluator, nonEmptyEvaluator],
    // 运行评估器
    // 所有用例跑完后的综合评估
    runEvaluators: [averageKeywordHit],
    // 并发数
    maxConcurrency: 1,
    metadata: {
      model: process.env.MODEL_NAME,
      app: "langfuse-test",
    }
  })

  console.log(await result.format())
  await langfuse.flush()
  console.log("评测完成")
}

main()
 .catch(console.error)
 .finally(() => shutdownTracing())
