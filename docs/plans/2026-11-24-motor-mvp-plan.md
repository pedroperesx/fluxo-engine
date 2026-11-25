# Motor MVP — plano de implementação

> **Para agentes:** execute tarefa a tarefa, na ordem. Cada tarefa termina com `yarn verify` verde
> e o checkbox marcado. Use as skills `typescript` e `testing` em todas; `new-block` nas tarefas 2 e 4.

**Spec:** [`docs/specs/2026-11-24-motor-mvp-design.md`](../specs/2026-11-24-motor-mvp-design.md)

**Arquitetura:** `http → modules → engine → shared`; `infrastructure` implementa portas e é ligada
no composition root (`src/http/app.ts`).

## Restrições globais

- `engine/` sem I/O (lint bloqueia `node:*`, `fastify` e camadas externas).
- Tipos do fluxo derivam do schema Zod — nenhuma interface paralela.
- Erros de negócio são `AppError` com `code` estável; HTTP mapeia `code → status`.
- Testes sem rede, relógio real ou aleatoriedade (fakes em `tests/support/`).

---

### Tarefa 1 — Base compartilhada

- [x] `src/shared/errors.ts`: `AppError(code, message, details?)` e união `ErrorCode`.
- [x] `src/shared/assert-never.ts`.
- [x] `src/config/env.ts`: `PORT`, `HOST`, `WEBHOOK_TIMEOUT_MS`, `WEBHOOK_ALLOW_PRIVATE` via Zod.

**Pronto quando:** typecheck e lint verdes.

### Tarefa 2 — Schema do fluxo e validação de grafo

- [x] `src/engine/flow-schema.ts`: schemas dos 6 blocos, `Condition` recursiva, `Flow`.
- [x] `outgoingRefs(block)` lista todas as referências de saída.
- [x] `parseFlow(input)`: Zod + grafo; lança `FLOW_INVALID` com **todos** os problemas; devolve
      `{ flow, warnings }` (avisos de blocos inalcançáveis).
- [x] `tests/support/flow-builder.ts`.
- [x] Testes: fluxo válido; bloco malformado; `start` inexistente; `next` quebrado em cada tipo de
      saída; vários erros juntos; aviso de inalcançável.

### Tarefa 3 — Templates e condições

- [x] `src/engine/template.ts`: `render('Oi {{nome}}', vars)`; variável ausente → string vazia;
      espaços tolerados (`{{ nome }}`); sem avaliação de expressão.
- [x] `src/engine/conditions.ts`: `evaluate(cond, vars)` com `eq|neq|contains|gt|lt|exists`,
      `all`, `any`. Numérico inválido → `false`.
- [x] Testes de cada operador, aninhamento e casos de borda.

### Tarefa 4 — `runFlow`

- [x] `src/engine/ports.ts`: `HttpClient`, `Clock`.
- [x] `src/engine/session.ts`: tipo `SessionState` e `newSession()`.
- [x] `src/engine/run-flow.ts`: retomada do `ask` (com `choices`/`retryText`), loop com
      `MAX_STEPS`, handlers dos 6 blocos, `trace`.
- [x] `tests/support/fakes.ts`: `FakeHttpClient`, `FixedClock`.
- [x] Testes: caminho feliz; retomada; escolha inválida → retry; condição com `else`; webhook ok
      (com `pick`); webhook erro → `onError`; webhook erro sem `onError` → `failed`; loop → `failed`
      com `FLOW_STEP_LIMIT`; resposta em sessão finalizada → `SESSION_NOT_AWAITING`.

### Tarefa 5 — Infraestrutura

- [x] `src/infrastructure/memory-repositories.ts`: `FlowRepository`, `SessionRepository`.
- [x] `src/infrastructure/safe-http-client.ts`: esquema, hosts bloqueados, DNS, timeout, limite
      de corpo.
- [x] `src/infrastructure/system.ts`: `SystemClock`, `UuidGenerator`.
- [x] Testes do bloqueio de hosts (função pura `isBlockedAddress`) e do esquema.

### Tarefa 6 — Casos de uso de chat

- [x] ~~`src/modules/chat/ports.ts`~~ → portas de repositório e `IdGenerator` foram para
      `src/engine/ports.ts`. Motivo: o lint proíbe `infrastructure → modules`; com as portas no
      domínio, a infraestrutura implementa interfaces explícitas sem violar a fronteira.
- [x] `src/modules/chat/chat-service.ts`: `registerFlow`, `startSession`, `reply`, `getSession`.
- [x] `src/modules/chat/session-queue.ts`: serializa chamadas por `sessionId`.
- [x] Testes: início com variáveis iniciais; resposta; fluxo inexistente; **duas respostas
      simultâneas não se sobrescrevem**.

### Tarefa 7 — API HTTP

- [x] `src/http/app.ts` (`buildApp(deps)`), `src/http/routes.ts`, `src/http/error-handler.ts`,
      `src/http/main.ts`.
- [x] Mapa `code → status`: `FLOW_INVALID 422`, `*_NOT_FOUND 404`, `SESSION_NOT_AWAITING 409`,
      `VALIDATION 400`, resto `500` sem vazar mensagem interna.
- [x] Testes com `app.inject()`: ciclo completo do fluxo de exemplo; 422 com lista de erros; 404;
      409; corpo inválido → 400.

### Tarefa 8 — Exemplo e documentação

- [x] `examples/lead.json` usado pelo teste de ponta a ponta.
- [x] `docs/arquitetura.md`, `docs/blocos.md`, `README.md`.

### Tarefa 9 — Revisão

- [x] Revisão com a skill `review`; relatório em `docs/reviews/`; corrigir confirmados com teste
      de regressão. → [`docs/reviews/2026-11-24-motor-mvp.md`](../reviews/2026-11-24-motor-mvp.md):
      8 confirmados e corrigidos, 2 plausíveis registrados.

> **Nota (revisão R7):** este plano dizia `yarn check`, que no Yarn 1 é um comando nativo e não
> rodava o script. Trocado por `yarn verify` acima.
