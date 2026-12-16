package engine

import (
	"context"
	"fmt"
	"log"

	"github.com/DRB-code-ing/go-tiny-claw-1/internal/provider"
	"github.com/DRB-code-ing/go-tiny-claw-1/internal/schema"
	"github.com/DRB-code-ing/go-tiny-claw-1/internal/tools"
)

// 核心引擎循环
type AgentEngine struct {
	provider provider.LLMProvider
	registry tools.Registry
	// 工作目录 明确的物理边界
	WorkDir string
}

// 模拟构造函数，初始化引擎循环
func NewAgentEngine(p provider.LLMProvider, r tools.Registry, workDir string) *AgentEngine {
	return &AgentEngine{
		provider: p,
		registry: r,
		WorkDir:  workDir,
	}
}

func (e *AgentEngine) Run(ctx context.Context, userPrompt string) error {
	log.Printf("[Engine] 引擎启动，锁定工作区 %s", e.WorkDir)
	contextHistory := []schema.Message{
		{
			Role:    schema.RoleSystem,
			Content: "You are go-tiny-claw, an expert coding assistant. You have full access in the workspace.",
		},
		{
			Role:    schema.RoleUser,
			Content: userPrompt,
		},
	}
	turnCount := 0

	for {
		turnCount++
		log.Printf("=====[Engine] 第 %d 轮对话======", turnCount)
		availableTools := e.registry.GetAvailableTools()

		log.Println("[Engine] 正在思考(Reasoning)...")
		responseMsg, err := e.provider.Generate(ctx, contextHistory, availableTools)
		if err != nil {
			return fmt.Errorf("模型生成响应失败: %w", err)
		}

		contextHistory = append(contextHistory, *responseMsg)

		if responseMsg.Content != "" {
			fmt.Printf("模型返回：%s\n", responseMsg.Content)
		}

		if len(responseMsg.ToolCalls) == 0 {
			log.Println("[Engine] 任务完成，退出循环")
			break
		}

		log.Printf("[Engine] 模型请求调用 %d 个工具...\n", len(responseMsg.ToolCalls))
		for _, toolCall := range responseMsg.ToolCalls {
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
