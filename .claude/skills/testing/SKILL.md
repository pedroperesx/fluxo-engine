---
name: testing
description: Convenções de teste do fluxo-engine (Vitest, fakes em vez de mocks, builders de fluxo, testes de API com fastify.inject). Use ao escrever ou revisar qualquer arquivo em tests/, ou ao implementar uma tarefa do plano.
---

# Testes no fluxo-engine

## Onde fica cada teste

| Camada | Pasta | Como testar |
|---|---|---|
| `engine/` | `tests/engine/` | Unitário, puro. Portas substituídas por **fakes** escritos à mão. |
| `modules/` | `tests/modules/` | Casos de uso com repositórios em memória reais + `FakeHttpClient`. |
| `http/` | `tests/http/` | `buildApp()` + `app.inject()` — sem abrir porta, sem rede. |

## Regras

1. **Fakes > mocks.** Prefira `FakeHttpClient` (em `tests/support/`) com respostas programadas a
   `vi.fn()` + `mockResolvedValue`. Fakes quebram quando o contrato da porta muda; mocks mentem.
2. **Construa fluxos com o builder** `flow()` de `tests/support/flow-builder.ts` — é curto e
   já passa pela validação real (um teste nunca roda um fluxo que a API recusaria).
3. **Um comportamento por teste**, nome descrevendo o comportamento em português:
   `it('retoma do ask e salva a resposta na variável', ...)`.
4. **Asserte o que o usuário vê**: `outbox` (mensagens), `status` da sessão e `variables`.
   O `trace` é para diagnosticar, só asserte nele quando o teste for *sobre* a ordem de execução.
5. **Sem rede, sem relógio real, sem aleatoriedade.** Ids e tempo vêm de portas (`IdGenerator`,
   `Clock`) — use as versões determinísticas de `tests/support/`.
6. **Teste o erro tão bem quanto o acerto.** Para cada `throw`/ramo de falha novo, um teste que
   o provoque e verifique o código de erro (não a mensagem).

## Comandos

```bash
yarn test                                   # tudo
yarn vitest run tests/engine/run-flow.test.ts
yarn vitest run -t "webhook"
```
