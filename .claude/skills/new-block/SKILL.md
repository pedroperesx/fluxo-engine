---
name: new-block
description: Checklist para adicionar ou alterar um tipo de bloco do fluxo (message, ask, set, condition, webhook, end ou um novo). Use sempre que mexer em src/engine/flow-schema.ts, src/engine/run-flow.ts ou docs/blocos.md, ou quando o usuário pedir "um bloco que faça X".
---

# Adicionar um tipo de bloco

Um bloco novo toca **sempre os mesmos 5 lugares**. Esquecer um deles é o bug mais comum —
faça na ordem e não pule nenhum.

## 0. Precisa mesmo ser um bloco?

Antes de criar, verifique se dá para resolver com o que existe:

- Lógica de negócio externa → `webhook` + `condition`.
- Transformar valor → `set` com template (`{{nome}}`).
- Se a ideia exige executar código do usuário: **pare**. O princípio 2 do `AGENTS.md` proíbe
  `eval`/sandbox. Discuta com o usuário antes.

## 1. Schema (`src/engine/flow-schema.ts`)

- Adicione o schema Zod do bloco com `type: z.literal('<nome>')` e inclua na
  `z.discriminatedUnion('type', [...])`.
- Toda saída do bloco que aponta para outro bloco precisa ser listada em `outgoingRefs()` —
  é ela que a validação de grafo usa para garantir que nenhum `next` aponte para o vazio.
- Campos com texto para o usuário aceitam template (`{{var}}`); documente quais.

## 2. Execução (`src/engine/run-flow.ts`)

- Adicione o `case` no `switch (block.type)`. O `switch` é exaustivo (`assertNever`) — o
  typecheck falha se você esquecer.
- O handler devolve **o id do próximo bloco** ou um sinal de parada (`await` / `end`).
  Não mute `state` fora do retorno do handler.
- I/O? Declare/estenda uma porta em `src/engine/ports.ts` e receba via `services`.
  Nunca importe `node:*` ou `fetch` direto — o lint bloqueia.
- Registre um `TraceEntry` (o loop principal já faz isso; só adicione `detail` se ajudar a depurar).

## 3. Testes (`tests/engine/`)

Mínimo (use a skill `testing`):

- caminho feliz;
- cada saída alternativa (`else`, `onError`, retry);
- validação de schema rejeitando o bloco malformado;
- validação de grafo rejeitando `next` inexistente, se o bloco tiver referências.

## 4. Documentação (`docs/blocos.md`)

Uma seção por bloco: para que serve, campos, exemplo JSON, saídas e como falha.

## 5. Exemplo

Se o bloco for de uso comum, use-o em `examples/` para que apareça no README.

## Definição de pronto

`yarn verify` verde **e** os 5 itens acima feitos. Se algum foi pulado de propósito, diga qual e
por quê ao entregar.
