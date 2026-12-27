import { buildEmbedded, type EmbeddedOptions } from './internal/embedded.mts';
export type { EmbeddedOptions } from './internal/embedded.mts';

export function createEmbeddedVeyra(options: EmbeddedOptions) {
  return buildEmbedded(options);
}
export type { Branch, Health, Checkpoint, Notes } from './internal/branches.cjs';
