<div align="center">
  <img src="console/icon-192.png" width="72" height="72" alt="">
  <h1>Veyra</h1>
  <p><strong>面向 AI Agent 的 Responses 传输控制面</strong></p>
  <p>查看每轮请求走了哪条路径、为什么回退，以及何时可以安全续传。</p>

  [![CI](https://github.com/Ccat-Q/Veyra/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Ccat-Q/Veyra/actions/workflows/ci.yml)
  [![Node.js 24](https://img.shields.io/badge/Node.js-24-23654d)](https://nodejs.org/)
  [![Apache 2.0](https://img.shields.io/badge/License-Apache--2.0-495365)](LICENSE)

  [本地演示](#本地演示) · [接入独立桥](docs/standalone.md) · [控制台](docs/console.md) · [架构](docs/architecture.md) · [路线图](docs/roadmap.md)
</div>

![Veyra 离线控制台：三轮请求、一次增量续传和一次全量回退](docs/images/transport.png)

*本地演示的真实浏览器截图。上游为模拟服务，耗时不代表线上性能。*

## 直接打开离线日志

**已有控制台**：从 Native 或 Magpie 侧栏选择「离线日志」，拖入 JSONL。查看结束后点「返回 Native」或「返回 Magpie」。

**没有服务器**：从侧栏点「下载离线版」，或在 [main 的成功构建](https://github.com/Ccat-Q/Veyra/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess) 中下载 `veyra-tools-…`。解压后用 Chrome 打开 `veyra-offline.html`，拖入附带的 `demo.jsonl`。这台电脑不需要安装 Node.js。真实日志由你自己选择，不会被打进查看器或上传。

## 本地演示

有 **Node.js 24** 就能运行。不需要 API Key、Magpie 或 `npm install`。

```sh
git clone https://github.com/Ccat-Q/Veyra.git
cd Veyra
node demo.cjs --jsonl > demo.jsonl
```

用 Chrome 打开本地仓库中的 `viewer/index.html`，拖入 `demo.jsonl`。需要单独携带时运行 `node offline.cjs > veyra-offline.html`。也可以直接在终端运行 `node demo.cjs --jsonl | node inspect.cjs`。

| 同一任务的三轮请求 | 实际传输 | 如何判断 |
| :--- | :--- | :--- |
| 第一轮 · 建立上下文 | WebSocket · Full | 没有可复用的上游状态，发送完整输入 |
| 第二轮 · 继续对话 | WebSocket · Delta | 历史前缀和工具调用映射通过校验，只发送新增部分 |
| 第三轮 · 旧状态失效 | SSE · Full | 上游明确拒绝旧 ID，改发完整输入 |

展开 **任务分支** 能看到三轮，展开 **增量片段** 只能看到前两轮。前者由客户端登记，后者要有可验证的传输关系。这一区别能帮你判断：任务还在继续，传输上下文却已经断了。

> **安全边界**　连接中断不等于请求没有执行。如果上游是否已执行无法确认，Veyra 不会盲目重放。详见[传输与安全设计](docs/architecture.md)。

## TypeScript SDK · v0.5.0-dev

```sh
node demo.cjs --sdk       # 经临时回环桥
node demo.cjs --embedded  # 在 Agent 进程内运行，不监听端口
node demo.cjs --checkpoint > demo-handoff.json  # 生成可在控制台审阅的交接包
```

三个示例都使用同一组模拟请求。已有独立桥时用 `createVeyra`，需要在 Agent 进程内直接连接上游时用 `createEmbeddedVeyra`。后者支持本地任务登记、读取最近记录和关闭连接池。当前提供源码和本地安装包预览，尚未发布到 npm。

[接入示例与终态处理](docs/sdk.md) · [任务、分支和重试](docs/sdk.md#任务分支和重试) · [查看控制台版本](docs/console.md#关于与版本)

### 在空项目中试用 SDK

解压 `veyra-tools-…` 后，在解压目录执行以下命令。SDK 是本地预览包，尚未发布到 npm；请使用明确的本地路径。示例模拟上游和工具结果，不需要供应商密钥。

```sh
npm install --offline --ignore-scripts --no-audit --no-fund ./veyra-0.5.0-dev.tgz
node agent-consumer.mjs
```

只连接现有桥时，从 `veyra/client` 导入 `createVeyra`。要在 Agent 进程内运行引擎，从 `veyra/embedded` 导入 `createEmbeddedVeyra`。两个入口均提供 TypeScript 声明。[查看示例源码](examples/agent-consumer.mjs)

## 接入自己的客户端

```sh
node standalone.cjs examples/veyra.json --check
node standalone.cjs examples/veyra.json
```

示例启动后，打开 [Native 控制台](http://127.0.0.1:19085/)。首次列表为空是正常的，本地演示运行在独立进程中。示例上游是占位地址，**不能用来推理**。按[独立桥指南](docs/standalone.md)配置真实上游和模型，再将客户端的 Responses 请求指向 `http://127.0.0.1:19082/v1/responses`。

```text
Agent 或已有网关  →  Veyra  →  上游 Responses API
                     │         WebSocket 或 HTTPS
                     ├─ 实时事件 → Native 只读控制台
                     └─ 本地日志 → JSONL 离线查看
```

Veyra 负责传输选择、续传校验和诊断。鉴权、协议转换、租户管理和计费结算留给现有系统。独立桥与控制台均建议只绑定回环地址。

## 一套控制台，三种数据来源

| 你想做什么 | 从哪里开始 | 权限边界 |
| :--- | :--- | :--- |
| 排查已有请求、审阅交接包 | [JSONL 离线入口](docs/console.md#离线检查一次回退) | 浏览器本地读取，不上传 |
| 看实时请求、耗时和分支历史 | [Native 独立桥](docs/standalone.md) | 只读，SQLite 历史可选 |
| 查看网关用量、管理路由和提供商 | [Magpie 适配器](docs/deployment.md) | 复用登录，可限制为 `observe` |

三个入口共用中英文、明暗主题和移动导航。只有在线入口提供安装清单。不同来源各自保存数据，切换界面不会授予额外权限。

<details>
<summary><strong>查看 Magpie 运维与提供商界面</strong>（模拟数据）</summary>

![Magpie 适配器的请求与用量概览](docs/images/overview.png)

提供商档案独立保存，可从 Magpie 或 JSON 预览导入。导入不复制原始密钥，也不会自动改变桥的上游。端点变更需要部署管理员批准[配置快照](docs/providers.md)。

![独立提供商档案与导入入口](docs/images/providers.png)

</details>

## 长任务与交接

- **确认归属**：[本地任务登记](docs/tasks.md)使用一次性票据区分任务与分支，不根据相邻请求猜测身份。
- **定位异常**：跟踪输入增长、缓存下降、连续全量请求、重复工具调用和预算。提示只提供证据，不会自动切换模型或取消任务。
- **人工移交**：[导出 Markdown 或 JSON](docs/handoff.md)，核对已验证结果、未完成事项和风险。导入 JSON 只供审阅，不会执行其中的指令。

## 工程与验证

[接入验收](docs/acceptance.md) · [测试说明](docs/testing.md) · [运维手册](docs/operations.md) · [提供商配置](docs/providers.md) · [开发计划](docs/roadmap.md)

```sh
node --test *-test.cjs
python3 -I -B ops-test.py
python3 -B data-test.py
```

当前为开发预览。路线图里的版本号是开发里程碑。第二个独立真实上游、非作者首次安装和真实跨客户端任务交接仍待验证。请勿在 Issue 或提交中附带密钥、真实请求正文或未经脱敏的归档。

[Apache License 2.0](LICENSE) · Copyright 2026 Ccat_Q
