# oc-predictions

[![CI](https://github.com/Sn0wo2/oc-predictions/actions/workflows/ci.yml/badge.svg)](https://github.com/Sn0wo2/oc-predictions/actions/workflows/ci.yml) [![CodeQL](https://github.com/Sn0wo2/oc-predictions/actions/workflows/codeql.yml/badge.svg)](https://github.com/Sn0wo2/oc-predictions/actions/workflows/codeql.yml) [![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/Sn0wo2/oc-predictions)

> 在回复后预测你接下来可能输入的消息

[English](README.md) · 简体中文

## 安装

```sh
opencode plugin add oc-predictions
```

## 试用预测

1. 等助手回复完毕，运行 `/predict now` 预览建议。
2. 关闭预览，聚焦终端里空白的输入框。如果有建议，它会显示在输入框内。
3. 按 **Tab** 将建议插入草稿，或按 **Esc** 忽略。发送前仍可编辑草稿。

**自动预测默认关闭。** 运行 `/predict`，选择 **Enable automatic predictions**，插件就会在每轮对话成功结束后请求预测。每次请求都可能消耗模型额度。实验性的桌面端集成也会在空白输入框中显示自动预测的建议，按 **Tab** 即可采纳。

## 设置

运行 `/predict` 或在终端命令面板中选择 **Predict**。在终端按 **Ctrl+Alt+P** 可以直接请求预测。

| API 模式     | 预测方式                                                                 |
| ------------ | ------------------------------------------------------------------------ |
| Auto（默认） | 当服务商 ID 为 `codex` 时使用 Codex，其他情况使用 Standard。             |
| Standard     | 将对话文本传给 OpenCode 的 `generate.text`。                             |
| Codex        | 使用服务商的 HTTPS `baseURL` 和 `apiKey` 向 Responses API 发起流式请求。 |
| Session      | 使用当前会话的模型和上下文，其中可能包含系统指令、文件和工具结果。       |

在 Standard 和 Codex 模式下，**Model** 默认跟随当前会话。如果切换到其他服务商，插件只会向它发送最近一轮对话的文本。使用同一服务商时，**Context** 默认为 **Recent**，最多包含四轮对话。选择 **Latest** 可限制为最近一轮。

在 **Prompt** 中可以自定义预测指令。内置提示词要求模型沿用你的语言和语气，并在把握不足时放弃建议。清空输入框即可重置。若模型返回了用量数据，可在 **Cache usage** 中查看输入和缓存命中的 token 数。
