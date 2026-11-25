# fluxo-engine — orientação para agentes

Este arquivo é lido por qualquer agente de código (Claude Code, Codex, Copilot, Cursor) que trabalhe
neste repositório. Ele descreve **o que não muda rápido**: propósito, princípios, arquitetura,
comandos e o fluxo de trabalho. Para detalhes que mudam rápido (nomes de função, rotas exatas),
confie no código.

## Idioma

Converse com o usuário em **português (Brasil)**. Documentação em português; identificadores de
código em inglês.

## O que é

Um **runtime backend** que executa fluxos conversacionais (chatbots) descritos em JSON. Um fluxo é
um grafo de blocos (`message`, `ask`, `set`, `condition`, `webhook`, `end`). O motor anda pelo
grafo até precisar da resposta do usuário (`ask`) ou terminar, devolve as mensagens a enviar e
persiste a sessão. A próxima resposta retoma do ponto exato onde parou.

Não há front-end nem canal acoplado: quem chama a API decide como entregar as mensagens
(WhatsApp, web chat, CLI).

## Princípios (não violar)

1. **O motor é puro.** `src/engine/` não faz I/O. Tudo que toca o mundo (HTTP, relógio, ids)
   entra por portas declaradas em `src/engine/ports.ts`. Isso é **verificado por lint**: importar
   `node:*`, `fastify` ou camadas externas dentro de `engine/` quebra o `yarn lint`.
2. **Fluxo é dado, não código.** Nada de `eval`, `new Function` ou sandbox de scripts. Condições
   são comparações declarativas. Se um caso pedir código arbitrário, ele vira um bloco novo
   (ver skill `new-block`) ou um `webhook`.
3. **Valide na borda, confie no núcleo.** Todo fluxo passa pelo schema Zod (`engine/flow-schema.ts`)
   e pela validação de grafo (referências `next` existentes, bloco inicial existe) **antes** de ser
   aceito. O motor assume um fluxo válido.
4. **Execução é finita.** Todo `runFlow` tem limite de passos (`MAX_STEPS`); um fluxo em loop
   falha a sessão com erro explícito, nunca trava o processo.
5. **Webhooks são hostis por padrão.** Só `http:`/`https:`, sem hosts privados/loopback, com
   timeout. Falha de webhook segue o ramo `onError` (ou falha a sessão) — nunca é engolida.

## Arquitetura

```
src/
├── shared/          # erros e utilitários sem dono. FOLHA.
├── config/          # env validado por Zod. FOLHA.
├── engine/          # núcleo PURO: schema do fluxo, interpolação, condições, runFlow, portas.
├── modules/chat/    # casos de uso: startSession, replyToSession. Orquestra engine + repositórios.
├── infrastructure/  # implementações das portas: repositórios em memória, cliente HTTP seguro.
└── http/            # Fastify: rotas, mapeamento de erros, composition root (main.ts / app.ts).
```

**Regra de dependência** (de fora para dentro): `http → modules → engine → shared`.
`infrastructure` implementa as portas declaradas em `engine/ports.ts` e só é ligada aos casos de uso no composition root
(`src/http/app.ts`). Verificado por `no-restricted-imports` em `.oxlintrc.json`.

## Comandos

```bash
yarn install
yarn dev            # servidor com reload (porta em PORT, padrão 3000)
yarn typecheck      # tsc --noEmit — meta: 0 erros
yarn lint:strict    # oxlint sem warnings (inclui as fronteiras de camada)
yarn test           # vitest run
yarn verify          # os três acima — é a definição de pronto
yarn vitest run tests/engine/run-flow.test.ts   # um arquivo
yarn vitest run -t "loop"                       # filtra por nome
```

## Fluxo de trabalho

1. **Mudança não trivial começa por uma spec** em `docs/specs/AAAA-MM-DD-<tema>-design.md`:
   objetivo, fora de escopo, decisões e alternativas descartadas.
2. **Spec aprovada vira plano** em `docs/plans/AAAA-MM-DD-<tema>-plan.md`: tarefas pequenas, cada
   uma com arquivos tocados, teste que prova e critério de pronto.
3. **Implemente tarefa a tarefa**, teste junto com o código (não depois). Rode `yarn verify` ao
   fim de cada tarefa.
4. **Revise antes de fechar**: a revisão segue a skill `review` e o relatório fica em
   `docs/reviews/`.
5. **Commits só quando o usuário pedir** na mensagem atual. Preparar diff/stage é ok.

## Onde olhar

- `docs/arquitetura.md` — camadas, ciclo de vida da sessão, decisões.
- `docs/blocos.md` — referência de cada tipo de bloco.
- `docs/specs/`, `docs/plans/`, `docs/reviews/` — histórico do processo (por que as coisas são
  como são).
- `.claude/skills/` — guias contextuais: `new-block`, `testing`, `typescript`, `review`.
