# NSI-36 — PROJETOS (GEP – Gestão Estratégica de Projetos): base do módulo

**Situação:** base em construção na branch `feature/nsi36-projetos-gep`, por ordem do Bruno (15/12/2026: "adiante tudo o que
der sem o Pedro"). **Sem publicação e sem merge na `main`.** Todo o resto do módulo está "aguardando Pedro".
**Data:** 15/12/2026.

## 1. O que se sabe (e de onde)

| Fato | Fonte |
|---|---|
| O SIGA ganhou, na **v39.48**, um módulo "PROJETOS (GEP)", de gestão de projetos | card NSI-36 do Cadence; `docs/planos/fase2-facilities.md`, seção 17 |
| GEP = Gestão Estratégica de Projetos | pedido do Bruno de 15/12/2026 |
| É da área de Facilities do Departamento Condomínio, como o resto do SIGA | `docs/planos/fase2-facilities.md`, seção 0 |
| Fica no Pulso, com o mesmo login e o mesmo menu | G1 e G8, respondidas pelo Tadeu em 06/11/2026 |

**O que não temos:** o HTML ou o backup da v39.48 (só v39.30 e v39.45 estão na máquina). A v39.45 não tem o módulo, e
nenhum PDF de referência (auditoria, PMBOK da v39.27, fluxo dos rateios) fala dele. Não há, portanto, **nenhuma regra do
GEP** para ler.

**Parente possível, sem confirmação:** o "Cronograma de Implementação" da v39.30 (legado oculto; `fase2-facilities.md`,
seção 9.2) acompanhava compromissos com prazo, origem e situação. Pode ser o antecessor do GEP, mas nada confirma. **Nenhuma
regra dele foi trazida** (pergunta GEP-1).

## 2. Desenho do módulo

Cada item diz de onde vem: **[Pulso]** = convenção que todo módulo do Pulso segue (CLAUDE.md, plano da Fase 2, seção 13);
**[aguardando Pedro]** = depende da resposta e não foi feito.

### 2.1 Telas

| Tela | O que mostra | Origem |
|---|---|---|
| **Projetos** (`/projetos`) | lista com filtro por situação (ativos, arquivados, todos) e busca pelo nome; "Novo projeto" para quem pode criar | [Pulso] |
| **Novo projeto** (`/projetos/novo`) | nome e descrição | [Pulso] |
| **Projeto** (`/projetos/:id`) | nome, descrição, situação, quem criou e quando; editar (com a versão lida); arquivar e reativar com justificativa; histórico (trilha) | [Pulso] |
| Etapas, tarefas, marcos, prazos, responsáveis, avanço, painel, relatórios | — | **[aguardando Pedro]** (GEP-2 a GEP-6) |

Todas as telas avisam que o módulo está em construção e que o resto depende das respostas do Pedro.

### 2.2 Dados

| Tabela | Campos | Origem |
|---|---|---|
| `projetos` | `id`; `nome` (1 a 120 caracteres); `descricao` (até 4.000, opcional); `situacao` (`ATIVO` ou `ARQUIVADO`); `motivo_situacao` (a justificativa do último arquivamento ou reativação); `versao`; `criado_em`, `criado_por`, `atualizado_em`, `atualizado_por` | [Pulso]: id numérico, quem e quando, nada apagado, versão para gravação concorrente |
| Etapas, tarefas, responsáveis, datas, custos, anexos, vínculo com cliente/área | — | **[aguardando Pedro]** (GEP-2, GEP-3, GEP-8) |

### 2.3 Regras desta base

| # | Regra | Origem |
|---|---|---|
| GEP-B1 | Permissão como dado: módulo `projetos` com as ações **ver, criar e editar**. A autorização é conferida no servidor, em toda rota | [Pulso] (CLAUDE.md, seção 3) |
| GEP-B2 | **Nenhum perfil oficial recebe a permissão.** O ADMIN cria ou altera um perfil pela tela (dupla aprovação, K06) quando se souber quem usa | **[aguardando Pedro]** (pergunta 12 do `perguntas-pedro.md`) |
| GEP-B3 | Nada é apagado: o projeto é **arquivado** (e pode ser reativado), sempre com justificativa de 10 a 500 caracteres | [Pulso] ("anular com justificativa", plano da Fase 2, seção 13) |
| GEP-B4 | Toda gravação vai para a trilha append-only, na mesma transação, com o antes e o depois | [Pulso] |
| GEP-B5 | Gravação com a versão lida: se outra pessoa gravou antes, recusa e pede para recarregar | [Pulso] |
| GEP-B6 | Criar, editar, arquivar e reativar **não** passam pela fila de aprovação (como os lançamentos do mês): basta a permissão, e a trilha registra | [Pulso], provisório: **[aguardando Pedro]** (GEP-5) |
| GEP-B7 | Projeto arquivado não é editado; para mudar, reativa antes | [Pulso] |
| GEP-B8 | O nome não precisa ser único (não se sabe se dois projetos podem ter o mesmo nome) | **[aguardando Pedro]** (GEP-2) |

Nenhuma constante de negócio entra no código: situações além de ativo/arquivado, prazos de atraso, faixas de atenção e
listas de categoria ficam para quando houver regra, e aí como parâmetro com vigência.

## 3. O que esta base entrega

- Catálogo: módulo `projetos` (ver, criar, editar), sem permissão em nenhum perfil oficial.
- Migração `projetos` (tabela nova; não toca em dado existente, DA-50), coberta pelo teste de migração sobre base preenchida.
- Núcleo `src/server/core/projetos/` (regras GEP-B3 a B7), repositórios Prisma e em memória, API `/api/projetos`.
- Telas `/projetos`, `/projetos/novo` e `/projetos/:id`, com o item "Projetos" no menu só para quem tem "ver".
- Testes: unitários do núcleo (`tests/unit/core/nsi36-projetos.test.js`), integração no MySQL sobre a composição real
  (`tests/integration/nsi36-projetos-http.test.js`) e E2E no Edge (`tests/e2e/nsi36-projetos.spec.js`): quem **não** tem a
  permissão (sem menu, telas negadas, API 403) e, com a permissão dada ao OPERADOR pela fila (o admin2 aprova; a matriz
  volta ao fim), criar, alterar, arquivar e reativar pela tela.

## 4. Aguardando Pedro (não feito, de propósito)

Perguntas novas, juntadas ao `docs/perguntas-pedro.md` em 16/12/2026 como perguntas 15 a 23 (a pergunta 12, "o que o módulo
faz e quem usa?", já estava):

- **GEP-1.** O GEP substitui o antigo "Cronograma de Implementação" do SIGA (compromissos com prazo, origem e situação), ou é
  outra coisa?
- **GEP-2.** Que informações um projeto tem? Por exemplo: responsável (usuário do sistema ou texto), datas previstas e
  reais, orçamento e custo, cliente, área ou grupo ligado, prioridade, categoria. Dois projetos podem ter o mesmo nome?
- **GEP-3.** Um projeto tem etapas, tarefas ou marcos? Cada um com prazo e responsável? Existe percentual de avanço? Se
  existe, como é calculado?
- **GEP-4.** Quais são as situações de um projeto (ex.: planejado, em andamento, concluído, cancelado), quem muda e quando um
  projeto ou tarefa conta como atrasado ou em atenção?
- **GEP-5.** Criar, alterar ou encerrar um projeto precisa da aprovação de outra pessoa, ou basta registrar quem fez?
- **GEP-6.** Que saídas o GEP precisa: Excel, PDF, painel na tela inicial, envio por e-mail ou WhatsApp?
- **GEP-7.** Os projetos que já estão no SIGA (v39.48 em diante) precisam ser trazidos para o Pulso? Em que chave do backup
  eles ficam?
- **GEP-8.** O projeto guarda anexos (documentos, fotos, orçamentos)? (Liga à base comum de anexos da Fase 2, F1.)
- **GEP-9.** Todos que acessam o módulo veem todos os projetos, ou há projetos restritos (por área, cliente ou pessoa)?

Também depende do Pedro o HTML ou o backup da v39.48 (pergunta 9 do `perguntas-pedro.md`).

## 5. Fluxo

Plano (este arquivo, 1º commit) → código + testes → `npm run ci` verde → revisão independente e do harness → Trilha A–K
(`docs/auditoria/nsi36.md`). Em 17/12/2026 o Bruno mandou levar a base ao ar: merge na `main` com a tag
`checkpoint/nsi36-base-approved` e publicação no CT105 depois do "pode publicar" dele. As regras do módulo entram em
entregas novas, depois das respostas do Pedro.
