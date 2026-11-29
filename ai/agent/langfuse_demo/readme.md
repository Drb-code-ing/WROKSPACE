# Langfuse: 开源可内网部署的Agent 全链路检测方案

LangSmith 线上服务按用量收费。如果想用免费方案，那就得用langFuse
开源，可以部署到自己的服务器。agent 框架不一定要Langchain，也可以是其他框架(pi, autogen...)。

## langSmith  Sass
langchain agent 只要配置了 .env langsmith, 自动开启 langSmith 功能
付费，数据就到了云端
agent 上线
Agent 的全链路检测，以及跑效果评估(evaluation)的实验

- tracing
  agent 原有代码基础上，加上埋点
- monitors
  性能和效果图表
- datasets 评估数据集
  用来存放测试样本，配合evaluators(评估函数) 批量跑评估，持续对比版本效果
- Experiments 实验任务
  基于数据集跑不同版本链路，对比评估指标，用来做版本A/B 测试

## langFuse Sass
- @langfuse 模块化的
  @langfuse/client 链接
  @langfuse/core 核心功能

  OpenTelemetry 集成 就是一套统一标准，用来给程序埋点，自动采集日志、指标、链路追踪数据，不管什么语言、组件都能用，方便排查服务问题。
  @langfuse/otel 集成 OpenTelemetry 标准到langfuse 中，方便在 agent 中使用。

## evaluation 评估
- 编写尽可能比较全面的评估数据集