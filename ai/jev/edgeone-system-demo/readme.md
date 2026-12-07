- 腾讯云免费jev 标准模型
  Jev 是TypeSafe AI 的旗舰模型，第一个System one 模型
  它不生成文本，而是针对一段state (待判断的内容)，并行求值一组强类型问题(questions)
  直接返回可被代码消费的结构化内容
  通过 EdgeOne Markers 内置模型统一接入，apiKey
- go 语言 jev demo
  - 项目初始化
    go mod init edgeone-system-demo