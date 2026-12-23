package provider

// Generate 接口 llm api
// client
// apiKey BaseURL
// message, tools -> openai sdk 调用
// 发送请求
// 请求结果转成 schema/message|toolCall 格式
// 基于 OpenAI v3 SDK 的适配器

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"

	"github.com/DRB-code-ing/go-tiny-claw-1/internal/schema"
	"github.com/joho/godotenv"
	"github.com/openai/openai-go/v3"
	"github.com/openai/openai-go/v3/option"
	"github.com/openai/openai-go/v3/shared"
)

type OpenAIProvider struct {
	client openai.Client // OpenAI v3 客户端
	model  string        // 模型名称
}

// 构造函数 创建实例
func NewDeepSeekOpenAIProvider(model string) *OpenAIProvider {
	if err := godotenv.Load(); err != nil {
		log.Println("警告：未找到.env 文件，将使用系统环境变量")
	}
	apiKey := os.Getenv("DEEPSEEK_API_KEY")
	if apiKey == "" {
		// panic 抛出异常，导致程序退出
		panic("警告：DEEPSEEK_API_KEY 环境变量未设置")
	}

	baseURL := os.Getenv("DEEPSEEK_BASE_URL")
	if baseURL == "" {
		baseURL = "https://api.deepseek.com/v1"
	}

	return &OpenAIProvider{
		client: openai.NewClient(
			option.WithAPIKey(apiKey),
			option.WithBaseURL(baseURL),
		),
		model: model,
	}
}

// 方法接受者
func (p *OpenAIProvider) Generate(ctx context.Context, msgs []schema.Message, tools []schema.ToolDefinition) (*schema.Message, error) {
	// msgs -> openai 格式的msgs
	var openaiMsgs []openai.ChatCompletionMessageParamUnion

	// 组装 openai 格式的msgs
	for _, msg := range msgs {
		switch msg.Role {
		case schema.RoleSystem:
			openaiMsgs = append(openaiMsgs, openai.SystemMessage(
				msg.Content,
			))

		case schema.RoleUser:
			// 普通用户消息
			// 工具调用
			if msg.ToolCallID != "" {
				openaiMsgs = append(openaiMsgs, openai.ToolMessage(
					msg.ToolCallID,
					msg.Content,
				))
			} else {
				openaiMsgs = append(openaiMsgs, openai.UserMessage(
					msg.Content,
				))
			}

		case schema.RoleAssistant:
			// Assistant 对话消息慢慢来组装
			astParam := openai.ChatCompletionAssistantMessageParam{}
			// 文本大模型OfString，多模态OfArrayOfContentParts（先不考虑）
			if msg.Content != "" {
				astParam.Content = openai.ChatCompletionAssistantMessageParamContentUnion{
					OfString: openai.String(msg.Content),
				}
			}

			if len(msg.ToolCalls) > 0 {
				var toolCalls []openai.ChatCompletionMessageToolCallUnionParam
				for _, tc := range msg.ToolCalls {
					toolCalls = append(toolCalls, openai.ChatCompletionMessageToolCallUnionParam{
						OfFunction: &openai.ChatCompletionMessageFunctionToolCallParam{
							ID:   tc.ID,
							Type: "function",
							Function: openai.ChatCompletionMessageFunctionToolCallFunctionParam{
								Name:      tc.Name,
								Arguments: string(tc.Arguments),
							},
						},
					})
				}
				astParam.ToolCalls = toolCalls
			}

			openaiMsgs = append(openaiMsgs, openai.ChatCompletionMessageParamUnion{
				OfAssistant: &astParam,
			})
		}
	}

	// tools 带上
	var openaiTools []openai.ChatCompletionToolUnionParam
	for _, tool := range tools {
		// 工具定义
		var params shared.FunctionParameters
		// 工具参数
		if m, ok := tool.InputSchema.(map[string]interface{}); ok {
			// 把符合JSON schema 的map 转换成 OpenAI SDK 要求的函数参数类型
			params = shared.FunctionParameters(m)
		} else {
			b, _ := json.Marshal(tool.InputSchema) // 序列化
			_ = json.Unmarshal(b, &params)         // 反序列化
		}

		openaiTools = append(openaiTools, openai.ChatCompletionFunctionTool(
			shared.FunctionDefinitionParam{
				Name:        tool.Name,
				Description: openai.String(tool.Description),
				Parameters:  params,
			},
		))
	}

	// 完整params 上下文参数构建
	params := openai.ChatCompletionNewParams{
		Model:    p.model,
		Messages: openaiMsgs,
	}

	if len(openaiTools) > 0 {
		params.Tools = openaiTools
	}

	// 具体llm 调用
	resp, err := p.client.Chat.Completions.New(ctx, params)
	if err != nil {
		return nil, fmt.Errorf("调用 OpenAI 模型失败: %w", err)
	}

	if len(resp.Choices) == 0 {
		return nil, fmt.Errorf("OpenAI 模型返回空响应")
	}

	choice := resp.Choices[0].Message

	resultMsg := &schema.Message{
		Role:    schema.RoleAssistant,
		Content: choice.Content,
	}

	// 处理返回结果的工具调用
	for _, tc := range choice.ToolCalls {
		if tc.Type == "function" {
			resultMsg.ToolCalls = append(resultMsg.ToolCalls, schema.ToolCall{
				ID:        tc.ID,
				Name:      tc.Function.Name,
				Arguments: []byte(tc.Function.Arguments),
			})
		}
	}

	return resultMsg, nil
}
