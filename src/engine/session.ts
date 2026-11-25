import type { Flow } from './flow-schema.ts';

export type SessionStatus = 'running' | 'awaiting_reply' | 'completed' | 'failed';

export type SessionState = {
  id: string;
  flowId: string;
  status: SessionStatus;
  variables: Record<string, string>;
  /** Bloco a executar (ou o `ask` aguardando resposta). `null` quando a sessão terminou. */
  cursor: string | null;
  error?: { code: string; message: string };
  createdAt: string;
  updatedAt: string;
};

export function newSession(params: {
  id: string;
  flow: Flow;
  variables?: Record<string, string>;
  now: Date;
}): SessionState {
  const timestamp = params.now.toISOString();
  return {
    id: params.id,
    flowId: params.flow.id,
    status: 'running',
    variables: { ...params.flow.variables, ...params.variables },
    cursor: params.flow.start,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
