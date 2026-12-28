import type { direct, TaskAlias, Telemetry } from './direct.cjs';
import type { BridgeStream, ResponsesInput, createClient } from './client.mts';

export interface Health {
  input: number; output: number; attempts: number; coverage: number;
  alerts: Array<{ kind: string; before: number; after: number }>;
}
export interface Notes {
  goal: string; next: string; verified?: string; sources?: string;
  pending?: string; workspace?: string; effects?: string;
}
export interface Checkpoint {
  schema_version: 'veyra.handoff.v1'; requires_review: true; created_at: number;
  notice: string; branch: string; notes: Required<Notes>;
  window: {
    start: number; end: number; requests: number; turns: number;
    completed: number; failed: number; cancelled: number; usage_samples: number;
    input: number | null; output: number | null;
  };
  last_completed: { turn: string; attempt: number; start: number; end: number };
}
type Driver = ReturnType<typeof direct>;
type Turn = Parameters<Driver['registerTurn']>[0];
export interface Branch {
  responses: {
    stream(request: ResponsesInput, options?: { signal?: AbortSignal; activity?: Turn['activity'] }): Promise<BridgeStream>;
    retry(request: ResponsesInput, options: { signal?: AbortSignal; confirm: true }): Promise<BridgeStream>;
  };
  health(): Health | null;
  recent(): Array<Telemetry & { task: TaskAlias; repeated: boolean; health: Health }>;
  checkpoint(notes: Notes): Checkpoint;
}
export function taskAPI(driver: Driver, responses: ReturnType<typeof createClient>['responses']): {
  create(options?: {budget?: number}): { branch(): Branch };
};
