# Arquitetura

## Camadas

```mermaid
flowchart LR
  http["http/<br/>Fastify, rotas,<br/>composition root"] --> modules["modules/chat/<br/>casos de uso,<br/>fila por sessão"]
  modules --> engine["engine/<br/>runFlow, schema,<br/>condições, portas"]
  engine --> shared["shared/<br/>erros"]
  infra["infrastructure/<br/>repositórios,<br/>SafeHttpClient"] -. implementa .-> engine
  http -. liga .-> infra
```

| Camada | Pode importar | Não pode | Por quê |
|---|---|---|---|
| `engine/` | `engine/`, `shared/`, `zod` | `node:*`, `fastify`, outras camadas | Motor puro: testável sem rede, determinístico. |
| `modules/` | `engine/`, `shared/` | `http/`, `infrastructure/` | Casos de uso dependem de portas, não de implementações. |
| `infrastructure/` | `engine/`, `shared/`, `node:*` | `http/`, `modules/` | Implementa portas; não conhece quem as usa. |
| `http/` | tudo | — | Composition root: único lugar que liga portas a implementações. |
| `shared/`, `config/` | só bibliotecas | camadas de domínio | Folhas. |

A tabela não é só convenção: `.oxlintrc.json` aplica `no-restricted-imports` por diretório e
`yarn lint:strict` falha se uma fronteira for violada. Isso importa especialmente com agentes de
código, que tendem a "resolver" um problema importando o que estiver à mão — o lint transforma a
regra em feedback imediato.

## Ciclo de vida da sessão

```mermaid
stateDiagram-v2
  [*] --> running: POST /v1/flows/:id/sessions
  running --> awaiting_reply: chegou num ask
  running --> completed: end ou bloco sem next
  running --> failed: WEBHOOK_FAILED / FLOW_STEP_LIMIT
  awaiting_reply --> awaiting_reply: resposta fora das choices (retryText)
  awaiting_reply --> running: POST /v1/sessions/:id/replies
  completed --> [*]
  failed --> [*]
```

`running` só existe durante uma chamada: toda chamada termina em `awaiting_reply`, `completed`
ou `failed`.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Blocos com `next` explícito | Grupos + arestas | Menos lugares para referência quebrar; layout visual está fora de escopo. |
| Variáveis sempre string | Valores JSON tipados | Chat é texto; `gt`/`lt` convertem na hora e falham fechado. |
| Condições declarativas | Expressões/JS em sandbox | Fluxo é dado: auditável, sem superfície de execução de código. |
| `MAX_STEPS` por chamada | Detectar ciclos na validação | Ciclos com `ask` são legítimos (menus); o limite pega só os que não pausam. |
| Limites de webhooks e de tamanho de variável | Só `MAX_STEPS` | Passos limitados não bastam: estado e tráfego também precisam de teto (revisão R1/R3). |
| Fila por sessão em memória | Lock distribuído | Suficiente para 1 processo; o caminho para N processos está na spec. |
| Portas de repositório em `engine/` | Em `modules/` | Permite `implements` explícito na infraestrutura sem violar a fronteira de lint. |
| Webhook sem seguir redirect | Seguir e revalidar cada salto | Mais simples e fecha o desvio de SSRF por redirect. |

## Limites conhecidos

- Persistência só em memória (reiniciar o processo perde fluxos e sessões).
- A fila por sessão não protege múltiplas instâncias.
- O bloqueio de SSRF resolve o DNS antes do `fetch`, que resolve de novo — um DNS malicioso com
  TTL zero pode responder diferente na segunda vez (DNS rebinding). Fechar isso exige conectar no
  IP já validado; ver P1 em [`docs/reviews/2026-11-24-motor-mvp.md`](reviews/2026-11-24-motor-mvp.md).
- API sem autenticação (P2 na revisão): pré-requisito para qualquer deploy.
