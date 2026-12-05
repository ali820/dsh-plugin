# dsh-plugin

自己用的一些 dsh-go 原生插件。每个插件都是独立的 npm 包，放在 `plugins/<包名>/`，可以单独安装、单独发布。

## 插件

| 插件 | 说明 | 入口 |
|---|---|---|
| [dsh-go-usage-insights](plugins/dsh-go-usage-insights) | Kimi Code 与 OpenCode Go 套餐用量：5 小时 / 本周 / 本月剩余；含 OpenCode Go 分模型额度与折算剩余 | 输入框「＋」→ 用量 |

## 安装

在运行 dsh-go 引擎的主机上执行（手机本机引擎，或你连接的电脑主机）：

```sh
git clone https://github.com/ali820/dsh-plugin.git
dsh plugin --profile web add ./dsh-plugin/plugins/dsh-go-usage-insights
```

安装后到 App 的「引擎」页重启一次引擎。

已发布到 npm 的插件也可以直接按包名安装：

```sh
dsh plugin --profile web add dsh-go-usage-insights
```

## 新增插件

1. 建目录 `plugins/<npm 包名>/`，放入 `package.json`（含 `dshGo` 清单）、`cordis.patch.yml` 和 `lib/index.js`。
2. 自测：`node --test test/*.test.js`，再用 dsh-go 插件 kit 的 `check.mjs --load` 检查清单与视图。
3. 在本文的插件表里加一行。
4. 发布：`cd plugins/<包名> && npm publish --access public --registry https://registry.npmjs.org/`。

## 说明

- 这里的插件面向 **dsh-go 手机 App 的原生界面**，需要主机带 dsh-go 桥接（手机本机引擎自带；远程主机一般没有）。
- 仓库内**不含任何密钥**。插件运行时从主机的环境变量或 DSH 凭据文件读取自己的凭据，只请求对应服务商的官方接口。
- 每个插件目录下的 `README.md` 说明它自己的用法和配置。

## 许可

MIT，见 [LICENSE](LICENSE)。
