import { parseEvents, type ResponseEvent } from '../events.mts';
export type { ResponseEvent } from '../events.mts';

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

type Sender = (init: { headers: Headers; body: string; signal: AbortSignal }) => Promise<Response & { confirmTerminal?: (event: ResponseEvent) => void }>;
export function createClient(apiKey: string, send: Sender) {
  if (typeof apiKey !== 'string' || !/^[!-~]+$/.test(apiKey)) throw new TypeError('Invalid bearer credential');
  async function stream(request: ResponsesInput, options: StreamOptions = {}): Promise<BridgeStream> {
    const { signal, ticket } = options;
    const headers = new Headers({ authorization: 'Bearer ' + apiKey, 'content-type': 'application/json', accept: 'text/event-stream' });
    if (ticket !== undefined) {
      if (typeof ticket !== 'string' || !/^[!-~]+$/.test(ticket)) throw new TypeError('Invalid ticket');
      headers.set('x-veyra-ticket', ticket);
    }
    const controller = new AbortController();
    const response = await send({
      headers,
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
    return { id, transport, events: parseEvents(response.body, response.confirmTerminal), cancel: () => controller.abort() };
  }
  return { responses: { stream } };
}
