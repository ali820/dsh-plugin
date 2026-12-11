# dsh-go-usage-insights

在 **dsh-go 手机 App** 的输入框「＋」面板里看模型套餐用量：Kimi Code 与 OpenCode Go 的 5 小时 / 本周 / 本月剩余，以及 OpenCode Go 每个模型的本月额度与折算剩余。

A dsh-go native plugin that adds one **Usage** entry to the composer's “+” panel and shows Kimi Code and OpenCode Go quota meters, including per-model projections for OpenCode Go.

## 功能

- **一个入口**：输入框「＋」→「用量」，点开即出数据，不需要二次点击。
- **Kimi Code**：5 小时、本周、本月三档剩余百分比与重置倒计时。
- **OpenCode Go**：三档剩余；下方按模型列出本月额度与折算剩余（剩余多的在前）。
- 每 60 秒自动更新，可手动刷新；某个渠道读取失败时保留上次数据并标注。

## 安装

在运行 dsh-go 引擎的主机上安装（本机引擎或你连接的电脑主机）：

```sh
dsh plugin --profile web add dsh-go-usage-insights
```

从本地目录安装（开发或未发布时）：

```sh
dsh plugin --profile web add /path/to/dsh-go-usage-insights
```

安装后到 App 的「引擎」页重启一次引擎。

## 凭据

插件**不包含任何密钥**，只在当前主机上按顺序读取：

| 渠道 | 环境变量 | 凭据文件 |
|---|---|---|
| Kimi Code | `CUSTOM_KIMI_API_KEY`、`KIMI_API_KEY` | `$DSH_HOME/.credentials.yaml` |
| OpenCode Go | `CUSTOM_OPENCODE_API_KEY`、`OPENCODE_API_KEY` | `$DSH_HOME/.credentials.yaml` |

通常不用手动配置：在 App 的「设置 › 模型」里登录 Kimi Code、或添加 OpenCode Go 渠道后，密钥就在上面这些位置。

只请求官方地址：

- Kimi Code：`https://api.kimi.com/coding/v1/usages`
- OpenCode Go：`https://opencode.ai/inference/go/v1/usage`、`/models`

请求前会校验 HTTPS 与官方域名，不会把密钥发给其他主机；密钥不写入日志、不进入界面。

## 可选配置

| 环境变量 | 作用 | 默认 |
|---|---|---|
| `OPENCODE_GO_PLAN` | OpenCode 额度档位：`go`、`go-plus`、`go-teams` | `go` |
| `DSH_HOME` | DSH 家目录（用于查找凭据文件） | `~/.dsh` |

## 数据说明

- Kimi Code 的接口返回 `used_ratio`（0–1），插件换算成百分比显示；顶部显示**剩余**，下方说明已用量。
- OpenCode Go 的 `percent` 是**已用**比例，三档额度共享。官方不提供分模型计数器，所以「每模型剩余」是按该模型本月额度折算的金额（如果之后只用这个模型还剩多少），界面会注明。
- Go 不计额度的免费模型也会列在列表末尾，标注「免费 · 不计额度」，不会从面板里消失。

## 权限

插件只读取上述用量接口，不读写聊天内容、不改配置、不执行命令。

## 开发

```sh
node --test test/usage.test.js
node <dsh-go-plugin-kit>/bin/check.mjs . --load
```

## 许可

MIT
