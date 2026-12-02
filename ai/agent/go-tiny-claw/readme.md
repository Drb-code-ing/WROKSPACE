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