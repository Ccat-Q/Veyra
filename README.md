# Veyra

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

Veyra 是面向 AI Agent 的 Responses 传输控制面。它在已有客户端或网关与上游之间选择 WebSocket 或 HTTP，验证增量续传条件，并记录请求耗时与回退原因。不负责协议翻译、用户账户或计费结算。

## v0.1.0 开发预览：独立桥

只需 Node.js 24，不需要 Magpie、管理后台或 npm 安装。以下命令都在本机运行，不需要 API Key，不访问真实上游：

```sh
node demo.cjs
node demo.cjs --jsonl | node inspect.cjs
```

第一条命令演示完整历史、增量续传和上游明确拒绝旧 ID 后的安全回退。第二条将三轮请求汇总为协议分布和阶段耗时。见[演示与十分钟接入验收](docs/acceptance.md)。

要接入实际客户端，请先替换示例地址与模型，参阅[独立桥快速启动](docs/standalone.md)。[开发路线图](docs/roadmap.md)列出了正式发布门槛。尚未认证第二个真实上游。

## v0.3.0 开发预览：增量片段

运行 `node demo.cjs --jsonl > demo.jsonl`，在下方实时控制台或离线查看器打开文件，展开「增量片段」。前两轮组成一个片段，第三轮因上游找不到旧状态而改发全量，不再归入该片段。点击每轮可检查输入、输出、缓存读取与阶段耗时。

这是**传输续接证据**，不是完整 Agent 任务，也不是费用估算。旧版记录仍可查看。详见[数据口径](docs/standalone.md#6-增量片段与用量)。

## v0.2.0 开发预览：独立实时控制台

使用 Node 24 在项目根目录运行 `node standalone.cjs examples/veyra.json`，再打开 [本机控制台](http://127.0.0.1:19085/)。不需要 Magpie 或数据库。示例上游不提供推理，首次启动列表为空。运行 `node demo.cjs --jsonl > demo.jsonl`，选择生成的文件即可体验筛选和详情，再点「返回实时」切回当前进程。

控制台不带登录，只适合可信本机。`consolePort` 省略或设为 `0` 即关闭。请勿将控制台暴露到公网。配置及 Docker 注意事项见[独立桥快速启动](docs/standalone.md)。

### 离线只读控制台

下载源码并解压，保留 `viewer/` 内的四个文件，直接用 Chrome 打开 [viewer/index.html](viewer/index.html)。不需要服务器或 Magpie 登录。选择或拖入独立桥 JSONL，或先在根目录运行 `node demo.cjs --jsonl > demo.jsonl`。文件在浏览器中处理，清除或关闭页面即可丢弃当前视图。

顶部统计覆盖所有有效记录，列表按文件逆序显示最后 1,000 条有效请求，每页 20 条。筛选只影响列表。点击请求查看阶段耗时与回退原因。单行超过 65,536 个字符按无效记录处理。使用近期版本的 Chrome；不支持直接读取普通网关日志、完整归档或带容器前缀的内容。

## Magpie 集成模式

`VEYRA_ACCESS=observe` 可将整套面板限制为概览、实时请求和历史记录。默认 `manage` 保留管理功能。见[访问模式与权限边界](docs/deployment.md)。

现有控制台提供请求追踪、性能测试、路由和主备维护；它仍依赖 Magpie。下图不是独立桥的启动页面。

![Veyra 中文运行总览，使用模拟请求数据](docs/images/overview.png)

> 当前版本面向单机 Linux 和单管理员环境。Veyra 复用 Magpie 登录，不是独立的模型供应商或通用 API 网关。截图使用模拟数据，不代表真实性能。

## 从一次慢请求开始

1. 打开 **运行总览**，比较首字延迟 P50、请求量和完成率。趋势图支持键盘左右键查看各时间点。
2. 在 **实时请求** 中按模型、调用方和协议筛选。请求等待满 60 秒后可手动中断，系统不会因为等待时间长就自动取消。
3. 在 **请求历史** 查看脱敏、首事件、推理、首段正文与工具调用时间。仅在需要时加载脱敏归档，查看动作会被审计。
4. 在 **路由管理** 预览并提交策略变更。需要验证时，可在 **性能测试** 比较 WebSocket 和 SSE，随后在 **操作审计** 核对操作结果。

报价不发起推理。**确认运行测试会产生真实费用**。增量传输比例反映发送方式，不等于缓存命中率或账单节省比例。

## 快速验证源码

在项目根目录运行。建议 Linux、Node.js 24 和 Python 3.11+，无需安装 npm 或 pip 依赖。

```sh
node --test *-test.cjs
python3 -I -B ops-test.py
python3 -B data-test.py
```

以上测试使用合成数据和临时资源，不依赖真实网关或供应商凭据。完整的中英文浏览器测试另需 systemd 和 Chrome，见[测试说明](docs/testing.md)。直接打开静态 HTML 无法完成登录或获取数据。

## 独立提供商配置

在 **提供商** 页面手动创建档案，或从 Magpie 和 JSON 预览导入。档案独立保存，导入不复制密钥，也不改写网关配置。桥默认使用内置上游，另选端点需要部署管理员批准快照。见[配置与绑定](docs/providers.md)。

![提供商页面（模拟数据）](docs/images/providers.png)

## 使用和部署

- [部署指南](docs/deployment.md)：准备账号、环境文件、凭据与反向代理，按顺序接入现有 Magpie。
- [架构与安全边界](docs/architecture.md)：了解主备桥、增量传输、遥测关联及权限隔离。
- [运维手册](docs/operations.md)：检查服务、回滚路由、排空重启、迁移和排障。
- [测试说明](docs/testing.md)：区分离线回归、浏览器验收与已部署环境检查。

部署后，先登录 Magpie，再访问同站点的 `/veyra/`。界面默认跟随浏览器语言和系统主题，也可分别指定简体中文、English、浅色或深色。手机上从左边缘右滑打开导航。支持通过浏览器安装到桌面，运维数据不离线缓存。

## 适用范围

[长会话守护与 Session SDK 评估](docs/session-roadmap.md)是设计提案，不属于当前已交付功能。

Magpie 集成当前受管模型为 `gpt-6.1-sol`、`gpt-6.2-sol` 和 `gpt-6.3-astra`。`VEYRA_PROVIDER` 指定 Magpie 内的供应商 ID，不会更改桥连接的上游地址。接入其他上游前，需要单独验证协议、工具调用、计费和回退行为。

服务模板不是一键安装脚本。发布源码前请检查本地更改，不要提交登录信息、网关配置、数据库、请求归档或真实用户截图。

## 许可证

Veyra 采用 [Apache License 2.0](LICENSE)。SPDX 标识符：`Apache-2.0`。
