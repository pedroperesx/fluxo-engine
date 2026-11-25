import type { Flow } from '../engine/flow-schema.ts';
import type { FlowRepository, SessionRepository } from '../engine/ports.ts';
import type { SessionState } from '../engine/session.ts';
import { AppError } from '../shared/errors.ts';

/**
 * Repositórios em memória. Guardam cópias (structuredClone) para que quem lê nunca consiga
 * alterar o estado armazenado por referência — o mesmo contrato que um banco teria.
 */
export class InMemoryFlowRepository implements FlowRepository {
  private readonly flows = new Map<string, Flow>();

  async get(id: string): Promise<Flow | undefined> {
    const flow = this.flows.get(id);
    return flow && structuredClone(flow);
  }

  async create(flow: Flow): Promise<void> {
    if (this.flows.has(flow.id)) throw new AppError('FLOW_ALREADY_EXISTS', `Fluxo "${flow.id}" já existe`);
    this.flows.set(flow.id, structuredClone(flow));
  }
}

export class InMemorySessionRepository implements SessionRepository {
  private readonly sessions = new Map<string, SessionState>();

  async get(id: string): Promise<SessionState | undefined> {
    const session = this.sessions.get(id);
    return session && structuredClone(session);
  }

  async save(session: SessionState): Promise<void> {
    this.sessions.set(session.id, structuredClone(session));
  }
}
