package schema

import "encoding/json"

// 统一的消息与工具调用类型定义
// 在Harness 中，各个组件（大模型、工具、主循环）之间传递数据就是上下文
// 由于市面上不同大模型，api 格式有差别，定义一套属于go-tiny-claw的标准数据结构
// 统一的消息与工具调用类型定义

type Role string

const (
	RoleSystem    Role = "system"
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
)

// 单条消息结构体
type Message struct {
	Role       Role        `json:"role"`
	Content    string      `json:"content"`
	ToolCalls  []ToolCalls `json:"tool_calls"`
	ToolCallID string      `json:"tool_call_id"`
}

type ToolCalls struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// 存放json 参数，RawMessage 类型，方便后续延迟解析
	Arguments json.RawMessage `json:"arguments"`
}

type ToolResult struct {
	ToolCallID string `json:"tool_call_id"`
	Output     string `json:"output"`
	// 是否失败
	IsError bool `json:"is_error"`
}

type ToolDefinition struct {
	Name        string      `json:"name"`
	Description string      `json:"description"`
	InputSchema interface{} `json:"input_schema"`
}
