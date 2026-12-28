# TypeScript SDK · 桥接与嵌入式预览

Node.js 24 可以直接运行仓库里的 `.mts` 源文件，不需转译或安装运行依赖。已有常驻独立桥用 `createVeyra`，希望在 Agent 进程内直接访问上游用 `createEmbeddedVeyra`。两者复用传输决策和事件解码，实例之间不共享运行状态。

## 从 Actions 下载开发包

从 [CI 成功运行记录](https://github.com/Ccat-Q/Veyra/actions/workflows/ci.yml) 的 Artifacts 选择 `veyra-tools-<提交 SHA>`，解压到空目录。在该目录用 Node.js 24 执行：

```sh
sha256sum -c SHA256SUMS
npm install --offline --ignore-scripts --no-audit --no-fund ./veyra-0.5.0-dev.tgz
node agent-consumer.mjs
```

这是本地安装的 ESM 开发包，不是 npm 注册表发布。不要省略 `./` 改从注册表下载。示例在当前进程模拟两轮 SSE 和只读工具结果，核对父轮次与交接审阅标记，无需密钥或网关。示例不会执行上游指定的任意工具。它验证的是独立应用能否安装和调用 SDK，不等同于第二个真实 Agent 验收。

包入口 `veyra/client` 只加载轻量桥客户端，`veyra/embedded` 用于进程内调用，`veyra` 同时导出两种构造函数。下文的相对路径适用于源码项目；安装包用户应改用上述包入口。工作流也会在仓库外安装归档，检查声明、取消和模拟 WS 增量及回退。

## 先运行本地演示

```sh
node demo.cjs --embedded
node demo.cjs --sdk
node demo.cjs --sdk --jsonl | node inspect.cjs
```

`--embedded` 不启动监听服务，`--sdk` 启动临时回环桥。两者都使用模拟上游。预期 3 条完成、1 条增量、1 次回退。原生 fetch 版本去掉 `--sdk` 即可对照。演示不会向真实上游发送请求。

## 使用自己的独立桥

先按[独立桥指南](standalone.md)配置真实上游。以下代码放在仓库根目录的 `.mts` 文件中。通过受保护的运行环境提供 `UPSTREAM_API_KEY` 和 `MODEL`。真实调用可能产生费用，请确认授权后再运行。

```ts
import { createVeyra } from './sdk/index.mts';

const apiKey = process.env.UPSTREAM_API_KEY;
const model = process.env.MODEL;
if (!apiKey || !model) throw new Error('Missing runtime configuration');
const client = createVeyra({ apiKey });
const run = await client.responses.stream(
  { model, input: [{ role: 'user', content: '用一句话解释增量传输。' }] },
  { signal: AbortSignal.timeout(60_000) },
);
console.log(run.id, run.transport);
for await (const event of run.events) {
  if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
    process.stdout.write(event.delta);
  }
  if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) {
    throw new Error(`Request ended with ${event.type}`);
  }
  if (event.type === 'response.completed') console.log('完成');
}
```

- `baseURL` 默认是 `http://127.0.0.1:19082/v1`。只允许受信任的 HTTPS 服务或本机回环 HTTP 地址，路径为 `/v1`。客户端拒绝重定向。凭据会经桥传给配置的上游，只连接管理员确认的服务。
- `run.id` 是桥请求标识，不是上游的 `previous_response_id`。`run.transport` 是桥报告的上游 `ws` 或 `sse`，不证明一定使用增量。多轮请求仍要提供可校验的完整输入历史。客户端不保存对话。
- 已通过[可信登记](tasks.md)拿到一次性票据时可在第二个参数传入 `ticket`。每次调用使用新票据，不能把任务 ID 直接当票据。桥客户端不代办登记。
- `run.events` 是单次消费的异步生成器。只把 `response.completed` 当作成功；其他终态事件仍交给调用方。错误状态码、流截断、非法 UTF-8 或 JSON、超过 4 MiB 的事件会抛出异常。不要记录未脱敏的事件正文。
- 通过 `signal` 中止请求；收到响应头但不再消费时调用 `run.cancel()`。退出 `for await` 也会取消读取。取消和断流都不证明上游没有执行，SDK 不自动重试。

## 在 Agent 进程中使用

嵌入模式的 `baseURL` 是管理员确认过的**供应商 HTTPS 地址**，不是桥地址。以下示例会向该上游发送一次真实请求，可能产生费用。不要允许模型输出、外部任务或交接包修改 URL 或密钥。仅使用模拟上游时运行页首演示即可。

```ts
import { createEmbeddedVeyra } from './sdk/embedded.mts';

const { UPSTREAM_API_KEY: apiKey, UPSTREAM_URL: baseURL, MODEL: model } = process.env;
if (!apiKey || !baseURL || !model) throw new Error('Missing runtime configuration');
const agent = createEmbeddedVeyra({ apiKey, baseURL, models: [model], transport: 'auto' });
try {
  const task = agent.tasks.create({ budget: 20_000 });
  const branch = task.branch();
  const run = await branch.responses.stream({
    model, input: [{ role: 'user', content: '请介绍增量传输。' }],
  }, { activity: 'work', signal: AbortSignal.timeout(60_000) });
  for await (const event of run.events) {
    if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
      process.stdout.write(event.delta);
    }
    if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) {
      throw new Error(`Request ended with ${event.type}`);
    }
  }
  const record = branch.recent().find(r => r.id === run.id);
  console.log(record?.transport, record?.mode, record?.fallback, branch.health());
  const packet = branch.checkpoint({ goal: '了解增量传输', next: '核对上游返回的结果' });
  console.log(packet.window);
} finally {
  agent.close();
}
```

- `models` 为允许使用的模型名列表。上游地址必须是 HTTPS 且路径为 `/v1`。`transport` 支持 `auto`、`ws`、`sse`。使用数组输入并带上完整可核对的历史，只有满足安全条件时才会增量发送。
- 一个客户端对应一个私有连接池。多轮任务请复用同一个客户端，在最后一轮结束后再 `close()`。提前关闭会中止活动流并释放空闲连接，不会等待任务完成。关闭可重复调用，关闭后不能再发送或登记。
- `registerTurn()` 可选。任务标识使用 UUID v4，后续轮次复用 `task` 和 `branch`，用上轮 `turn` 作 `parent`，为新轮次生成新的 `turn` 和 `logical`。票据 60 秒内单次有效，不能跨客户端或与独立桥互用。任务关系不能替代传输层校验。详见[任务语义](tasks.md)。
- `recent()` 返回最多 500 条结束记录的独立副本，最新在前，格式与独立桥 JSONL 一致。没有自动持久化、跨进程恢复或网页监听。中途中止时需等底层流关闭，记录才会出现。

## 任务、分支和重试

`agent.tasks.create({ budget })` 创建进程内任务。`budget` 是可选的正整数，单位为输入与输出 Token 之和。每次 `task.branch()` 建立一个独立分支，使用相同的预算阈值，各自计算，不会复制兄弟分支的对话或父轮次。普通调用只需提供模型和输入，不要再手动传票据。

同一分支只允许一轮在途。不同分支可以并行。成功后下一轮以最近成功的轮次为父节点。取消不算成功，也不能按失败轮次重试。已执行的工具和上游副作用仍需人工核对。

**重试前先确认请求是否已执行。** 只有分支最近一次登记的尝试为失败时，才能显式调用 `branch.responses.retry(request, { confirm: true })`。请求的序列化内容必须相同，字段顺序不同也会被拒绝。重试复用轮次别名，递增尝试次数，不等于上游保证幂等。SDK 不保存用于自动重放的请求副本。若需要修改输入，请用 `stream()` 新开一轮。

- `branch.health()` 首次结束前返回 `null`。之后返回累计输入、输出、尝试次数 `attempts`、用量完整的样本数 `coverage`，以及最近一次尝试新触发的 `alerts`。只有输入输出均完整才累计用量，包含上游报告的重试用量。达到预算 80% 提示一次，不会强行停止请求。
- `branch.recent()` 返回该分支最近 500 条结束记录，含各轮健康提示。历史提示可用 `branch.recent().flatMap(row => row.health.alerts)` 查询。健康总计不因列表截断而重置。
- `branch.checkpoint({ goal, next })` 使用可见窗口生成 `veyra.handoff.v1` 对象，不写文件、不执行内容。分支在途或没有完成记录时不能导出。填写 `verified` 时必须补充 `sources`。检查所有手写字段后再序列化和分享，详见[交接说明](handoff.md)。
- 进程内登记空闲一小时失效，最多 256 个活跃分支，每分支最多登记 512 轮。过期后旧对象不能静默换用新身份。请先审阅历史，再显式创建新分支。重启进程不会恢复内存中的分支或连接。

### 离线验证交接

```sh
node demo.cjs --checkpoint > demo-handoff.json
```

用 Chrome 打开本地的 `viewer/index.html`，选择「接收交接包」并打开生成的文件。核对窗口中的三次完成记录，再确认审阅、生成简报。演示第二轮累计 848 / 1,000，已经触发预算提醒，第三轮不会重复告警。这个包仅用于演示，不能恢复执行中的任务。

## 开发验证

```sh
node --test sdk-branches-test.cjs embedded-test.cjs sdk-test.cjs sdk-events-test.cjs demo-test.cjs
npm exec --yes --package=typescript@5.9.3 -- tsc --strict --noEmit --target es2023 --module nodenext --allowImportingTsExtensions sdk/index.mts sdk/embedded.mts
```

第二条命令按需下载指定版本的编译器，仅做类型检查。尚未验证浏览器运行、第二个真实 Agent 或嵌入模式下真实上游的长期负载。
