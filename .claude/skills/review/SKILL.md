---
name: review
description: Roteiro de revisão de código em múltiplos ângulos com verificação de cada achado, gerando relatório em docs/reviews/. Use ao terminar uma tarefa ou feature, antes de abrir PR, ou quando o usuário pedir "revise".
---

# Revisão em ângulos + verificação

Uma revisão única e genérica encontra os bugs óbvios e perde o resto. Este roteiro separa
**busca** (muitos ângulos, sem filtro) de **verificação** (cada achado é provado ou descartado).

## 1. Escopo

Defina o diff (`git diff main...HEAD` ou os commits da tarefa) e liste os arquivos tocados.

## 2. Busca — um ângulo por vez (em paralelo, se houver subagentes)

| Ângulo | Pergunta |
|---|---|
| A. Fronteiras | Algum dado externo entra sem passar por Zod? Algum fluxo inválido chega ao motor? |
| B. Segurança | SSRF no webhook, injeção via template, vazamento de dados entre sessões? |
| C. Concorrência | Duas respostas simultâneas na mesma sessão podem corromper o estado? |
| D. Terminação | Existe caminho que não termina ou não respeita `MAX_STEPS`? |
| E. Erros | Algum erro é engolido? Algum `code` errado sai como 500? |
| F. Contrato | A API responde o que a doc diz? Os exemplos do README funcionam? |
| G. Testes | Algum ramo novo sem teste? Algum teste que passaria com o código quebrado? |

Anote todo candidato com arquivo:linha e um **cenário concreto** (entrada → resultado errado).

## 3. Verificação

Para cada candidato: escreva o teste que reproduz **ou** leia o código até provar que não ocorre.

- Reproduziu → **CONFIRMADO**. O teste vira regressão junto com a correção.
- Não reproduziu, mas é plausível → **PLAUSÍVEL**, com o motivo.
- Provou que não ocorre → descarte (registre em uma linha, para não ser reinvestigado).

## 4. Relatório

`docs/reviews/AAAA-MM-DD-<escopo>.md`: escopo, método, achados por severidade
(🔴 crítico · 🟠 alto · 🟡 médio · 🔵 baixo) com cenário e correção, e descartados.

## 5. Correção

Corrija os confirmados com teste de regressão, rode `yarn verify` e atualize o relatório com o
status de cada item (corrigido / adiado com motivo).
