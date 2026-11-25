# fluxo-engine

Motor de execução de **fluxos conversacionais** (chatbots): você descreve o fluxo em JSON, o motor
conduz cada conversa por ele — mensagens, perguntas com opções, condições, chamadas HTTP — e
retoma exatamente de onde parou quando chega a próxima resposta.

Backend puro em TypeScript (Fastify + Zod), sem canal acoplado: quem chama a API decide como
entregar as mensagens (WhatsApp, web chat, CLI).

> **Este repositório também é um estudo de caso de desenvolvimento assistido por IA.** O código
> foi escrito com o Claude Code seguindo um processo explícito — instruções para agentes, skills,
> spec → plano → implementação → revisão — e todos esses artefatos estão versionados aqui. Veja
> [Como este projeto foi construído](#como-este-projeto-foi-construído).

## Em 30 segundos

```bash
nvm use            # Node 22
yarn install
yarn dev           # http://localhost:3000
```

```bash
# registra o fluxo de exemplo
curl -s localhost:3000/v1/flows -H 'content-type: application/json' -d @examples/lead.json

# inicia uma conversa
curl -s -X POST localhost:3000/v1/flows/qualificacao-lead/sessions
# → {"sessionId":"…","status":"awaiting_reply","messages":[{"text":"Olá! …"},{"text":"Como você se chama?"}]}

# responde
curl -s localhost:3000/v1/sessions/<sessionId>/replies -H 'content-type: application/json' -d '{"text":"Ana"}'
# → {"status":"awaiting_reply","messages":[{"text":"Prazer, Ana! Quantas pessoas…","choices":["1-10","11-50","51+"]}]}
```

Um fluxo é um mapa de blocos ligados por `next`:

```json
{
  "id": "boas-vindas",
  "name": "Boas-vindas",
  "start": "nome",
  "blocks": {
    "nome":   { "type": "ask", "text": "Como você se chama?", "saveAs": "nome", "next": "plano" },
    "plano":  { "type": "ask", "text": "Qual plano, {{nome}}?", "saveAs": "plano", "choices": ["Básico", "Pro"], "next": "rotear" },
    "rotear": { "type": "condition", "branches": [{ "when": { "var": "plano", "op": "eq", "value": "pro" }, "next": "vip" }], "else": "fim" },
    "vip":    { "type": "end", "text": "Um especialista vai te chamar. 🚀" },
    "fim":    { "type": "end", "text": "Obrigado, {{nome}}!" }
  }
}
```

Blocos: `message`, `ask`, `set`, `condition`, `webhook`, `end` — referência em
[`docs/blocos.md`](docs/blocos.md). Fluxo completo com webhook e fallback em
[`examples/lead.json`](examples/lead.json).

## API

| Método e rota | Faz |
|---|---|
| `POST /v1/flows` | Valida e registra um fluxo (`422` lista **todos** os problemas) |
| `GET /v1/flows/:id` | Retorna o fluxo |
| `POST /v1/flows/:id/sessions` | Inicia uma conversa (`{ variables? }`) |
| `POST /v1/sessions/:id/replies` | Envia a resposta do usuário (`{ text }`) |
| `GET /v1/sessions/:id` | Estado da sessão |

Erros sempre em `{ error: { code, message, details? } }`.

## Destaques técnicos

- **Motor puro.** `src/engine/` não faz I/O; HTTP, relógio e ids entram por portas. A fronteira é
  **verificada por lint** — importar `node:*` ou `fastify` no motor quebra o build.
- **Fluxo é dado, não código.** Condições declarativas; nenhum `eval` ou sandbox.
- **Validação de grafo** na entrada: toda referência `next`/`else`/`onError` precisa existir;
  blocos inalcançáveis geram aviso.
- **Execução sempre finita e com teto**: passos, webhooks e tamanho de variável por chamada.
- **Webhook endurecido contra SSRF**: só http/https, bloqueio de IPs internos inclusive após DNS,
  sem seguir redirect, timeout, limite de corpo, e valores interpolados na URL codificados.
- **Concorrência**: respostas simultâneas na mesma sessão são serializadas (provado por teste).
- 103 testes (Vitest), `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`.

Arquitetura e decisões (com alternativas descartadas) em [`docs/arquitetura.md`](docs/arquitetura.md).

## Como este projeto foi construído

O processo é o mesmo que uso no dia a dia com agentes de código, aplicado a um projeto pequeno o
suficiente para ser lido inteiro.

| Artefato | Onde | O que mostra |
|---|---|---|
| Instruções para agentes | [`AGENTS.md`](AGENTS.md), [`CLAUDE.md`](CLAUDE.md) | Princípios invioláveis, arquitetura, comandos e fluxo de trabalho — escritos **antes** do código. `CLAUDE.md` importa o `AGENTS.md`, então qualquer agente (Claude, Codex, Copilot, Cursor) lê a mesma fonte. |
| Skills | [`.claude/skills/`](.claude/skills/) | Guias carregados sob demanda: `new-block` (checklist dos 5 lugares que um bloco novo toca), `testing` (fakes > mocks), `typescript`, `review` (revisão em ângulos com verificação). |
| Guard-rails executáveis | [`.oxlintrc.json`](.oxlintrc.json), [`.claude/settings.json`](.claude/settings.json) | Fronteiras de camada como regra de lint; comandos de verificação liberados e `git push` negado ao agente. |
| Spec | [`docs/specs/`](docs/specs/) | Objetivo, fora de escopo, decisões e alternativas — aprovada antes do plano. |
| Plano | [`docs/plans/`](docs/plans/) | 9 tarefas com checkbox, critério de pronto e **desvios registrados** (ex.: onde as portas ficaram e por quê). |
| Revisão | [`docs/reviews/`](docs/reviews/) | 7 ângulos → 14 candidatos → cada um provado por teste **antes** de corrigir. 8 confirmados, 2 plausíveis registrados, 4 descartados com justificativa. |
| Histórico | `git log` | Um commit por etapa: estrutura → guias → spec → plano → motor → infra → API → correções da revisão. Commits com co-autoria da IA. |

Dois achados da revisão que ilustram por que o processo existe:

- **R1 🔴** — os testes passavam, mas um `set` em ciclo (`{{x}}{{x}}`) dobrava a variável até
  derrubar o processo. `MAX_STEPS` limitava passos, não estado.
- **R7 🟠** — a "definição de pronto" era `yarn check`… que no Yarn 1 é um **comando nativo** e
  respondia `success` sem rodar nada. Um verde falso para humanos e agentes. Pego ao comparar a
  saída esperada (contagem de testes) com a real.

Esses artefatos são versões limpas, escritas do zero para este projeto, do processo que aplico
em projetos profissionais (cujo código não é público).
O processo completo, com templates, está no
[ai-dev-playbook](https://github.com/pedroperesx/ai-dev-playbook).

## Desenvolvimento

```bash
yarn verify        # typecheck + lint (inclui fronteiras) + testes — a definição de pronto
yarn test:watch
yarn vitest run -t "webhook"
```

## Próximos passos

- Persistência em Postgres (nova implementação de `FlowRepository`/`SessionRepository`) com
  versão otimista, liberando múltiplas instâncias.
- Autenticação da API (pré-requisito de deploy — P2 da revisão).
- Fechar DNS rebinding conectando no IP já validado (P1 da revisão).
- Bloco `wait` (pausa temporizada) e follow-up por inatividade.

## Licença

[MIT](LICENSE)
