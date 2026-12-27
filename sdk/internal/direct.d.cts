export function direct(profile: { id: string; baseUrl: string; models: readonly string[]; transport: string }, fixtures?: object): {
  send(init: { headers: Headers; body: string; signal: AbortSignal }): Promise<Response>;
  close(): void;
  registerTurn(turn: { task: string; branch: string; turn: string; logical: string; parent?: string | null;
    activity?: 'work' | 'progress' | 'poll' | 'approval' | 'backoff'; budget?: number }): string;
  recent(): Array<{ schema: 'veyra.request.v1'; id: string; parentId: string | null;
    transport: 'ws' | 'sse' | 'http' | null; mode: 'full' | 'delta' | null;
    fallback: string | null; [key: string]: unknown }>;

};
