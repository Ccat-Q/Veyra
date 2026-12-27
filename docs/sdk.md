# TypeScript SDK · 桥客户端预览

Node.js 24 可以直接运行仓库里的 `.mts` 源文件，不需转译或安装运行依赖。当前客户端使用 HTTP 访问 Veyra，桥负责上游 WebSocket、历史校验和回退。不是直连供应商的 SDK，也不负责分发凭据。

## 先运行本地演示

```sh
node demo.cjs --sdk
node demo.cjs --sdk --jsonl | node inspect.cjs
```

演示启动临时回环桥，模拟两种上游。预期 3 条完成、1 条增量、1 次回退。原生 fetch 版本去掉 `--sdk` 即可对照。演示不会向真实上游发送请求。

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
- 已通过[可信登记](tasks.md)拿到一次性票据时可在第二个参数传入 `ticket`。每次调用使用新票据，不能把任务 ID 直接当票据。当前 SDK 不代办登记。
- `run.events` 是单次消费的异步生成器。只把 `response.completed` 当作成功；其他终态事件仍交给调用方。错误状态码、流截断、非法 UTF-8 或 JSON、超过 4 MiB 的事件会抛出异常。不要记录未脱敏的事件正文。
- 通过 `signal` 中止请求；收到响应头但不再消费时调用 `run.cancel()`。退出 `for await` 也会取消读取。取消和断流都不证明上游没有执行，SDK 不自动重试。

## 开发验证

```sh
node --test sdk-test.cjs sdk-events-test.cjs demo-test.cjs
npm exec --yes --package=typescript@5.9.3 -- tsc --strict --noEmit --target es2023 --module nodenext --allowImportingTsExtensions sdk/index.mts
```

第二条命令按需下载指定版本的编译器，仅做类型检查。尚未验证浏览器运行、第二个真实 Agent 或脱离桥进程的嵌入式调用。
