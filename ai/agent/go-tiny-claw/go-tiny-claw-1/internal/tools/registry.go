package tools

import (
	"context"

	"github.com/DRB-code-ing/go-tiny-claw-1/internal/schema"
)

// 工具注册与分发
type Registry interface {
	GetAvailableTools() []schema.ToolDefinition
	// 实际执行模型请求的工具，并返回结果
	Execute(ctx context.Context, toolCall schema.ToolCalls) (*schema.ToolResult, error)
}
