package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"time"

	"github.com/joho/godotenv"
)

// http 请求 -> tecent -> jev api -> 结果 -> go one
// http body 底层本身就是字节流 buffer

// noul 的默认判定阈值（请求里带上，响应不一定回显）
const defaultThreshold = 0.5

type Req struct {
	// json 序列化/反序列化 这个字段 key 叫做 model
	Model string `json:"model"`
	// 状态描述
	State     string                 `json:"state"`
	Questions map[string]QuestionDef `json:"questions"`
}

type QuestionDef struct {
	Type         string `json:"type"`
	Instructions string `json:"instructions"`
	// choice / score 用：选项定义或档位描述
	Criteria interface{} `json:"criteria,omitempty"`
	// noul 专用：概率阈值，noul >= threshold 时判为 true
	Threshold float64 `json:"threshold,omitempty"`
}

// ===== 响应结构 =====
type Resp struct {
	Model   string            `json:"model"`
	Answers map[string]Answer `json:"answers"`
	Usage   Usage             `json:"usage"`
}

type Answer struct {
	Type string `json:"type"`

	// choice
	Choice string `json:"choice,omitempty"`

	// score：加权平均分
	Score float64 `json:"score,omitempty"`

	// noul：概率 + 判定结果
	Noul      float64 `json:"noul,omitempty"`
	Decision  *bool   `json:"decision,omitempty"` // 指针：区分“没返回”和“返回 false”
	Threshold float64 `json:"threshold,omitempty"`

	Confidence    float64            `json:"confidence,omitempty"`
	Probabilities map[string]float64 `json:"probabilities,omitempty"`
	Legend        map[string]string  `json:"legend,omitempty"`
}

type Usage struct {
	InputTokens  int `json:"input_tokens"`
	OutputTokens int `json:"output_tokens"`
}

func main() {
	// 当前进程的环境变量，从 .env 文件加载到内存中
	err := godotenv.Load()
	// `nil` 是 Go 的 空值 ，表示“这个变量没有指向任何东西”
	if err != nil {
		fmt.Printf("加载环境变量失败: %v\n", err)
		return
	}
	// 从环境变量中获取 API Key 和 Base URL
	token := os.Getenv("EDGEONE_API_KEY")
	apiURL := os.Getenv("EDGEONE_BASE_URL")

	if token == "" || apiURL == "" {
		fmt.Println("EDGEONE_API_KEY 或 EDGEONE_BASE_URL 环境变量未设置")
		return
	}

	reqBody := Req{
		Model: "@makers/jev",
		State: "Hi, I have been trying to connect my Stripe account for 3 days and the integration keeps failing. I am losing sales. Please help ASA.",
		Questions: map[string]QuestionDef{
			// 部门
			"department": {
				Type:         "choice",
				Instructions: "Which team should handle this",
				Criteria: map[string]string{
					"billing":   "Payment or subscription issues",
					"technical": "Bugs or integration problems",
					"sales":     "Pricing or account questions",
				},
			},
			// 情绪
			"frustration": {
				Type:         "score",
				Instructions: "How frustrated are you with this issue?",
				Criteria: []string{
					"Calm, just stating facts",
					"Frustrated but civil",
					"Very angry, strong language",
				},
			},
			// 是否紧急
			"is_urgent": {
				Type:         "noul",
				Instructions: "The message conveys urgency or time-sensitivity",
				Threshold:    defaultThreshold,
			},
		},
	}

	// 序列化 reqBody 到 JSON 字符串
	jsonData, err := json.MarshalIndent(reqBody, "", "  ")
	if err != nil {
		fmt.Printf("序列化 JSON 失败: %v\n", err)
		return
	}
	fmt.Println("==== Request Body ===")
	fmt.Println(string(jsonData))
	// 将我们请求的字节包成可读流给 model 送过去
	req, err := http.NewRequest(http.MethodPost, apiURL, bytes.NewBuffer(jsonData))
	if err != nil {
		fmt.Printf("创建请求失败: %v\n", err)
		return
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{
		Timeout: 30 * time.Second,
	}

	resp, err := client.Do(req)
	if err != nil {
		fmt.Printf("发送请求失败: %v\n", err)
		return
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		fmt.Printf("读取响应体失败: %v\n", err)
		return
	}
	fmt.Printf("=== Response Status %s ===\n", resp.Status)

	// 非 2xx 直接打印原始错误体，便于排查协议问题
	if resp.StatusCode != http.StatusOK {
		fmt.Print(string(respBody))
		return
	}

	// 反序列化成 struct
	var out Resp
	if err := json.Unmarshal(respBody, &out); err != nil {
		fmt.Printf("解析响应失败: %v\n原始响应: %s\n", err, string(respBody))
		return
	}

	fmt.Printf("model: %s\n", out.Model)
	for _, name := range sortedKeys(out.Answers) {
		a := out.Answers[name]
		switch a.Type {
		case "choice":
			fmt.Printf("%-12s choice=%-10s confidence=%.2f\n", name, a.Choice, a.Confidence)
		case "score":
			fmt.Printf("%-12s score=%.2f confidence=%.2f\n", name, a.Score, a.Confidence)
		case "noul":
			// EdgeOne 的 Jev 1.14 只回概率，不回 threshold/decision，这里自己判
			threshold := defaultThreshold
			if a.Threshold > 0 {
				threshold = a.Threshold
			}
			decision := a.Noul >= threshold
			if a.Decision != nil {
				decision = *a.Decision
			}
			fmt.Printf("%-12s noul=%.2f threshold=%.2f decision=%v\n", name, a.Noul, threshold, decision)
		default:
			fmt.Printf("%-12s type=%s\n", name, a.Type)
		}
	}
	fmt.Printf("usage: input=%d output=%d\n", out.Usage.InputTokens, out.Usage.OutputTokens)
}

// 让输出顺序稳定（Go 的 map 遍历顺序是随机的）
func sortedKeys(m map[string]Answer) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
