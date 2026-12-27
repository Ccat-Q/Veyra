# 独立桥快速启动

只需 Node.js 24。入口是 `standalone.cjs`，不是已有 Magpie 的 `bridge.cjs` 启动命令。独立模式不读取面板数据库、Magpie 模型配置、受管测试凭据或主备控制套接字，可选提供实时只读页面，不提供管理写入接口。

查看实时数据或离线日志时，请保留同级的 `viewer/` 和 `console/`。容器镜像已复制两者，不含 Magpie 管理页面。参阅[控制台指南](console.md)。

## 1. 无凭据试跑

```sh
node --test standalone-test.cjs
node standalone.cjs examples/veyra.json --check
```

第一条在随机回环端口启动真实桥，出站 WS 和 fetch 使用测试替身；第二条仅校验文件。示例地址 `api.example.com` 不提供推理服务。测试成功不能证明特定上游兼容。

## 2. 配置和启动

把示例复制到仓库外的受信任目录，编辑后运行：

```sh
node standalone.cjs /etc/veyra/standalone.json --check
node standalone.cjs /etc/veyra/standalone.json >> requests.jsonl
```

```json
{
  "baseUrl": "https://api.example.com/v1",
  "models": ["example-model"],
  "transport": "auto",
  "port": 19082,
  "consolePort": 19085,
  "modesFile": "modes.json"
}
```

- `baseUrl` 与 `models` 必填。根地址含版本路径，不含 `/responses`、查询参数或密钥。HTTP 和 WS 分别使用同一主机和路径下的 HTTPS、WSS `/responses`。只允许管理员修改目的地址，因为客户端的 Bearer 凭据会传给该地址。
- `port` 默认 19082，如与已有桥冲突请另选空闲端口。默认监听 `127.0.0.1`。不要公开监听：桥仅检查 Bearer 格式，不验证调用者权限。
- `transport` 默认为 `auto`。`ws` 与 `auto` 对符合条件的请求优先使用 WS，不承诺强制成功；`sse` 使用 HTTPS，非流式响应仍为普通 HTTP。`modesFile` 可省略，若设置，相对主配置目录解析，内容例如 `{"example-model":"sse"}`。按模型覆盖传输偏好，不切换模型。启动时读取，修改后需要重新启动。
- 不支持 Chat Completions、模型枚举或任意代理路径。客户端应直接设置模型，并使用 Responses 接口。不要将上游指回桥本身。

在另一个终端用 `curl -fsS http://127.0.0.1:19082/ready` 检查进程，预期 `ok`。它不检查上游。将测试客户端的 API 根地址改为 `http://127.0.0.1:19082/v1`，由客户端提供目标供应商的授权。仅当确认费用后才发送真实请求。

## 3. 读懂一条记录

标准错误输出启动信息，标准输出每行一个 `veyra.request.v1` 结束事件。用 `id` 对应响应头 `X-Veyra-Bridge-Id`。`transport` 为 `ws`、`sse`、`http` 或尚未发送时的 `null`。`mode` 表示最后发送的是完整输入 `full` 还是经过验证的历史后缀 `delta`，不代表缓存命中或实际账单。`fallback` 标明连接失败、冷却、容量等回退原因；`reason` 记录终态。`bytesOut` 是最后一次发送的正文大小，不含协议开销或其他尝试。

`firstEventMs`、`reasoningMs`、`textMs`、`toolMs` 与 `totalMs` 均相对于桥接收请求的时间。未观察到对应事件时为 `null`。日志不保存正文、API Key 或工具内容；仍包含模型、时间、用量级别信息，应限制访问并轮转。

用同一凭据和模型发送流式数组输入，第二轮保留第一轮返回的输出项及其 ID，再追加消息。只有兼容历史与可复用连接匹配时才可能出现 `delta`。连接失败可安全回退；已发送且执行结果不明时不会盲目重试。手动提供 `previous_response_id`、后台任务等走 HTTP 路径。

## 4. Docker 与回滚

Compose 默认只映射宿主回环端口。首次试跑可用示例做健康检查；真实使用时将 `./examples` 挂载源换为受保护的配置目录，目录内主文件命名为 `veyra.json`，容器非 root 用户需可读。容器内监听所有接口，不要把不受信任的容器接入同一个网络。模板的健康检查和端口映射均使用 19082，更改容器内端口时同步调整两处。

```sh
docker compose config --quiet
docker compose up --build --wait bridge
curl -fsS http://127.0.0.1:19082/ready
docker compose logs -f bridge
```

升级前保存上一份配置并给镜像打唯一的版本标签。先在不同端口验证新实例，再切换测试客户端，等待旧请求结束。失败时恢复原客户端地址和对应镜像、配置。独立桥不提供主备自动排空；进程间不共享增量链，切换后可能重新发送完整输入。不要对执行结果未知的工具请求自动重放。

## 5. Native 实时模式

示例启用 `consolePort: 19085`，访问 `http://127.0.0.1:19085/`。已有配置未设置此项时保持关闭，也可以显式设为 0。它不能和模型 API 共用端口。`/events` 只输出经过字段筛选的请求元数据，不提供归档、配置写入、执行测速或取消请求。最多同时连接 12 个查看页面。模型名、请求标识和时间仍是敏感元数据。

每秒检查一次快照，变化时推送；无变化时定期发送心跳。非常短的请求可能直接出现在历史中。统计仅覆盖最近 500 条结束记录，进程重启后清空；跨进程历史请保存标准输出。进行中的详情会在请求结束后更新。在线模式导入 JSONL 会断开事件流，返回实时后重新获取快照；不会合并文件和实时数据。

Node 模式默认仅监听 IPv4 回环。Compose 在容器内使用 `VEYRA_VIEWER_LISTEN=0.0.0.0`，宿主仅发布 `127.0.0.1:19085`。调整 `consolePort` 时同步更新映射。不要将面板接入共享的不可信容器网络；回环地址、Host 与同源检查不是身份认证。没有登录或跨主机访问需求时不要添加公网反代。

## 6. 增量片段与用量

`veyra.request.v1` 增加三个可选字段，不改变原有统计：

- `instance`：本次桥实例的随机标识，重启后变化。
- `parentId`：仅在已验证历史前缀、实际使用 WS 增量且上游完成响应时记录上一条桥请求 ID。不导出上游响应 ID。全量请求、失败和回退没有父边。
- `usage`：上游终止事件提供的 `input`、`output` 和 `cached` Token 数。缓存字段来自 `input_tokens_details.cached_tokens`。只采纳非负安全整数；缓存量超过输入量或缺少输入时记为未知。没有用量的记录显示 `—`。不解析普通非流式正文来补全用量。

同一实例、同一模型的成功请求按父子关系连接。没有显式父边就不按时间、调用方或模型猜测。展示至少两轮的片段，列表范围是实时最近 500 条或日志末 1,000 条，独立于请求筛选。父记录已不在窗口时可能只看到部分链。导入的 JSONL 由使用者提供，并非带签名的任务真值。

每轮输入的增减只与相邻一轮上游报告的输入比较，不等同于上下文窗口占用。缓存读取率为成对样本的缓存总和除以输入总和，分母为零时显示未知；括号是可用样本数与片段轮数。示例的模拟用量为 400、432 个输入 Token，缓存分别为 0、320，因此为 38.5%，不是实际供应商的缓存效果。Token 数和传输字节数均不直接代表账单。
