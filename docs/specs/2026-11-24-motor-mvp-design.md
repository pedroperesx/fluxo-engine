# Motor MVP — design

**Data:** 2026-11-24
**Status:** aprovado

## Objetivo

Um runtime que recebe um fluxo conversacional em JSON, conduz uma sessão por ele e devolve, a
cada passo, as mensagens a enviar — retomando exatamente de onde parou quando chega a próxima
resposta do usuário.

Critério de sucesso: um fluxo de exemplo (qualificação de lead com pergunta, escolha, chamada a
webhook e ramificação) roda de ponta a ponta pela API, coberto por testes, com `yarn check` verde.

## Fora de escopo (MVP)

- Editor visual, canal acoplado (WhatsApp etc.), autenticação/multi-tenant.
- Persistência em banco: o MVP usa repositórios **em memória atrás de portas**; trocar por
  Postgres é só uma nova implementação da porta.
- Espera temporizada (`wait`), follow-up por inatividade, versionamento de fluxo publicado.
- Execução de código do usuário (por princípio, não só por escopo).

## Modelo

```jsonc
{
  "id": "lead",
  "name": "Qualificação de lead",
  "variables": { "plano": "" },          // valores iniciais (string)
  "start": "boas-vindas",
  "blocks": {
    "boas-vindas": { "type": "message", "text": "Oi!", "next": "nome" },
    "nome":        { "type": "ask", "text": "Seu nome?", "saveAs": "nome", "next": "fim" },
    "fim":         { "type": "end" }
  }
}
```

**Decisão: blocos com `next` explícito, em vez de grupos + arestas.** Um mapa `id → bloco` com
`next` é mais simples de validar (cada referência é um campo), de ler em JSON e de testar.
Alternativa descartada: grupos com arestas separadas (modelo comum em builders visuais) — útil
para layout no canvas, que está fora de escopo, e dobra os lugares onde uma referência pode quebrar.

**Decisão: variáveis são strings.** Respostas de chat e templates são texto; comparações
numéricas (`gt`/`lt`) convertem na hora e falham de forma explícita (condição falsa) se o valor não
for número. Evita um sistema de tipos que o MVP não precisa.

### Blocos

| Tipo | Faz | Saídas |
|---|---|---|
| `message` | Envia texto (com `{{var}}`) | `next` (ou fim implícito) |
| `ask` | Envia pergunta e **pausa**. Na retomada salva a resposta em `saveAs`. Com `choices`, só aceita uma das opções (sem diferenciar maiúsculas) e reenvia `retryText` se inválida. | `next` |
| `set` | `variables[variable] = template` | `next` |
| `condition` | Primeiro `branch` cujo `when` é verdadeiro; senão `else` | `branches[].next`, `else` |
| `webhook` | Requisição HTTP via porta; salva corpo (ou campo via `pick`) em `saveAs` | `next`, `onError` |
| `end` | Encerra a sessão | — |

Condição: `{ "var": "plano", "op": "eq", "value": "pro" }` com
`op ∈ eq | neq | contains | gt | lt | exists`, combináveis com `{ "all": [...] }` e `{ "any": [...] }`.

## Execução

`runFlow(flow, session, input, services) → { session, outbox, trace }`

1. Se a sessão está aguardando um `ask`: valida a resposta; inválida → reenvia `retryText` e
   continua aguardando; válida → salva e segue para o `next` do `ask`.
2. Loop: executa o bloco atual; acumula mensagens; para em `ask` (status `awaiting_reply`), `end`
   ou bloco sem `next` (status `completed`).
3. **Limite de `MAX_STEPS` (100) por chamada.** Estourou → sessão `failed` com
   `FLOW_STEP_LIMIT`. Um fluxo pode ter ciclos (ex.: menu que volta), mas cada chamada precisa
   chegar a um `ask` ou ao fim.
4. `webhook` com erro (rede, timeout, status ≥ 400, host bloqueado): segue `onError` se existir;
   senão a sessão vai para `failed` com `WEBHOOK_FAILED`.

O motor é puro: recebe `services` (`httpClient`, `clock`) e nunca faz I/O direto.

## Validação na entrada

1. Schema Zod (forma de cada bloco, ids não vazios).
2. Grafo: `start` existe; todo `next`/`else`/`onError`/`branches[].next` aponta para bloco
   existente. Erros listam **todos** os problemas, não só o primeiro.

Blocos inalcançáveis geram aviso, não erro (rascunhos são comuns).

## Concorrência

Duas respostas simultâneas para a mesma sessão não podem rodar em paralelo (a segunda leria o
estado antigo e sobrescreveria a primeira). **Decisão:** fila por sessão no caso de uso
(`modules/chat`), serializando as chamadas. Com vários processos isso exigiria lock distribuído
ou versão otimista no banco — registrado como próximo passo, junto com a persistência real.

## API HTTP

| Método e rota | Corpo | Resposta |
|---|---|---|
| `POST /v1/flows` | fluxo | `201 { id, warnings }` · `422` com a lista de erros |
| `GET /v1/flows/:id` | — | fluxo |
| `POST /v1/flows/:id/sessions` | `{ variables? }` | `201 { sessionId, status, messages }` |
| `POST /v1/sessions/:id/replies` | `{ text }` | `{ status, messages }` · `409` se a sessão não espera resposta |
| `GET /v1/sessions/:id` | — | `{ status, variables, cursor }` |

Erros sempre no formato `{ error: { code, message, details? } }`.

## Segurança do webhook

Só `http:`/`https:`; bloqueia hosts literais privados, loopback e link-local (inclui
`169.254.169.254`) e `localhost`; resolve o DNS e bloqueia se o IP resolvido for privado; timeout
padrão de 5 s; corpo da resposta limitado a 1 MB. A lista permitida é configurável por env para
dev local (`WEBHOOK_ALLOW_PRIVATE=true`).
