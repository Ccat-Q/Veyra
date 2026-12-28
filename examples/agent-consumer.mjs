import assert from 'node:assert/strict';
import { createEmbeddedVeyra } from 'veyra/embedded';

const input = [{ role: 'user', content: 'Read the status of the sample job.' }];
const tool = { type: 'function_call', id: 'fc_sample', name: 'read_status', call_id: 'call_sample', arguments: '{}' };
const answer = { type: 'message', id: 'msg_sample', role: 'assistant', content: [{ type: 'output_text', text: 'ready' }] };
let calls = 0;
const previous = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  assert.equal(String(url), 'https://fixture.invalid/v1/responses');
  const body = JSON.parse(init.body);
  if (++calls === 2) {
    assert.deepEqual(body.input.at(-1), { type: 'function_call_output', call_id: tool.call_id, output: 'ready' });
  }
  const response = { id: `resp_${calls}`, output: [calls === 1 ? tool : answer] };
  return new Response(`data: ${JSON.stringify({type:'response.completed', response})}\n\n`,
    { headers: { 'content-type': 'text/event-stream' } });
};

const agent = createEmbeddedVeyra({apiKey:'fixture', baseURL:'https://fixture.invalid/v1', models:['sample'], transport:'sse'});
try {
  const branch = agent.tasks.create().branch();
  async function run() {
    const stream = await branch.responses.stream({model:'sample',input}, {signal:AbortSignal.timeout(5000)});
    const last = (await Array.fromAsync(stream.events)).at(-1);
    assert.equal(last.type, 'response.completed');
    return last.response.output[0];
  }
  const call = await run();
  assert.deepEqual(call, tool);
  input.push(call, {type:'function_call_output',call_id:call.call_id,output:'ready'});
  assert.deepEqual(await run(), answer);
  const [child,parent] = branch.recent();
  assert.equal(child.task.parent,parent.task.turn);
  const packet = branch.checkpoint({goal:'Check sample job',next:'Review the simulated result'});
  assert.equal(packet.window.completed,2);
  assert.equal(packet.requires_review,true);
  assert.equal(calls,2);
  console.log('Agent example: two completed turns, simulated tool result, handoff requires review.');
} finally {
  agent.close();
  globalThis.fetch = previous;
}
