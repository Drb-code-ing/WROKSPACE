# 慢思考与自省：在ReAct 循环中剥离独立的Thinking 阶段
我们从学术界的ReAct 论文出发，用Go 语言手写了go-tiny-claw 的心脏 main loop
mockProvider 让一个“假的”模型在“思考-动作-观察”循环中，模拟真实场景中的智能体行为。

优化的地方
1. 多次调用工具，考虑是否可以并行化
2. Cot 思维链模式，深度思考
   Tool Use  行动  莽夫
   ReAct

大模型当得知可以使用一些工具后，会变得极其“冲动”

给它一个复杂的任务：帮我分析整个订单模块的并发逻辑，并重构它。
bash, read, edit 连其他文件都不看，瞬间就发出一个edit 工具的调用请求，去盲目修改它看到的第一个文件
大模型在面对工具时“认知陷阱”，学习顶级驾驭工程(harness engineering) 如何通过在底层架构上强制剥离一个独立的Thinking(慢思考) 阶段，让Agent 从莽夫蜕变成架构师

llm 非常聪明，codex/cc 文件夹，代码都可以处理
怎么样从工程的角度，发挥llm 的智能？强制让llm 先慢思考

## 大模型的快思考与慢思考
《思考，快与慢》

系统一(System one Model)：快思考 直觉的、本能的、自动的，2+2
系统二(System two Model)：慢思考 逻辑的、深思熟虑的、需要消耗精力的 17*24  拿出一张草稿纸，一步步推理出来

## Cot 思维链的模式 深度思考
Chain of Thought
prompt 技巧 Let's think step by step. 让我们一步步思考
相当于给大模型一张草稿纸，让它在输出最终答案之前，先把中间推理过程写出来

Agent 在工具调用(Function Call) 场景下，中间的cot 失效。
当有工具时，模型倾向于迅速采取行动，而不是深度思考

机制确定行为  独立 Cot

## 工业级Agent 循环中的 Two Stage ReAct (双阶段ReAct)