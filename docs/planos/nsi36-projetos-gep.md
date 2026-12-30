# NSI-36 — PROJETOS (GEP – Gestão Estratégica de Projetos): base do módulo

**Situação:** base na `main` (tag `checkpoint/nsi36-base-approved`). Em 30/12/2026 as regras do SIGA v39.68 responderam a maior parte das perguntas GEP (seção 6); a entrega das regras está na branch `feature/nsi36-gep-regras`, sem merge e sem publicação.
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

## 6. O que o SIGA v39.68 responde (30/12/2026)

**Fonte:** trecho do módulo PROJETOS (GEP) do `SIGA_v39.68.html` (SharePoint, pasta `@SIGA`), que o Bruno passou em
30/12/2026 com a ordem de seguir as regras do SIGA (NSI-36, autorizado às 13:50). O módulo nasceu na **v39.48** sobre a
planilha `GEP_Controle_Portfolio_Projetos` (abas Resumo gerencial, Portfólio GEP, Cronograma por etapas e Como utilizar).
**O trecho não entra no repositório**: tem nomes de pessoas (assinatura da pauta) e a lista de projetos reais de fábrica.
As citações `v39.68:NN` são as linhas desse trecho (661 linhas). Ele é referência de **regra**, nunca de arquitetura.

| Pergunta | O SIGA responde? | Regra (origem) | O que fica em aberto |
|---|---|---|---|
| **GEP-1** substitui o Cronograma de Implementação? | **Não** | O módulo vem da planilha GEP e fica "separado da OPERAÇÃO por enquanto (decisão do usuário, 17/11/2026)" (v39.68:2-11). Nada fala do Cronograma | **DA-84** |
| **GEP-2** informações do projeto | **Sim** | Código `GEP-NNN` sequencial (próximo número; v39.68:418-421), nome, área/local, responsável, patrocinador/aprovador, prioridade Alta/Média/Baixa (padrão Média), início e término previstos, término realizado, orçamento previsto e realizado, próxima entrega, status manual e motivo (v39.68:47-51, 321-327). Responsável e patrocinador são **texto livre** com sugestão dos nomes já usados (v39.68:309, 328). O SIGA **não** confere nome repetido; o código é que identifica | Cliente e categoria não existem no SIGA: não entram. GEP-B8 (nome repetido permitido) passa a ter origem no SIGA |
| **GEP-3** etapas, avanço | **Sim** | 7 etapas fixas, nesta ordem e peso: Abertura 5, Diagnóstico 10, Planejamento 15, Execução 50, Testes e validação 10, Entrega e encerramento 5, Pós-implantação 5 (v39.68:15-18). Cada etapa tem responsável (vazio = o do projeto), início, fim, % (0, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 100; v39.68:311), observação e data de conclusão (v39.68:51, 332-333). **Avanço** = arredonda(Σ peso × min(100, %) ÷ 100) (v39.68:74). **Fase** = 1ª etapa abaixo de 100% (v39.68:75-76). Concluir uma etapa conclui as anteriores (v39.68:386-387). Não há tarefas nem marcos fora das etapas | — |
| **GEP-4** situações e atraso | **Sim** | Situações: Não iniciado, Em andamento, Em atenção, Atrasado, Bloqueado, Suspenso, Concluído (v39.68:20). Sugestão automática, nesta ordem (v39.68:88-104): 1) **Concluído** se as etapas até Entrega e encerramento estão em 100% (v39.68:19, 77); 2) **Atrasado** se passou o término previsto ou o fim de uma etapa abaixo de 100%; 3) nenhuma etapa começada: **Em atenção** se já passou o início, senão **Não iniciado**; 4) **Em atenção** com risco ou pendência em aberto no diário; 5) **Em atenção** sem atualização há mais de 15 dias (v39.68:23); 6) senão **Em andamento**. Status manual (Bloqueado, Suspenso ou outro) com motivo vale sobre o sugerido, menos quando o sugerido é Concluído (v39.68:106-108, 373-378). Ao virar Concluído: grava o término realizado (se vazio), limpa o manual e registra "Projeto concluído"; ao deixar de ser, "Projeto reaberto" (v39.68:389-390) | Quem pode mudar: o SIGA não tem perfis. Fica GEP-B2 |
| **GEP-5** aprovação | **Sim** | Toda mudança grava direto e vai para o histórico do projeto (até 300 linhas; v39.68:71). Não há aprovação | GEP-B6 continua, agora com origem no SIGA |
| **GEP-6** saídas | **Sim** | **Pauta semanal** (v39.68:233-282): Atrasados; Bloqueados ou suspensos; Em atenção; Entregas nos próximos **7** dias (fim de etapa entre hoje e hoje + 7, abaixo de 100%); Riscos e pendências em aberto; Sem atualização há mais de 15 dias. Sai impressa, em texto para WhatsApp e em `.eml` para baixar. **Ficha do projeto** em texto para WhatsApp (v39.68:428-449). **Resumo mensal em PDF** (v39.68:450-506): indicadores, tabela, atrasados, bloqueados, riscos, concluídos no mês, decisões no mês, orçamento acima do previsto. **Excel** no layout da planilha GEP (v39.68:577-639). **Cartão na Home** (v39.68:649-661) | Assinatura da pauta: **DA-87**. O Pulso não envia nada: o WhatsApp vira texto para copiar e o e-mail vira `.eml` para baixar |
| **GEP-7** trazer os projetos do SIGA | **Em parte** | A **importação da planilha GEP** está definida (v39.68:507-576): aba Portfólio GEP (cabeçalho Código/Projeto) e aba Cronograma por etapas; o projeto casa pelo código; o % de uma etapa só sobe; célula fracionária vale × 100; Bloqueado/Suspenso viram status manual; pendência vira risco no diário; a fase/status do Portfólio conclui as etapas anteriores. A chave do backup é `prj_dados` (v39.68:12, 14) | Trazer o `prj_dados` do backup JSON (DA-82 só trata os rateios): **DA-85** |
| **GEP-8** anexos | **Não** | O SIGA não guarda anexo no projeto | **DA-86** |
| **GEP-9** quem vê o quê | **Sim** | Todos veem todos; só há filtros (status, responsável, área, prioridade, busca; v39.68:115-126) | Quem acessa o módulo: GEP-B2 (pergunta 12) |

