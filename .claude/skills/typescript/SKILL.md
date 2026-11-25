---
name: typescript
description: Estilo de TypeScript do fluxo-engine. Leia antes de escrever ou modificar qualquer arquivo .ts do projeto, e ao revisar código.
---

# TypeScript no fluxo-engine

O `tsconfig` é estrito de propósito (`strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`). Não afrouxe — ajuste o código.

## Regras

- **Tipos derivam do schema.** Tipos de fluxo vêm de `z.infer<typeof ...>` em
  `engine/flow-schema.ts`. Não declare uma interface paralela que pode divergir.
- **Unions discriminadas + `switch` exaustivo** com `assertNever` (em `shared/`). Isso transforma
  "esqueci um caso" em erro de compilação.
- **Erros esperados são `AppError`** (`shared/errors.ts`) com `code` estável. A camada HTTP mapeia
  `code` → status. Não lance `Error` genérico para condição de negócio.
- **Sem `any`** (lint bloqueia). Para dado externo use `unknown` e valide com Zod.
- **Sem classes onde uma função basta.** Classes só para implementações de porta com estado
  (repositórios, clientes).
- **Imports de tipo** com `import type` (`verbatimModuleSyntax` exige).
- **Nomes**: arquivos `kebab-case.ts`; funções verbo + objeto (`runFlow`, `validateFlowGraph`).
- **Comentários explicam o porquê**, não o quê. Uma linha de JSDoc em funções exportadas não óbvias.

## Anti-padrões que já evitamos

- `as` para "calar" o compilador — se precisar, a modelagem está errada.
- `!` (non-null assertion) em acesso a `Record`/array — trate o `undefined`.
- Mutação de `state` recebido por parâmetro: devolva um novo objeto.
