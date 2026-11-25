import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isAppError, type ErrorCode } from '../shared/errors.ts';

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION: 400,
  FLOW_INVALID: 422,
  FLOW_NOT_FOUND: 404,
  FLOW_ALREADY_EXISTS: 409,
  SESSION_NOT_FOUND: 404,
  SESSION_NOT_AWAITING: 409,
  FLOW_STEP_LIMIT: 500,
  WEBHOOK_FAILED: 502,
  WEBHOOK_LIMIT: 500,
  VARIABLE_TOO_LARGE: 500,
  NOT_FOUND: 404,
  INTERNAL: 500,
};

type ErrorBody = { error: { code: string; message: string; details?: unknown } };

/** Formato único de erro: `{ error: { code, message, details? } }`. Erros inesperados não vazam detalhes. */
export function errorHandler(error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply): FastifyReply {
  if (isAppError(error)) {
    const body: ErrorBody = { error: { code: error.code, message: error.message } };
    if (error.details !== undefined) body.error.details = error.details;
    return reply.status(STATUS_BY_CODE[error.code]).send(body);
  }

  if (error instanceof z.ZodError) {
    return reply.status(400).send({
      error: {
        code: 'VALIDATION',
        message: 'Requisição inválida',
        details: error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })),
      },
    } satisfies ErrorBody);
  }

  // Erros do próprio Fastify com status 4xx (JSON malformado, corpo grande demais, etc.).
  const statusCode = 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
  if (statusCode >= 400 && statusCode < 500) {
    return reply.status(statusCode).send({ error: { code: 'VALIDATION', message: error.message } } satisfies ErrorBody);
  }

  request.log.error({ err: error }, 'erro inesperado');
  return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Erro interno' } } satisfies ErrorBody);
}
