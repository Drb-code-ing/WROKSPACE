package main

import (
	"context"
	"fmt"
	"os"

	"github.com/DRB-code-ing/go-tiny-claw-1/internal/engine"
	"github.com/DRB-code-ing/go-tiny-claw-1/internal/provider"
	"github.com/DRB-code-ing/go-tiny-claw-1/internal/schema"
)

// 具体实现 模型 Provider
type mockProvider struct {
	turn int // 当前轮次
}

// p *mockProvider 声明Generate方法绑定到mockProvider结构体实例上
func (p *mockProvider) Generate(ctx context.Context, msgs []schema.Message, tools []schema.ToolDefinition) (*schema.Message, error) {
	p.turn++
	if p.turn == 1 {
		// schema.Message 模型返回的消息
		// & 取址 返回一个消息指针
		return &schema.Message{
			Role:    schema.RoleAssistant,
			Content: "让我来看看当前目录下有什么文件",
			ToolCalls: []schema.ToolCall{
				{ID: "call_123", Name: "bash", Arguments: []byte(`{"command": "ls -la"}`)},
			},
		}, nil
	}

	return &schema.Message{
		Role:    schema.RoleAssistant,
		Content: "我看到了文件列表，里面包含main.go，任务完成",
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
	fmt.Println("欢迎来到go-tiny-claw 引擎启动序列")
	workDir, _ := os.Getwd() // 获取当前工作目录
	// & 取地址符，将结构体实例的地址赋值给指针变量p
	// p := &mockProvider{}
	llmProvider := provider.NewDeepSeekOpenAIProvider("deepseek-v4.1-flash")
	r := &mockRegistry{}

	eng := engine.NewAgentEngine(llmProvider, r, workDir)
	// 刚开始，空白的上下文 context.Background()
	err := eng.Run(context.Background(), "帮我检查当前目录下有什么文件")
	if err != nil {
		fmt.Printf("引擎运行失败: %v\n", err)
	}

	// TODO 1: 初始化模型 Provider(大脑)
	// TODO 2: 初始化Tool Registry(手脚)
	// TODO 3: 初始化上下文管理器(内存)
	// TODO 4: 组装并启动核心Engine(操作系统心脏)
}
