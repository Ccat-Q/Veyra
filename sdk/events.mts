export type ResponseEvent = { type: string; [key: string]: unknown };

const terminal = new Set(['response.completed', 'response.failed', 'response.incomplete', 'error']);
const frameLimit = 4 * 1024 * 1024;

function parseData(data: string): ResponseEvent {
  if (data.trim() === '[DONE]') throw new Error('Responses stream ended before a terminal event');
  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    throw new Error('Invalid Responses event JSON');
  }
  if (!event || typeof event !== 'object' || !('type' in event) ||
      typeof event.type !== 'string' || !event.type.trim()) {
    throw new Error('Invalid Responses event type');
  }
  return event as ResponseEvent;
}

export async function* parseEvents(body: ReadableStream<Uint8Array>, onTerminal?: (event: ResponseEvent) => void): AsyncGenerator<ResponseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let firstLine = true, afterCR = false, released = false;
  let line = new Uint8Array(1024), length = 0, size = 0;
  const data: string[] = [];

  function release() {
    if (released) return;
    released = true;
    // Cancellation can depend on another consumer of a tee. Do not block the terminal event.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  try {
    while (true) {
      const chunk = await reader.read().catch(() => { throw new Error('Responses stream read failed'); });
      if (chunk.done) throw new Error('Responses stream ended before a terminal event');
      // CR and LF cannot occur in a UTF-8 continuation byte. Decode only complete lines.
      for (const byte of chunk.value) {
        if (afterCR && byte === 10) { afterCR = false; continue; }
        afterCR = byte === 13;
        if (++size > frameLimit) throw new Error('Responses event exceeds 4 MiB');
        if (!afterCR && byte !== 10) {
          if (length === line.length) {
            const larger = new Uint8Array(length * 2);
            larger.set(line);
            line = larger;
          }
          line[length++] = byte;
          continue;
        }
        let field: string;
        try {
          field = decoder.decode(line.subarray(0, length));
        } catch {
          throw new Error('Invalid UTF-8 in Responses stream');
        }
        length = 0;
        if (firstLine) field = field.replace(/^\uFEFF/, '');
        firstLine = false;
        if (field === '') {
          size = 0;
          if (!data.length) continue;
          const event = parseData(data.join('\n'));
          data.length = 0;
          const done = terminal.has(event.type);
          if (done) { onTerminal?.(event); release(); }
          yield event;
          if (done) return;
        } else if (field === 'data') {
          data.push('');
        } else if (field.startsWith('data:')) {
          data.push(field.slice(field[5] === ' ' ? 6 : 5));
        }
      }
    }
  } finally {
    release();
  }
}
