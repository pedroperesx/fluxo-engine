import { parseFlow, type Flow, type FlowIssue } from '../../engine/flow-schema.ts';
import type { EngineServices, FlowRepository, IdGenerator, SessionRepository } from '../../engine/ports.ts';
import { runFlow, type OutgoingMessage } from '../../engine/run-flow.ts';
import { newSession, type SessionState } from '../../engine/session.ts';
import { AppError } from '../../shared/errors.ts';
import { KeyedQueue } from './session-queue.ts';

export type ChatDeps = EngineServices & {
  flows: FlowRepository;
  sessions: SessionRepository;
  ids: IdGenerator;
};

export type TurnResult = {
  sessionId: string;
  status: SessionState['status'];
  messages: OutgoingMessage[];
  error?: NonNullable<SessionState['error']>;
};

/** Casos de uso de conversa. Orquestra validação, motor e persistência. */
export class ChatService {
  private readonly queue = new KeyedQueue();

  constructor(private readonly deps: ChatDeps) {}

  async registerFlow(input: unknown): Promise<{ id: string; warnings: FlowIssue[] }> {
    const { flow, warnings } = parseFlow(input);
    await this.deps.flows.create(flow);
    return { id: flow.id, warnings };
  }

  async getFlow(id: string): Promise<Flow> {
    const flow = await this.deps.flows.get(id);
    if (!flow) throw new AppError('FLOW_NOT_FOUND', `Fluxo "${id}" não encontrado`);
    return flow;
  }

  async startSession(flowId: string, variables: Record<string, string> = {}): Promise<TurnResult> {
    const flow = await this.getFlow(flowId);
    const session = newSession({ id: this.deps.ids.next(), flow, variables, now: this.deps.clock.now() });
    return this.queue.run(session.id, () => this.execute(flow, session, {}));
  }

  async reply(sessionId: string, text: string): Promise<TurnResult> {
    return this.queue.run(sessionId, async () => {
      const session = await this.getSession(sessionId);
      const flow = await this.getFlow(session.flowId);
      return this.execute(flow, session, { reply: text });
    });
  }

  async getSession(id: string): Promise<SessionState> {
    const session = await this.deps.sessions.get(id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', `Sessão "${id}" não encontrada`);
    return session;
  }

  private async execute(flow: Flow, session: SessionState, input: { reply?: string }): Promise<TurnResult> {
    const result = await runFlow(flow, session, input, this.deps);
    await this.deps.sessions.save(result.session);
    return {
      sessionId: result.session.id,
      status: result.session.status,
      messages: result.outbox,
      ...(result.session.error ? { error: result.session.error } : {}),
    };
  }
}
