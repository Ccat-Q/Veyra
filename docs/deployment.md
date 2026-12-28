# 部署 Veyra

本文面向已有 Magpie 的单机 Linux 环境。先在独立测试机核对配置。不要在已有同端口服务的机器上并行启动第二套实例。

## 1. 确认前提

- Node.js 24（含 `node:sqlite`、WebSocket、fetch）、Python 3.11+、支持 `LoadCredential` 和目录隔离的 systemd、已配置 TLS 的 Nginx。
- Magpie Web 和网关在 `127.0.0.1:9080` 可用。面板检查 `magpie_web_3430` 会话 Cookie，并向 Magpie 的 `/api/state` 发出 HEAD 校验。Cookie 必须覆盖 `/veyra/`。其他监听方式需要先调整面板、测试客户端和测速代码。
- 预留本机端口 19082（主桥）、19083（备用桥）、19084（面板）。不要把这些端口直接映射到公网。
- 模板假定存在 `magpie` 服务账号，且其可读取网关用量文件和归档。另建无交互登录的系统用户和同名组 `veyra-panel`，不授予 sudo。两座桥由 systemd 分配动态用户。

## 2. 安装文件

从仓库根目录取下列文件。程序与单元应由 root 持有，服务账号只读；不要把仓库整体放进 Web 根目录。

| 源文件 | 目标 |
| --- | --- |
| `server.cjs`、`offline.cjs`、`magpie-adapter.cjs`、`providers.cjs`、`probe.cjs`、`bridge.cjs`、`engine.cjs`、`data.py`、`usage_health.py`、`ops.py` | `/opt/veyra-console/` |
| `console/`（共享脚本、样式、PNG 和清单） | `/opt/veyra-console/console/` |
| `public/`（Magpie 入口和页面逻辑） | `/opt/veyra-console/public/` |
| `viewer/`（离线查看器模板及资源） | `/opt/veyra-console/viewer/` |
| `units/*.service` | `/etc/systemd/system/` |
| `veyra-console.inc` | `/etc/veyra/veyra-console.inc` |

模板使用 `/var/lib/magpie` 作为网关配置目录。若实际路径不同，一起调整 `ops.py` 的 `CFG`、运维单元的 `ReadWritePaths` 和数据单元的三处 `BindReadOnlyPaths` 源路径。确认 `settings.json`、`providers.json`、`usage.jsonl`、可选的 `usage-archive/` 与 `request-archive/` 的实际位置。不要为迁就模板搬动正在运行的数据库或放宽目录权限。

升级时主备桥的 `bridge.cjs` 与 `engine.cjs` 必须成对部署与回滚。独立桥还需要同级 `telemetry.cjs`。面板升级与回滚时，请同步替换 `server.cjs`、`offline.cjs`、`viewer/`、`public/` 和 `console/`，保留目录结构，重启面板以刷新内存中的单文件缓存。保持 `/veyra/` 前缀和尾部斜线，登录后验证 `./shell.js` 和 `./style.css` 均成功返回。见[安装说明](console.md)。

## 3. 配置身份和凭据

五个单元均读取 `/etc/veyra/veyra.env`。按实际站点填写，源地址不带路径、末尾斜杠或默认端口：

```ini
VEYRA_ORIGIN=https://gateway.example.com
VEYRA_PROVIDER=ovone
```

`VEYRA_PROVIDER` 是 Magpie 内部 ID，必须唯一且与实际模型前缀一致。未绑定时采用内置上游；只修改 ID 不会切换上游。启用自有端点前阅读[独立提供商配置](providers.md)。保留模板中各自的 `VEYRA_WS_PORT`、`BRIDGE_CTL`、`BRIDGE_TEST_KEY_FILE` 和 `VEYRA_INPUT`，不要在共享环境文件覆盖它们。

在 `/etc/veyra/credentials/` 单独准备两个仅 root 可读的文件，目录权限 0700，文件权限 0600。通过 systemd 分发，不能把值写在仓库或共享环境文件里。

- `probe`：Magpie 中名为 `veyra-panel-probe` 的专用调用凭据，只允许受管测试模型。名称用于从常规业务统计中区分测试流量。
- `test-hmac`：单独生成的高熵随机密钥，供面板和两座桥确认测试请求。两端必须一致，不要复用管理凭据。

模板直接使用 `LoadCredential`，缺少所需文件会导致相应单元无法启动。

## 4. 启动和接入

先备份配置，确认当前没有未完成的路由事务。检查单元路径及本地用户后，在目标主机执行：

