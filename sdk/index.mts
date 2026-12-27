import { parseEvents, type ResponseEvent } from './events.mts';
export type { ResponseEvent } from './events.mts';

export interface ResponsesInput {
  model: string;
  input: string | readonly Record<string, unknown>[];
  stream?: true;
  [field: string]: unknown;
}
export interface StreamOptions {
  signal?: AbortSignal;
  ticket?: string;
}
export interface BridgeStream {
  readonly id: string;
  readonly transport: 'ws' | 'sse';
  readonly events: AsyncGenerator<ResponseEvent>;
  cancel(): void;
}

export function createVeyra({ apiKey, baseURL = 'http://127.0.0.1:19082/v1' }:
  { apiKey: string; baseURL?: string }) {
  let url: URL;
  try { url = new URL(baseURL); } catch { throw new TypeError('Invalid bridge URL'); }
  const local = ['127.0.0.1', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname)) {
    throw new TypeError('Expected a trusted HTTPS or loopback bridge URL ending in /v1');
  }
  if (typeof apiKey !== 'string' || !/^[!-~]+$/.test(apiKey)) throw new TypeError('Invalid bearer credential');
  url.pathname = '/v1/responses';

  async function stream(request: ResponsesInput, options: StreamOptions = {}): Promise<BridgeStream> {
    const { signal, ticket } = options;
    const headers = new Headers({ authorization: 'Bearer ' + apiKey, 'content-type': 'application/json', accept: 'text/event-stream' });
    if (ticket !== undefined) {
      if (typeof ticket !== 'string' || !/^[!-~]+$/.test(ticket)) throw new TypeError('Invalid ticket');
      headers.set('x-veyra-ticket', ticket);
    }
    const controller = new AbortController();
    const response = await fetch(url, {
      method: 'POST', headers, redirect: 'error',
      body: JSON.stringify({ ...request, stream: true }),
      signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
    });
    const id = response.headers.get('x-veyra-bridge-id');
    const transport = response.headers.get('x-veyra-bridge-transport');
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.ok || !response.body || !id || (transport !== 'ws' && transport !== 'sse') || mime !== 'text/event-stream') {
      controller.abort();
      throw new Error(response.ok ? 'Invalid Veyra stream' : 'Veyra HTTP ' + response.status);
    }
    return { id, transport, events: parseEvents(response.body), cancel: () => controller.abort() };
  }
  return { responses: { stream } };
}
