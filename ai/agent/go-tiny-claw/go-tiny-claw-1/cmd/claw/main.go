package main

import (
	"context"
	"fmt"
	"os"
)

type mockProvider struct {
	turn int // 当前轮次
}

// p *mockProvider 声明Generate方法绑定到mockProvider结构体实例上
func (p *mockProvider) Generate(ctx context.Context, msgs []schema.Message, tools []schema.ToolDefinition) (*schema.Message, error) {
	return nil, nil
}

func main() {
	fmt.Println("欢迎来到go-tiny-claw 引擎启动序列")
	workDir, _ := os.Getwd() // 获取当前工作目录
	// & 取地址符，将结构体实例的地址赋值给指针变量p
	p := &mockProvider{}

	// TODO 1: 初始化模型 Provider(大脑)
	// TODO 2: 初始化Tool Registry(手脚)
	// TODO 3: 初始化上下文管理器(内存)
	// TODO 4: 组装并启动核心Engine(操作系统心脏)
}