```sh
systemd-analyze verify /etc/systemd/system/veyra-*.service
systemctl daemon-reload
systemctl enable --now veyra-bridge.service
curl -fsS http://127.0.0.1:19082/ready
```

确认返回 `ok` 后，再通过 Magpie 将对应供应商的 Responses 地址设为 `http://127.0.0.1:19082/v1`。为需要过桥的模型选择 Responses。保留原 Chat 地址，避免将桥的上游指回自身。启动其余服务：

```sh
systemctl enable --now veyra-data.service veyra-ops.service veyra-panel.service
```

备用单元 `veyra-bridge-stage.service` 需要安装，但不要默认启用。运维服务在排空时启动它。

在提供 Magpie 登录的 HTTPS `server` 块内加入：

```nginx
include /etc/veyra/veyra-console.inc;
```

用当前部署实际的 Nginx 二进制和配置检查语法，通过后只重载该反代。浏览器应在同一源登录并访问 `/veyra/`。登录后打开 `/veyra/offline`，再从 `/veyra/veyra-offline.html` 下载查看器。未登录时面板和这两个入口均需返回 401；安装清单与三个图标可匿名读取。继续完成[上线检查](operations.md#日常只读检查)。

## 5. 迁移注意

新路径、服务账号、运行目录、探针标记、响应关联头与安装标识必须成套切换。不要混用新面板和旧桥。原归档不一定含 `X-Veyra-Bridge-Id`，不能假定历史记录能重新精确关联。旧浏览器偏好不会自动迁移；旧桌面入口需要重新安装。回退时恢复配套的原服务和代理配置，保留新产生的记录。

## 面板访问模式（v0.2.0 预览）

在 `/etc/veyra/veyra.env` 设置 `VEYRA_ACCESS=observe` 可将整个面板切到只读。默认 `manage` 保留原功能。其他值启动时报错，不自动放宽。更新服务前确认无进行中的测速任务。更改该项仅需重新启动 `veyra-panel.service`；若更改单元文件，先执行 `systemctl daemon-reload`。恢复管理模式时显式设为 `manage`，按原配置核对凭据。

| 项目 | observe | manage |
| --- | --- | --- |
| Magpie 登录验证、概览、实时、历史 | 是 | 是 |
| 读取归档正文、提供商、审计和测速记录 | 否 | 是 |
| 中断、重启、路由、报价和执行测速 | 否 | 是 |
| 打开面板管理数据库 | 否 | 是 |

只读是应用接口限制，不是系统账号隔离或多租户授权。只读面板仍会同步桥接元数据给数据服务；数据服务照常写入遥测。原 systemd 模板仍加载凭据、关联运维单元。不要把 Magpie 管理会话分发给不受信任的查看者：该设置不限制 Magpie 自身的权限。需要无登录分享时，请先审查日志，再使用本地离线查看器。

`GET /veyra/api/state` 中 `source` 返回 `id`、`access`、`capabilities`。只读模式能力仅 `state`、`events`，不返回 CSRF、管理配置、报价和操作记录。前端用能力决定导航；服务端独立在操作分发前校验，已登录但无权的操作返回 403。仅在管理模式使用原管理冒烟脚本。

### 用量日志轮转

数据服务通过 `TemporaryFileSystem` 遮蔽原始 `/var/lib/magpie`，仅将当前日志和两个归档目录只读绑定至 `/run/veyra-input`。如果修改数据根目录，必须同时调整遮蔽与绑定路径并用临时数据验证。模板启用 `VEYRA_REBIND_ON_UNLINK=1` 后，如果当前日志的链接数降为零，数据服务会在采集事务结束后关闭监听、退出（75），由 systemd 重新建立挂载。此时面板数据接口会短暂中断，不重启桥。仅重命名而长期保留旧文件的轮转方式不能依赖此检测。

服务从 `usage-archive/usage-数字.jsonl.gz` 补采最近 30 天的用量，单段解压上限 256 MiB，每次最多成功导入一个新段。缺少目录时仍可读取当前文件，但无法补回旧段。`stats.ingestion.archiveError` 表示扫描时出现异常，检查目录权限、压缩段完整性或大小。`stats.usageHealth` 对最近最多 5 万条非测速记录统计低缓存增量、父子链命中率骤降、工具历史缩减和错误聚集；`truncated` 为真时不代表完整窗口。

健康统计不包含测速行；主动取消、中止及 HTTP 499 不计入错误聚集。全窗口请求数、缓存归因和分位数不因健康样本截断而截断，列表返回最新 500 条。归档文件要求是单链接普通文件。扫描不可用不会阻止当前日志采集。升级时一起安装 `usage_health.py`、`data.py` 和更新后的单元模板。
