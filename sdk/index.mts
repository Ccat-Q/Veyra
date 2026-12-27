import { createClient } from './internal/client.mts';
export type { ResponseEvent, ResponsesInput, StreamOptions, BridgeStream } from './internal/client.mts';

export function createVeyra({ apiKey, baseURL = 'http://127.0.0.1:19082/v1' }:
  { apiKey: string; baseURL?: string }) {
  let url: URL;
  try { url = new URL(baseURL); } catch { throw new TypeError('Invalid bridge URL'); }
  const local = ['127.0.0.1', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname)) {
    throw new TypeError('Expected a trusted HTTPS or loopback bridge URL ending in /v1');
  }
  url.pathname = '/v1/responses';

  return createClient(apiKey, init => fetch(url, { ...init, method: 'POST', redirect: 'error' }));
}
