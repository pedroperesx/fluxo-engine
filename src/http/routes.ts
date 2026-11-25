import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { variableNameSchema } from '../engine/flow-schema.ts';
import type { ChatService } from '../modules/chat/chat-service.ts';

const idParams = z.object({ id: z.string().min(1).max(100) });
const startBody = z
  .strictObject({ variables: z.record(variableNameSchema, z.string().max(4096)).optional() })
  .optional()
  .transform((body) => body ?? {});
const replyBody = z.strictObject({ text: z.string().min(1).max(4096) });

export function registerRoutes(app: FastifyInstance, chat: ChatService): void {
  app.get('/health', async () => ({ status: 'ok' }));

  app.post('/v1/flows', async (request, reply) => {
    const result = await chat.registerFlow(request.body);
    return reply.status(201).send(result);
  });

  app.get('/v1/flows/:id', async (request) => {
    const { id } = idParams.parse(request.params);
    return chat.getFlow(id);
  });

  app.post('/v1/flows/:id/sessions', async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const { variables } = startBody.parse(request.body);
    const turn = await chat.startSession(id, variables);
    return reply.status(201).send(turn);
  });

  app.post('/v1/sessions/:id/replies', async (request) => {
    const { id } = idParams.parse(request.params);
    const { text } = replyBody.parse(request.body);
    return chat.reply(id, text);
  });

  app.get('/v1/sessions/:id', async (request) => {
    const { id } = idParams.parse(request.params);
    const session = await chat.getSession(id);
    return {
      sessionId: session.id,
      flowId: session.flowId,
      status: session.status,
      cursor: session.cursor,
      variables: session.variables,
      ...(session.error ? { error: session.error } : {}),
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
  });
}
