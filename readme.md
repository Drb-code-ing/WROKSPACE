# AI 全栈开发笔记与实验

这是我的全栈学习仓库，收录了一个企业知识库原型，以及检索、工具调用和消息队列等独立实验。

[企业知识库](./ai/agent/knowledge/) · [Agent 实验](./ai/agent/) · [前端](./fe/) · [后端](./backend/) · [算法](./algorithm/) · [技术文章](./blogs/)

## Knowledge Hub：一份 PDF 如何变成可检索的片段？

在这个企业知识库原型中，**上传和发布是两件事**。上传时先解析文件、保存草稿；审核通过后，后台才收到构建索引的任务。

| 阶段 | 处理方式 | 源码 |
| :--- | :--- | :--- |
| 解析文件 | PDF、图片和 Office 文档交给 MinerU，Markdown 和纯文本在本地读取。 | [格式分流](./ai/agent/knowledge/backend/src/document/parser/file-parser.service.ts) |
| 保存草稿 | PostgreSQL 存元数据，MongoDB 存正文。启用 RustFS 时，另存一份原件。 | [文档服务](./ai/agent/knowledge/backend/src/document/document.service.ts) |
| 审核发布 | 审核通过后，按文档 ID 向 RabbitMQ 发送重建索引的消息。 | [审核](./ai/agent/knowledge/backend/src/document/document-review-services.ts) · [消息发布](./ai/agent/knowledge/backend/src/mq/document.pipeline.publisher.ts) |
| 构建索引 | 消费者按 ID 加载正文，分块、批量生成向量，再把片段和向量一起写入 Elasticsearch。 | [任务编排](./ai/agent/knowledge/backend/src/pipeline/pipeline.orchestrator.ts) · [索引写入](./ai/agent/knowledge/backend/src/pipeline/vector-index.service.ts) |

当前的 [队列消费者](./ai/agent/knowledge/backend/src/mq/document.pipeline.consumer.ts) 已接入 RAG 索引任务。独立的全文索引和知识图谱消费者尚未实现。

**设计笔记**：[角色与权限如何计算](./ai/agent/knowledge/blog-rbac-design.md) · [文档解析和存储](./ai/agent/knowledge/blog-document-pipeline.md) · [PostgreSQL 与 MongoDB 的分工](./ai/agent/knowledge/storage-responsibilities.md)

## Agent 与后端实验

- **[DeepAgents 调研助手](./ai/agent/deepagents/deep-research-assistant/src/agent.mjs)**：主 Agent 拆分研究主题，把资料查找、数据分析和草稿审阅交给不同的子 Agent。
- **[混合检索](./ai/agent/agentic_rag/advanced-rag/src/rag/hybrid-retrieval.mjs)**：用 LangGraph 组织 Elasticsearch 关键词检索与 Milvus 向量检索，合并候选文档后再重排。
- **[Go Tiny Claw](./ai/agent/go-tiny-claw/go-tiny-claw-1/internal/engine/loop.go)**：用一个 Go 循环串起模型调用、工具执行和结果回传，直到模型不再请求工具。
- **RabbitMQ 路由对照**：比较 [direct 按路由键投递](./ai/agent/rabbitmq-demo/src/direct/) 和 [fanout 向绑定队列广播](./ai/agent/rabbitmq-demo/src/fanout/) 的发布与订阅方式。

<details>
<summary>早期学习提纲：一人公司、前端、后端与 AI</summary>

## OPC
One Person Company(一人公司)
AI Engineering(Harness 工程)
一个AI高手全做 每一个岗位都可以AI化、虚拟化、技能化

### 角色的转变
- boss
- PM
- 设计师
- 前端
- 后端
- 测试
- 运维
- 运营和销售

## AI 能力
### AIGC

## 学习内容
### 前端
 - html 语义化标签，BEM 命名规范
 - es6 array API 正则
 - 你不知道的JavaScript
   js 的执行机制和原型链
### 后端
 - python list & dict
 - node process & esm
 - restful api 设计
### AI
 - prompt
 - AIGC 接口
     [ChatGPT Prompt Engineering for Developers](https://www.deeplearning.ai/short-courses/chatgpt-prompt-engineering-for-developers/)
 - nlp 任务

</details>
