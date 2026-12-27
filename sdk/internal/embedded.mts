import { taskAPI } from './branches.cjs';
import { createClient } from './client.mts';
import { direct } from './direct.cjs';

export interface EmbeddedOptions {
  apiKey: string;
  baseURL: string;
  models: readonly string[];
  transport?: 'auto' | 'ws' | 'sse';
}

export function buildEmbedded({ apiKey, baseURL, models, transport = 'auto' }: EmbeddedOptions, fixtures?: object) {
  let url: URL;
  try { url = new URL(baseURL); } catch { throw new TypeError('Invalid upstream URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !/^\/v1\/?$/.test(url.pathname)) throw new TypeError('Expected an HTTPS upstream ending in /v1');
  if (!Array.isArray(models) || !models.length || models.some(m => typeof m !== 'string' || !/^[\w./:-]{1,140}$/.test(m)) ||
      !['auto','ws','sse'].includes(transport)) throw new TypeError('Invalid models or transport');
  const driver = direct({ id: 'embedded', baseUrl: url.origin + '/v1', models: [...models], transport }, fixtures);
  const { responses } = createClient(apiKey, driver.send);
  return { responses, tasks: taskAPI(driver, responses), close: driver.close, registerTurn: driver.registerTurn, recent: driver.recent };
}
