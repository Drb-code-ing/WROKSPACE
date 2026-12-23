# 从0构建 Agent Harness
- Harness 的本质是什么？
##  场景
一个普通的上午，戴在尝试用大模型写一个具备代码审查能力的AI Agent。
langchain/langgraph/deepagents (ai 开发框架) 开发。

戴总开发的工作流，变成了一场在黑盒与报错之间不断妥协的“补丁探戈”

1. 开发Agent 读取一个3000 行的日志文件，大模型API 冰冷的抛出
   400 Token limit exceeded
2. Agent 在尝试修复一个编译错误时，陷入死胡同。
3. 赋予它执行本地shell 的权限。 rm -rf ./* 高危操作

## 从“盲目调包”到“黑盒失控”
我们离真实的生产力有多远？
从大语言模型API 22年底开放以来，默认了“调包”的开发方式
一层又一层的上层抽象，用几十行代码跑起一个看似无所不能的Demo

基于框架拼凑出来的Agent 如果想要投入到长周期的真实环境中？不可用。

迈向真正工业级AI Agent，它需要解决哪些问题？

1. 上下文失控：我们盲目的给模型塞入几十个工具描述，却不知道大模型的注意力会被执行冗长的系统设定严重稀释，导致降智和幻觉
2. 状态失控：传统的框架(langchain)在内存中维护着及其复杂的隐式状态机(nestjs)。
一旦轮数过多，模型就会像得“健忘症”，一旦遇到顽固报错，模型就会陷入死循环，而由于状态被封装在黑盒中，人类根本无法中途介入干预。
3. 边界失控：我们希望Agent 拥有改变物理世界的能力（执行代码、修改文件、具生智能），又缺乏底层的物理拦截机制。

这些”摩擦力“的存在，让我们意识到单纯堆砌Prompt 或者调用更高层的应用框架是无法构建出工业级的Agent。

真正的解法是什么？

### 认知重塑：框架正在崩塌，Harness(驾驭工程)正在崛起

AI Agent 演进的一条底层暗线。
demo (langchain) -> 叠加(langgraph) -> deepagents多Agent协同 -> Harness

剖析当今世界最顶级的原生 coding agent (cc、codex)，备受关注的OpenClaw，研究源码。

The framework layer is Collapsing into the Harness.
传统的应用框架正在加速崩塌，并逐渐融入底层的驱动工程中。

在早期，llm 逻辑推理能力弱，我们需要厚重的framework 去做意图识别，路由分发。
框架扮演的是一个“事无巨细的微管家”。今天，面对GPT Astra, claude Fable，
及其聪明的模型，原生具备了顶级的规划(planing)和工具调用(Function Calling)，微管家反而成为阻碍

我们需要的不再是教模型怎么想抽象层，而是**一个为模型提供健壮物理躯体和生存环境的底层引擎**。
这就是Harness(驾驭工程)。

用计算机体系结构来做一个类比：

## Harness 本质是什么？
为大模型写一个微型操作系统(OS)
在这个os里，llm 是cpu，上下文窗口是RAM(内存)，各种本地操作是外设(硬件)
Harness 不干涉CPU 的计算，但它必须及其严格的管理内存内存回收(上下文压缩)，调度硬件接口(工具集)，
并随时准备触发系统中断

llm 决定了智力的上限，而Harness 决定了这套智力在现实世界中能发挥几层。

## 我们将做什么？

像写操作系统一样，复刻OpenClaw(pi)、codex 的底层Harness。
并尝试构建一个基于Harness 的Agent。

## OpenClaw Harness 的设计哲学

1. 极简的工作法则 当别人都在疯狂集成几十个API 的MCP、skill...
   OpenClaw 坚信大模型本身足够聪明，只暴露四个基本的工具 Read、Write、Edit、Bash。
   减少从工具层面带来的上下文膨胀
2. 状态外部化(Externalize State)。这是openclaw 的神来之笔。它完全抛弃了在代码内存中维护复杂的
   状态机(langgraph state)。相反，它强制Agent 将数据写在工作区的markdown 文件中，比如宏大的规划写在Plan.md 中，将微观的进度写在Todo.md 中。记忆不再是黑盒，而是人类随时可以打开、阅读并修改的纯文本。实现真正的“零成本人机协同”。
3. YOLO 哲学与防御纵深。
   在本地开发环境，它奉行YOLO(You Only Live Once 全权新任)，让Agent 自由狂奔。
   它又在底层埋下坚固的安全中间件，用于部署到远端服务器时，瞬间挂起高危命令，等待人类审批放行。

这套化繁为简的Harness 哲学，正是我们在AI 时代最需要的工程智慧。

## 重新定位：新范式下开发者角色跃迁

从Framework 到 Harness 的演进，不仅是一次技术架构的升级，更是一次关于工程师自我价值重塑的严肃命题

当AI 拥有了强大的原生推理和行动能力，我们的角色从一个“调包侠”或“Prompt 裱糊匠”，蜕变成整个AI 物理法则的设计者与驾驭者。

更多时间思考：
- 如何设计一个像os GC(垃圾回收) 一样的算法，在不丢失模型意图的前提下，榨干最后一点Token 空间。
- 如何在底层构建一个安全防线，让大模型在执行rm -rf 被精准拦截。
- 如何为引擎建立科学的链路追踪(Tracing) 和自动化度量(Benchmark) 用数据证明你的Agent 真的变聪明了。

我们不再是黑盒框架的使用者，而是成为了构建AI 世界秩序的**系统架构师**

## Agent Harness 引擎设计
使用go 语言，吸收OpenClaw 的架构设计哲学，从零开始写出一个轻量、极简但五脏俱全的工业级Agent Harness 引擎。

### Agent Loop
- 架构

不在把开发Agent 当做是调用大模型API 的填空题，而是把它当做是为大模型(CPU) 编写一个微型操作系(Harness 驾驭工程)。我们确立了go-tiny-claw 的四层架构，搭建了基础的目录骨架和启动占位符。

## Harness 系统的心脏起搏器 Main Loop
所有顶级的Agent 引擎，无论是 claude code, codex, openclaw，表面看起来像魔法一样能在你的本地项目里来回穿梭，但在代码的底层，跑着一个及其朴素、但及其强健的无限循环。

这个循环 ReAct(Reason + Act) observation  Agent Loop 或Main Loop。

## 解密MainLoop 与 ReAct 范式
传统的软件开发中，程序的执行是确定且顺序的，程序会严格按路径执行。
llm 面对的一个**开放的、动态的、需要不断探索的环境**
当它拿到一个宏大的任务时 （找出项目中计算错误的原因并修复），
当它不可能像传统的问答机器人助手那样，在一次API 调用中就吐出最终的完美代码。

- 纯推理模式（Chain of Thought, COT）
  通过在Prompt 中加入“let's think step by step”，强迫模型把思考过程写出来。
  但致命缺陷是它无法与外部世界交互，如果代码库更新了，或者报错信息变了，模型依然在用过时的、
  基于训练数据的“幻觉”在推理。

- 纯行动模式（Action Only）
  直接给模型一堆工具（Tools），直接让它预测下一个要执行的动作。
  这种模式下，模型缺乏深度的状态跟踪和自我反思，像一个横冲直撞的莽夫，很容易迷茫。

- ReAct 智能体觉醒时刻
  22年10  Shunyu Yao  论文 2023 年发表
  将 思考 
  Reasoning/Thought
  分析当前的线索，规划下一步的意图。

  Acting
  向外部环境发出指令
  在一个循环中交织出来。

  观察 Observation
  更新模型的状态，为下一次循环做准备。

  在驾驭工程中，我们抽象了一个底层for 循环

大模型返回的结果中包含“工具调用请求” Loop 就一直循环下去
1. Turn 轮次
   每一次从“组装Prompt” 到 “追加观察结果”

   - 极度的纯粹，没有预设分支
     循环中没有业务逻辑，全凭模型决定走向。
   - 不设硬性的最大步骤限制
     依赖后续 Context Compaction 内存压缩 和 System Reminders(系统级防死循环干预)
   - 上下文Context 是唯一记忆载体
     记录每一次的思考、动作和观察结果

结构 ReAct 模型
思考(Reasoning) -> 动作(Acting) -> 观察(Observation)
无限循环 纯文本，任务结束

定义了统一血液 schema
确定了物理边界 WorkDir

## 大脑接入：抽象Provider 接口，适配Claude 与 OpenAI 兼容大模型
- loop  agent loop  要和具体的llm 模型解耦，可以替换为其他大模型
- openai sdk
  deepseek url
- claude sdk
  工具调用，消息返回等有一些差异
  toolCall

  翻译官 schema/message|toolCall 翻译成 openai/claude 要求的格式消息
  再把openai/claude 返回的消息翻译成 schema/message|toolCall 格式