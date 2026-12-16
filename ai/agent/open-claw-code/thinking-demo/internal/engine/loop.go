package engine

import (
	"context"
	"fmt"
	"go-tiny-claw-thinking/internal/provider"
	"go-tiny-claw-thinking/internal/schema"
	"go-tiny-claw-thinking/internal/tools"
	"log"
)

type AgentEngine struct {
	provider provider.LLMProvider
	registry tools.Registry
	WorkDir  string
	// 慢思考开关
	EnableThinking bool
}

func NewAgentEngine(p provider.LLMProvider, t tools.Registry, workDir string, enableThinking bool) *AgentEngine {
	return &AgentEngine{
		provider:       p,
		registry:       t,
		WorkDir:        workDir,
		EnableThinking: enableThinking,
	}
}

func (e *AgentEngine) Run(ctx context.Context, userPrompt string) error {
	log.Printf("[Engine] 引擎启动成功，锁定工作区：%s\n", e.WorkDir)
	log.Printf("[Engine] 慢思考模式(Thining Phase):%v\n", e.EnableThinking)

	contextHistory := []schema.Message{
		{
			Role:    schema.RoleSystem,
			Content: "You are go-tiny-claw, an export coding assistant, You have full access to tools in the workspace.",
		},
		{
			Role:    schema.RoleUser,
			Content: userPrompt,
		},
	}

	turnCount := 0
	for {
		turnCount++
		log.Printf("\n====== [Turn %d] =======\n", turnCount)
		// 只获得所用工具，但是不直接组装contextHistory
		availableTools := e.registry.GetAvailableTools()
		log.Printf("[Engine] 可用工具：%v\n", availableTools)

		// 第一阶段，慢思考规划
		if e.EnableThinking {
			log.Printf("[Engine] 慢思考模式(Thining Phase) 开启")
			// llm generate 不传工具，慢思考
			thinkResp, err := e.provider.Generate(ctx, contextHistory, nil)
			if err != nil {
				return fmt.Errorf("Thinking 阶段生成失败：%w", err)
			}

			if thinkResp.Content != "" {
				fmt.Printf("[内部思考 Trace]:%s\n", thinkResp.Content)
				contextHistory = append(contextHistory, *thinkResp)
			}
		}

		// 第二阶段，行动阶段
		log.Printf("[Engine][Phase 2] 恢复工具挂载，等待模型采取行动...")
		actionResp, err := e.provider.Generate(ctx, contextHistory, availableTools)
		if err != nil {
			return fmt.Errorf("Action 阶段生成失败：%w", err)
		}

		if actionResp.Content != "" {
			fmt.Printf("[内部行动 Trace]:%s\n", actionResp.Content)
			contextHistory = append(contextHistory, *actionResp)
		}

		if len(actionResp.ToolCalls) == 0 {
			log.Printf("[Engine] 模型未调用工具，任务完成")
			break
		}

		log.Printf("[Engine] 模型请求调用 %d 个工具...\n", len(actionResp.ToolCalls))
		for _, toolCall := range actionResp.ToolCalls {
			result, err := e.registry.Execute(ctx, toolCall)
			if err != nil {
				log.Printf("[Engine] 工具调用失败: %s\n", err)
			} else {
				log.Printf("[Engine] 工具调用成功(返回 %d 字节)", len(result.Output))
			}
			// 工具调用结果作为用户输入，添加到上下文历史
			observationMsg := &schema.Message{
				Role:       schema.RoleUser,
				Content:    result.Output,
				ToolCallID: toolCall.ID,
			}
			contextHistory = append(contextHistory, *observationMsg)
		}
	}
	return nil
}
