# TypeScript SDK · 桥接与嵌入式预览

Node.js 24 可以直接运行仓库里的 `.mts` 源文件，不需转译或安装运行依赖。已有常驻独立桥用 `createVeyra`，希望在 Agent 进程内直接访问上游用 `createEmbeddedVeyra`。两者复用传输决策和事件解码，实例之间不共享运行状态。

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
  const task = crypto.randomUUID(), branch = crypto.randomUUID();
  const turn = crypto.randomUUID();
  const ticket = agent.registerTurn({ task, branch, turn, parent: null, logical: crypto.randomUUID() });
  const run = await agent.responses.stream({
    model, input: [{ role: 'user', content: '请介绍增量传输。' }],
  }, { ticket, signal: AbortSignal.timeout(60_000) });
  for await (const event of run.events) {
    if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
      process.stdout.write(event.delta);
    }
    if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) {
      throw new Error(`Request ended with ${event.type}`);
    }
  }
  const record = agent.recent().find(r => r.id === run.id);
  console.log(record?.transport, record?.mode, record?.fallback);
} finally {
  agent.close();
}
```

- `models` 为允许使用的模型名列表。上游地址必须是 HTTPS 且路径为 `/v1`。`transport` 支持 `auto`、`ws`、`sse`。使用数组输入并带上完整可核对的历史，只有满足安全条件时才会增量发送。
- 一个客户端对应一个私有连接池。多轮任务请复用同一个客户端，在最后一轮结束后再 `close()`。提前关闭会中止活动流并释放空闲连接，不会等待任务完成。关闭可重复调用，关闭后不能再发送或登记。
- `registerTurn()` 可选。任务标识使用 UUID v4，后续轮次复用 `task` 和 `branch`，用上轮 `turn` 作 `parent`，为新轮次生成新的 `turn` 和 `logical`。票据 60 秒内单次有效，不能跨客户端或与独立桥互用。任务关系不能替代传输层校验。详见[任务语义](tasks.md)。
- `recent()` 返回最多 500 条结束记录的独立副本，最新在前，格式与独立桥 JSONL 一致。没有自动持久化、跨进程恢复或网页监听。中途中止时需等底层流关闭，记录才会出现。

## 开发验证

```sh
node --test embedded-test.cjs sdk-test.cjs sdk-events-test.cjs demo-test.cjs
npm exec --yes --package=typescript@5.9.3 -- tsc --strict --noEmit --target es2023 --module nodenext --allowImportingTsExtensions sdk/index.mts sdk/embedded.mts
```

第二条命令按需下载指定版本的编译器，仅做类型检查。尚未验证浏览器运行、第二个真实 Agent 或嵌入模式下真实上游的长期负载。
