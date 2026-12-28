import { createVeyra, createEmbeddedVeyra, type Branch, type Health, type Checkpoint,
  type ResponsesInput, type BridgeStream, type ResponseEvent, type Notes } from 'veyra';
import { createVeyra as bridgeClient } from 'veyra/client';
import { createEmbeddedVeyra as localClient, type EmbeddedOptions } from 'veyra/embedded';

const options: EmbeddedOptions = {apiKey:'fixture', baseURL:'https://fixture.invalid/v1', models:['fixture']};
const client: ReturnType<typeof createVeyra> = bridgeClient({apiKey:'fixture'});
const agent: ReturnType<typeof createEmbeddedVeyra> = localClient(options);
const branch: Branch = agent.tasks.create({budget:1_000}).branch();
const request: ResponsesInput = {model:'fixture',input:'Example'};
const run: BridgeStream = await branch.responses.stream(request,{activity:'work'});
for await (const event of run.events) {
  const value: ResponseEvent = event;
  const kind: string = value.type;
}
const health: Health|null = branch.health();
const notes: Notes = {goal:'Check types',next:'Inspect result'};
const checkpoint: Checkpoint = branch.checkpoint(notes);
const review: true = checkpoint.requires_review;
const viaBridge: BridgeStream = await client.responses.stream(request);
viaBridge.cancel();
agent.close();
// @ts-expect-error retries require explicit confirmation
await branch.responses.retry(request, {confirm:false});
// @ts-expect-error a model is required
await client.responses.stream({input:'Missing model'});

const record = agent.recent()[0];
const status: 'completed'|'failed'|'cancelled' = record.stage;
const input: number|null|undefined = record.usage?.input;
const latency: number|null = record.firstEventMs;
const diagnostic: string|undefined = record.diffKind;
const attempt: number = branch.recent()[0].task.attempt;
const orphan: boolean = branch.recent()[0].task.orphan;
const count: number = checkpoint.window.completed;
const total: number|null = checkpoint.window.output;
// @ts-expect-error usage may not have been reported
const missing: number = checkpoint.window.input;
// @ts-expect-error misspelled window counters should not compile
checkpoint.window.completedd;
// @ts-expect-error telemetry does not expose a raw response ID
record.responseId;
// @ts-expect-error low-level calls may not have a task
record.task.group;
