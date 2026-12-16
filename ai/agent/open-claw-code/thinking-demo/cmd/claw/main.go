package main

import (
	"context"
	"fmt"
	"os"

	"go-tiny-claw-thinking/internal/engine"
	"go-tiny-claw-thinking/internal/schema"
)

type mockProvider struct {
	turn int
}

func (p *mockProvider) Generate(ctx context.Context, msgs []schema.Message, tools []schema.ToolDefinition) (*schema.Message, error) {
	if len(tools) == 0 {
		return &schema.Message{
			Role:    schema.RoleAssistant,
			Content: "[推理中]目标是检查文件，我不能盲猜，我需要先调用bash 工具执行 ls 命令，看看当前目录下有什么，然后再做定夺",
		}, nil
	}
	p.turn++
	// 第一阶段，慢思考规划
	if p.turn == 1 {
		return &schema.Message{
			Role:    schema.RoleAssistant,
			Content: "我要执行我刚才计划的步骤了",
		}, nil
	}

	return &schema.Message{
		Role:    schema.RoleAssistant,
		Content: "根据工具返回的结果，我看到了main.go，任务圆满完成。",
	}, nil
}

type mockRegistry struct {
}

func (r *mockRegistry) GetAvailableTools() []schema.ToolDefinition {
	return []schema.ToolDefinition{
		{
			Name:        "bash",
			Description: "执行bash命令",
		},
	}
}

func (r *mockRegistry) Execute(ctx context.Context, toolCall schema.ToolCall) (*schema.ToolResult, error) {
	return &schema.ToolResult{
		ToolCallID: toolCall.ID,
		Output:     "-rw-r-r-- 1 user group  234 Oct 24 10:00 main.go\n",
		IsError:    false,
	}, nil
}

func main() {
	fmt.Println("欢迎来到go-tiny-claw-thinking 引擎启动序列")
	workDir, _ := os.Getwd() // 获取当前工作目录
	// & 取地址符，将结构体实例的地址赋值给指针变量p
	p := &mockProvider{}
	r := &mockRegistry{}

	eng := engine.NewAgentEngine(p, r, workDir, true)
	// 刚开始，空白的上下文 context.Background()
	err := eng.Run(context.Background(), "帮我检查当前目录下有什么文件")
	if err != nil {
		fmt.Printf("引擎运行失败: %v\n", err)
	}
}
