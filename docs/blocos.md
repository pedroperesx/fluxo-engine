# Blocos

Todo texto marcado como *template* aceita `{{variavel}}`. Variável ausente vira texto vazio.
Templates não avaliam expressões — só nomes.

## `message`

Envia um texto e segue.

| Campo | Tipo | |
|---|---|---|
| `text` | template | obrigatório |
| `next` | id de bloco | opcional; sem `next` a sessão termina |

```json
{ "type": "message", "text": "Olá, {{nome}}!", "next": "menu" }
```

## `ask`

Envia uma pergunta e **pausa** a sessão (`awaiting_reply`). A próxima resposta é salva em
`saveAs` (sem espaços nas pontas) e a execução segue para `next`.

| Campo | Tipo | |
|---|---|---|
| `text` | template | obrigatório |
| `saveAs` | nome de variável | obrigatório |
| `choices` | string[] | opcional; restringe as respostas aceitas |
| `retryText` | template | opcional; enviado quando a resposta não está em `choices` |
| `next` | id de bloco | opcional |

Com `choices`, a comparação ignora maiúsculas e espaços, e a variável recebe a **opção canônica**
(`"pro"` → `"Pro"`). Resposta fora das opções: reenvia `retryText` (ou uma mensagem padrão
listando as opções) e continua aguardando — nada é salvo.

```json
{ "type": "ask", "text": "Qual plano?", "saveAs": "plano", "choices": ["Básico", "Pro"], "next": "fim" }
```

## `set`

`variables[variable] = template renderizado`. Se o resultado passar de 64 KiB a sessão falha com
`VARIABLE_TOO_LARGE`.

```json
{ "type": "set", "variable": "saudacao", "value": "Oi, {{nome}}", "next": "m" }
```

## `condition`

Segue o `next` do **primeiro** ramo cuja condição é verdadeira; senão `else`; sem `else`, termina.

```json
{
  "type": "condition",
  "branches": [
    { "when": { "var": "score", "op": "gt", "value": "70" }, "next": "vendas" },
    { "when": { "any": [{ "var": "plano", "op": "eq", "value": "pro" }, { "var": "vip", "op": "exists" }] }, "next": "vip" }
  ],
  "else": "conteudo"
}
```

| `op` | Verdadeiro quando |
|---|---|
| `eq` / `neq` | igual / diferente, ignorando maiúsculas e espaços nas pontas |
| `contains` | contém o valor, ignorando maiúsculas |
| `gt` / `lt` | maior / menor numericamente (aceita vírgula decimal); **falso** se algum lado não for número |
| `exists` | variável definida e não vazia |

`value` também é template. Combine com `{ "all": [...] }` e `{ "any": [...] }`, aninháveis.

## `webhook`

Faz uma requisição HTTP e, opcionalmente, salva a resposta.

| Campo | Tipo | |
|---|---|---|
| `url` | template | obrigatório |
| `method` | `GET` `POST` `PUT` `PATCH` `DELETE` | padrão `POST` |
| `headers` | objeto de templates | opcional |
| `body` | objeto JSON | opcional; strings internas são templates; enviado como JSON |
| `saveAs` | nome de variável | opcional |
| `pick` | caminho com pontos (`data.score`) | opcional; sem `pick` salva o corpo inteiro (JSON em texto) |
| `next` | id de bloco | opcional |
| `onError` | id de bloco | opcional |

Valores interpolados na `url` são codificados com `encodeURIComponent` — uma resposta do usuário
não consegue alterar caminho, query ou host. O texto fixo do template não é alterado.
Webhook `GET` não aceita `body` (o fluxo é recusado na validação).

**Falha** = erro de rede, timeout (5 s), status ≥ 400, redirect, resposta > 1 MB, valor salvo
maior que 64 KiB ou destino
bloqueado (loopback, rede privada, link-local/metadados de nuvem — inclusive se o DNS resolver
para eles). Com `onError` a execução segue por ele; sem, a sessão termina `failed` com
`WEBHOOK_FAILED`.

## `end`

Termina a sessão (`completed`), enviando `text` se houver.

```json
{ "type": "end", "text": "Até logo!" }
```

## Limites por chamada

| Limite | Valor | Ao exceder |
|---|---|---|
| Passos (`MAX_STEPS`) | 100 | sessão `failed`, `FLOW_STEP_LIMIT` |
| Webhooks (`MAX_WEBHOOKS_PER_RUN`) | 10 | sessão `failed`, `WEBHOOK_LIMIT` |
| Tamanho de variável (`MAX_VARIABLE_LENGTH`) | 64 KiB | `set`: `VARIABLE_TOO_LARGE`; webhook: segue `onError` |
