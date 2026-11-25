import { z } from 'zod';
import { AppError } from '../shared/errors.ts';
import { assertNever } from '../shared/assert-never.ts';

const blockId = z.string().min(1).max(100);
export const variableNameSchema = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'nome de variável deve ser um identificador (letras, dígitos, _)');
const template = z.string().max(4096);

export type Comparison = {
  var: string;
  op: 'eq' | 'neq' | 'contains' | 'gt' | 'lt' | 'exists';
  value?: string | undefined;
};
export type Condition = Comparison | { all: Condition[] } | { any: Condition[] };

const comparisonSchema = z.strictObject({
  var: variableNameSchema,
  op: z.enum(['eq', 'neq', 'contains', 'gt', 'lt', 'exists']),
  value: template.optional(),
});

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    comparisonSchema,
    z.strictObject({ all: z.array(conditionSchema).min(1) }),
    z.strictObject({ any: z.array(conditionSchema).min(1) }),
  ]),
);

const messageBlock = z.strictObject({
  type: z.literal('message'),
  text: template.min(1),
  next: blockId.optional(),
});

const askBlock = z.strictObject({
  type: z.literal('ask'),
  text: template.min(1),
  saveAs: variableNameSchema,
  choices: z.array(z.string().min(1)).min(1).optional(),
  retryText: template.optional(),
  next: blockId.optional(),
});

const setBlock = z.strictObject({
  type: z.literal('set'),
  variable: variableNameSchema,
  value: template,
  next: blockId.optional(),
});

const conditionBlock = z.strictObject({
  type: z.literal('condition'),
  branches: z.array(z.strictObject({ when: conditionSchema, next: blockId })).min(1),
  else: blockId.optional(),
});

const webhookBlock = z
  .strictObject({
  type: z.literal('webhook'),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('POST'),
  url: template.min(1),
  headers: z.record(z.string(), template).optional(),
  /** Corpo JSON; strings dentro dele são renderizadas como template. */
  body: z.record(z.string(), z.unknown()).optional(),
  saveAs: variableNameSchema.optional(),
  /** Caminho com pontos dentro da resposta JSON (ex.: `data.plan`). Sem `pick`, salva o corpo inteiro. */
  pick: z.string().min(1).optional(),
  next: blockId.optional(),
  onError: blockId.optional(),
  })
  .refine((block) => !(block.method === 'GET' && block.body !== undefined), {
    message: 'webhook GET não pode ter body',
    path: ['body'],
  });

const endBlock = z.strictObject({
  type: z.literal('end'),
  text: template.optional(),
});

export const blockSchema = z.discriminatedUnion('type', [
  messageBlock,
  askBlock,
  setBlock,
  conditionBlock,
  webhookBlock,
  endBlock,
]);

export const flowSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, 'id deve ser kebab-case minúsculo'),
  name: z.string().min(1).max(200),
  variables: z.record(variableNameSchema, z.string()).default({}),
  start: blockId,
  blocks: z.record(blockId, blockSchema).refine((blocks) => Object.keys(blocks).length > 0, {
    message: 'o fluxo precisa de pelo menos um bloco',
  }),
});

export type Block = z.infer<typeof blockSchema>;
export type Flow = z.infer<typeof flowSchema>;
export type FlowInput = z.input<typeof flowSchema>;

/** Todas as referências de saída de um bloco, com o caminho do campo (para mensagens de erro). */
export function outgoingRefs(block: Block): Array<{ field: string; target: string }> {
  switch (block.type) {
    case 'message':
    case 'ask':
    case 'set':
      return block.next ? [{ field: 'next', target: block.next }] : [];
    case 'condition':
      return [
        ...block.branches.map((branch, i) => ({ field: `branches.${i}.next`, target: branch.next })),
        ...(block.else ? [{ field: 'else', target: block.else }] : []),
      ];
    case 'webhook':
      return [
        ...(block.next ? [{ field: 'next', target: block.next }] : []),
        ...(block.onError ? [{ field: 'onError', target: block.onError }] : []),
      ];
    case 'end':
      return [];
    default:
      return assertNever(block);
  }
}

export type FlowIssue = { path: string; message: string };

/** Valida forma (Zod) e grafo. Lança `FLOW_INVALID` com todos os problemas encontrados. */
export function parseFlow(input: unknown): { flow: Flow; warnings: FlowIssue[] } {
  const parsed = flowSchema.safeParse(input);
  if (!parsed.success) {
    const issues: FlowIssue[] = parsed.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    throw new AppError('FLOW_INVALID', 'Fluxo inválido', issues);
  }

  const flow = parsed.data;
  const errors = graphErrors(flow);
  if (errors.length > 0) throw new AppError('FLOW_INVALID', 'Fluxo inválido', errors);

  return { flow, warnings: unreachableWarnings(flow) };
}

function graphErrors(flow: Flow): FlowIssue[] {
  const errors: FlowIssue[] = [];
  if (!Object.hasOwn(flow.blocks, flow.start)) {
    errors.push({ path: 'start', message: `bloco inicial "${flow.start}" não existe` });
  }
  for (const [id, block] of Object.entries(flow.blocks)) {
    for (const ref of outgoingRefs(block)) {
      if (!Object.hasOwn(flow.blocks, ref.target)) {
        errors.push({ path: `blocks.${id}.${ref.field}`, message: `aponta para bloco inexistente "${ref.target}"` });
      }
    }
  }
  return errors;
}

function unreachableWarnings(flow: Flow): FlowIssue[] {
  const seen = new Set<string>();
  const stack = [flow.start];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    const block = flow.blocks[id];
    if (block) stack.push(...outgoingRefs(block).map((ref) => ref.target));
  }
  return Object.keys(flow.blocks)
    .filter((id) => !seen.has(id))
    .map((id) => ({ path: `blocks.${id}`, message: 'bloco inalcançável a partir do início' }));
}