### 6.1 Onde o Pulso não copia o SIGA (regras do Pulso valem)

| SIGA | Pulso | Origem |
|---|---|---|
| Exclui o projeto, com o diário e o histórico (v39.68:424-427) | **Arquiva** com justificativa (GEP-B3, já feito) | CLAUDE.md (nada apagado); **DA-88** |
| Apaga um registro do diário (v39.68:413-417) | **Anula** o registro com justificativa; ele continua visível, riscado | CLAUDE.md; **DA-88** |
| Pesos, 15 dias e 7 dias como constantes no código (v39.68:15-23, 234) | Parâmetros com vigência em `definitions.js` (tabela das etapas com nome, peso e "encerra o projeto"; dias sem atualização; janela da pauta), com origem `SIGA v39.68` | CLAUDE.md (zero constante de negócio) |
| Orçamento em reais com casas decimais (`number`, passo 0,01; v39.68:325, 364) | Centavos inteiros | CLAUDE.md (dinheiro em centavos) |
| Histórico do projeto limitado a 300 linhas (v39.68:71) | Trilha append-only sem limite; a ficha mostra a trilha do projeto | CLAUDE.md |
| Abre o WhatsApp e monta o e-mail (v39.68:274-277) | Texto para copiar e `.eml` para baixar; nada é enviado pelo sistema | Recado de 30/12/2026 (não enviar nada) |
| Status manual livre (qualquer situação da lista) | Igual ao SIGA, com motivo obrigatório para Bloqueado e Suspenso (o SIGA só põe o foco no motivo; v39.68:378) | [PROPOSTA] na DA-88 |

### 6.2 O que esta entrega faz

Branch `feature/nsi36-gep-regras` (a partir da `main` em 30/12/2026): campos, etapas com peso, fase, avanço, status sugerido,
status manual com motivo, diário, painel com indicadores que filtram, quadro por fase, lista, cronograma, ficha com diário e
histórico, pauta semanal, resumo mensal em PDF, Excel no layout GEP e importação da planilha com prévia. **Sem merge, sem
publicação e sem permissão para nenhum perfil** (GEP-B2). Migração só aditiva (DA-50), com teste de migração.
