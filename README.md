# oc-predictions

[![CI](https://github.com/Sn0wo2/oc-predictions/actions/workflows/ci.yml/badge.svg)](https://github.com/Sn0wo2/oc-predictions/actions/workflows/ci.yml) [![CodeQL](https://github.com/Sn0wo2/oc-predictions/actions/workflows/codeql.yml/badge.svg)](https://github.com/Sn0wo2/oc-predictions/actions/workflows/codeql.yml) [![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/Sn0wo2/oc-predictions)

> Predicts what you might type next after a reply

English · [简体中文](README.zh-CN.md)

## Install

```sh
opencode plugin add oc-predictions
```

## Try a prediction

1. Wait for the assistant to finish a reply, then run `/predict now` to preview a suggestion.
2. Close the preview and focus the empty prompt in the terminal UI. If a suggestion is available, it appears inline.
3. Press **Tab** to insert it into your draft or **Esc** to dismiss it. You can edit the draft before sending.

**Automatic predictions are off by default.** Open `/predict` and choose **Enable automatic predictions** to request a suggestion after successful turns. Each request can consume model quota. The experimental desktop integration also shows automatic suggestions in the empty composer and accepts them with **Tab**.

## Settings

Run `/predict` or choose **Predict** in the terminal command palette. **Ctrl+Alt+P** requests a suggestion directly in the terminal.

| API mode       | How the prediction is generated                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| Auto (default) | Uses Codex for the provider ID `codex` and Standard for other providers.                                   |
| Standard       | Calls OpenCode’s `generate.text` with conversation text.                                                   |
| Codex          | Streams a Responses API request using the provider’s HTTPS `baseURL` and `apiKey`.                         |
| Session        | Uses the current session model and context, which can include system instructions, files and tool results. |

In Standard and Codex modes, **Model** follows the session by default. If you select another provider, it receives text from the latest exchange only. With the same provider, **Context** defaults to **Recent** (up to four exchanges). Choose **Latest** to send just the last exchange.

**Prompt** lets you customize the prediction instructions. The built-in prompt asks the model to match your language and tone and skip uncertain suggestions. Clear the field to reset it. **Cache usage** shows input and cached token counts when available.
