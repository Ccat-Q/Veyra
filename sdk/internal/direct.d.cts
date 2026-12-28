import type { Health } from './branches.cjs';

export interface TaskAlias {
  group: string; turn: string; attempt: number; parent: string | null;
  orphan: boolean; budget?: number; store?: string;
}
export interface Telemetry {
  schema: 'veyra.request.v1'; id: string; instance: string; parentId: string | null;
  start: number; model: string | null; stage: 'completed' | 'failed' | 'cancelled';
  status: number; reason: string; transport: 'ws' | 'sse' | 'http' | null;
  mode: 'full' | 'delta' | null; fallback: string | null; remap: boolean;
  usage: { input: number | null; output: number | null; cached: number | null } | null;
  task?: TaskAlias; repeated?: boolean; health?: Health;
  fullReason?: string; diffKind?: string; diffIndex?: number; toolBytesDelta?: number;
  bytesIn: number; bytesOut: number; firstEventMs: number | null;
  reasoningMs: number | null; textMs: number | null; toolMs: number | null; totalMs: number;
}

export function direct(profile: { id: string; baseUrl: string; models: readonly string[]; transport: string }, fixtures?: object): {
  send(init: { headers: Headers; body: string; signal: AbortSignal }): Promise<Response>;
  close(): void;
  registerTurn(turn: { task: string; branch: string; turn: string; logical: string; parent?: string | null;
    activity?: 'work' | 'progress' | 'poll' | 'approval' | 'backoff'; budget?: number }): string;
  recent(): Telemetry[];
};
