'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEvents } = require('./sdk/events.mts');

const completed = {type:'response.completed', response:{id:'r1'}};
const frame = event => `data: ${JSON.stringify(event)}\n\n`;
function stream(...chunks) {
  return new ReadableStream({start(controller) {
    for (const chunk of chunks) controller.enqueue(Buffer.from(chunk));
    controller.close();
  }});
}

// An unclosed stream makes the test fail if the decoder waits for EOF after a terminal event.
for (const type of ['response.completed','response.failed','response.incomplete','error']) {
  test(`SDK yields ${type} once, immediately cancels the reader and returns`, async () => {
    let cancelled = 0;
    const event = {type, response:{status:'original'}};
    const body = new ReadableStream({
      start(c) { c.enqueue(Buffer.from(frame(event) + 'data: invalid\n\n')); },
      cancel() { cancelled++; return Promise.reject(Error('hidden cancellation reason')); }
    });
    const iterator = parseEvents(body);
    assert.deepEqual(await iterator.next(), {value:event, done:false});
    assert.equal(body.locked, false);
    assert.equal(cancelled, 1);
    assert.deepEqual(await iterator.next(), {value:undefined, done:true});
  });
}

test('SDK decodes split UTF-8, CRLF, CR, comments, BOM, multiline data and unknown events', async () => {
  const text = '\uFEFF: comment\r\nid: 5\r\n\r\nevent: response.output_text.delta\r\n' +
    'data:{"type":"response.output_text.delta",\r\ndata:  "delta":"中文🪶"}\r\n\r\n' +
    'data: {"type":"future.event"}\r\r' + frame(completed) + 'data: [DONE]\n\n';
  const body = stream(...Array.from(Buffer.from(text), byte => [byte]));
  assert.deepEqual(await Array.fromAsync(parseEvents(body)), [
    {type:'response.output_text.delta',delta:'中文🪶'}, {type:'future.event'}, completed
  ]);
  assert.equal(body.locked, false);
});

test('SDK reports EOF, partial frames and premature [DONE] as truncation', async () => {
  for (const input of ['', frame({type:'response.created'}), frame(completed).slice(0,-1), 'data: [DONE]\n\n']) {
    const body = stream(input);
    await assert.rejects(Array.fromAsync(parseEvents(body)), /before a terminal event/);
    assert.equal(body.locked, false);
  }
});

test('SDK fails closed without including payloads, parser details or upstream error messages', async () => {
  for (const [input, message] of [
    ['data: secret-not-json\n\n','Invalid Responses event JSON'],
    ['data: {"type":" ","info":"secret"}\n\n','Invalid Responses event type'],
    ['data: null\n\n','Invalid Responses event type'],
    [Buffer.from([100,97,116,97,58,0xff,10,10]),'Invalid UTF-8 in Responses stream']
  ]) {
    const body = stream(input);
    await assert.rejects(Array.fromAsync(parseEvents(body)), {message});
    assert.equal(body.locked, false);
  }
  const broken = new ReadableStream({start(c) { c.error(Error('secret')); }});
  await assert.rejects(Array.fromAsync(parseEvents(broken)), {message:'Responses stream read failed'});
  assert.equal(broken.locked, false);
});

test('SDK cancels a live source when the consumer stops early', async () => {
  let cancelled = 0;
  const body = new ReadableStream({
    start(c) { c.enqueue(Buffer.from(frame({type:'response.created'}))); },
    cancel() { cancelled++; }
  });
  for await (const event of parseEvents(body)) { assert.equal(event.type,'response.created'); break; }
  assert.equal(cancelled, 1);
  assert.equal(body.locked, false);
});

test('SDK bounds complete and partial frames by UTF-8 bytes, not stream lifetime', async () => {
  const block = '语'.repeat(700000);
  for (const chunks of [['data: '+block,block], [':'+block+'\n',':'+block+'\n\n']]) {
    await assert.rejects(Array.fromAsync(parseEvents(stream(...chunks))), /exceeds 4 MiB/);
  }
  const chunk = ':'+block+'\n\n';
  assert.deepEqual(await Array.fromAsync(parseEvents(stream(chunk,chunk,frame(completed)))), [completed]);
});
