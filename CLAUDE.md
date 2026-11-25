@AGENTS.md

## Específico do Claude Code

- As skills em `.claude/skills/` são carregadas sob demanda. Antes de criar um tipo de bloco, use
  `new-block`; antes de escrever testes, `testing`; antes de fechar uma tarefa, `review`.
- `.claude/settings.json` libera os comandos de verificação (`yarn typecheck|lint|test|check`)
  sem pedir permissão — rode-os à vontade, e sempre antes de dizer que algo está pronto.
- Ao terminar uma tarefa do plano, marque o checkbox correspondente em `docs/plans/`.
