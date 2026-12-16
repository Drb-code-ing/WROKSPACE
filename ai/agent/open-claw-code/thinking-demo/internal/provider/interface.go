// 抽象llm 去哪里调用大模型
package provider

import (
	"context"

	"go-tiny-claw-thinking/internal/schema"
)

// 提供模型接口 llm executor
type LLMProvider interface {
	Generate(
		ctx context.Context,
		messages []schema.Message,
		availableTools []schema.ToolDefinition) (*schema.Message, error)
}
