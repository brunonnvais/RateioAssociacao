# Trilha de Validação TI Serbom (v1.1) — NSI-36, base do módulo PROJETOS (GEP)

**Escopo:** a branch `feature/nsi36-projetos-gep`, sobre a `main` com a `checkpoint/servidor-lustoza-approved` (que contém
a `3ac9bde`, no ar no CT105). Plano em `docs/planos/nsi36-projetos-gep.md`. Sem regra do SIGA: só nome, descrição e
situação; o resto aguarda o Pedro.

Data: 17/12/2026. Auditor: Claude Code, autor do código. **Merge e preparo da publicação por ordem do Bruno em
17/12/2026; a instalação no CT105 aguarda o "pode publicar" dele.** Trilha curta.

## 1. Parecer
**Aprovada para merge**, com as condições cumpridas:
1. `npm run ci` completo, num comando só, verde sobre o código final (seção 4);
2. revisão independente sem Crítico nem Alto, e revisão do harness com os três achados corrigidos (seção 3).

## 2. Blocos A a K
| Bloco | Situação | Evidência |
|---|---|---|
| A. Integridade e rastreabilidade | ✅ | Plano no 1º commit, commits na branch, merge `--no-ff`, tag e `CHANGELOG.md` |
| B. Segurança | ✅ | As 7 rotas `/api/projetos*` exigem a permissão antes de ler o corpo; o núcleo confere de novo. Sem permissão, um id inexistente também dá 403 (não revela se existe). DOM com `el()`, sem `innerHTML` |
| C. Dados pessoais | ✅ | Nada novo; testes só com dados fictícios |
| D. Acesso e auditoria | ✅ | Módulo `projetos` (ver, criar, editar) no catálogo; **nenhum perfil oficial recebe** (`seed.js` sem mudança). Trilha na mesma transação (NSI36-06). Histórico: quem edita o módulo ou tem "Auditoria × ver" |
| E. Persistência e continuidade | ✅ | Tabela nova `projetos`; concorrência pela versão (`updateMany where {id, versao}`) |
| F. Cálculos | ✅ | Nenhum cálculo muda (revisão independente, item 1) |
| G. Qualidade | ✅ | NSI36-01 a 06 (unidade), NSI36-IT-01/02 (MySQL, composição real), NSI36-E2E-01/02 (Edge); contagens do catálogo ajustadas (23 módulos, 46 caixas) |
| H. Operação | ✅ | Aviso "Módulo em construção" nas três telas; guias sem mudança (o módulo não tem perfil oficial) |
| I. Documentação | ✅ | Plano, esta Trilha, `CHANGELOG.md`, `estado-da-arquitetura.md`, `fase2-facilities.md`, `perguntas-pedro.md` (15 a 23) |
| J. Migração | ✅ | `20261216120000_nsi36_projetos` só cria a tabela; DA-50 sobre base preenchida, que agora tem um projeto criado, arquivado e reativado (`popular-base.js`) |
| K. Padrão TI Serbom | ⚠️ | K12 continua (DA-37) |

## 3. Revisões
**Independente (outro agente, só leitura), 17/12:** nada do rateio mudou (nenhum arquivo de G3, G1+G2, ABL, gerador,
lixo, demonstrativos, parâmetros, competências, ajustes ou aprovações; migration e `schema.prisma` só acrescentam; seed e
oráculo intactos) e o módulo fica invisível sem a permissão (menu `hidden` + `data-permission`, API 403, telas negadas
sem dado). **Nenhum Crítico nem Alto.** Duas observações baixas: o histórico de quem só vê (tratada abaixo, H2) e a lista
sem paginação (aceita: volume pequeno; paginar quando o módulo crescer).

**Harness (`/code-review high`), 17/12:**

| # | Achado | Tratamento |
|---|---|---|
| H1 | A base preenchida do DA-50 não tinha projeto: a próxima migration falharia o teste | **Corrigido:** `popular-base.js` cria, arquiva e reativa um projeto, com a permissão dada pela fila (outro ADMIN aprova) |
| H2 | Quem só tem "ver" recebia 403 no histórico do projeto | **Corrigido na tela:** o histórico só aparece para quem o servidor deixa ler (editar o módulo ou "Auditoria × ver"), como nos cadastros |
| H3 | A lista podia mostrar a resposta de uma busca anterior | **Corrigido:** só a última requisição troca a lista; "Novo projeto" some se a lista falha |

## 4. Portão
`npm run ci` sobre o código final, 17/12/2026, num comando só: lint, formato, segredos, unidade **572/572** (com
cobertura), integração **79/79** (DA-50 da `20261216120000_nsi36_projetos` incluído), E2E **72/72** e `npm audit` ok. Uma
rodada anterior teve 2 E2E de rateio (`e1-cadastros` competência ABL, `e5-gerador-lixo` lixo) estourando o tempo; isolados
passaram 5 de 5, eles rodam antes dos E2E do módulo novo e não tocam em nada dele; a rodada seguinte, completa, passou.

## 5. Publicação no CT105
"Pode publicar" do Bruno em 17/12/2026. No ar às 09:48 (`checkpoint-nsi36-base-approved`), com cópia antes conferida,
ninguém usando, uma migração e os dados antigos idênticos tabela a tabela. Registro completo em
`docs/auditoria/servidor-lustoza.md`, seção 4.

---

# Trilha de Validação TI Serbom (v1.1) — NSI-36, regras do GEP (SIGA v39.68)

**Escopo:** a branch `feature/nsi36-gep-regras`, sobre a `main` (`01443d9`, com a `checkpoint/nsi36-base-approved`).
Commits `f3dd1be` (plano e lacunas), `4c764ef` (servidor), `5ce1f6b` (telas), `da437b5` (correções da revisão), `4f6277e` (mysql2). Plano em
`docs/planos/nsi36-projetos-gep.md`, seção 6 (respostas GEP-1 a GEP-9 tiradas do SIGA v39.68, com as linhas citadas).

Data: 30/12/2026. Auditor: Claude Code, autor do código. Trabalho autorizado pelo Bruno em 30/12 (13:50). **Sem merge na
`main`, sem publicação, sem banco de servidor e sem dar o módulo a perfil nenhum:** isso fica para o Bruno.

## 1. Parecer
**Pronta para o Bruno revisar**, com as condições cumpridas:
1. `npm run ci` completo, num comando só, verde sobre o código final (seção 4);
2. revisão independente sem Crítico nem Alto; os quatro achados médios e os baixos com correção foram corrigidos com teste (seção 3).

## 2. Blocos A a K
| Bloco | Situação | Evidência |
|---|---|---|
| A. Integridade e rastreabilidade | ✅ | Plano e lacunas no 1º commit; um commit por parte; respostas do SIGA citadas por linha (o trecho do SIGA não vai ao Git: tem nomes e a lista real de projetos) |
| B. Segurança | ✅ | Todas as rotas `/api/projetos*` exigem a permissão antes de ler o corpo e o núcleo confere de novo; importar exige criar **e** editar; saídas exigem ver. Planilha: só leitura, fórmulas não avaliadas, leitura limitada a 5.100 linhas × 52 colunas (GEP-19). Excel gerado com células de texto (sem injeção de fórmula); `.eml` com cabeçalhos fixos e assunto RFC 2047, sem destinatário. DOM com `el()`, sem `innerHTML`; CSP intacta (barras do cronograma por `style.setProperty`) |
| C. Dados pessoais | ✅ | Testes só com dados fictícios (GEP-9xx, nomes inventados); o Pulso não envia nada (pauta: copiar, imprimir ou baixar `.eml`) |
| D. Acesso e auditoria | ✅ | Mesmo módulo `projetos` (ver, criar, editar); **nenhum perfil oficial recebe** (`seed.js` sem mudança). Toda mudança (campos, status, etapa, diário, importação) vai para a trilha na mesma transação, com evento "Projeto concluído/reaberto" e "Importado da planilha X" |
| E. Persistência e continuidade | ✅ | Toda gravação sobe a versão do projeto (`updateMany where {id, versao}`); a importação refaz o plano dentro da transação e falha inteira se algo mudou. Nada se apaga: projeto arquiva, registro do diário anula com justificativa (DA-88) |
| F. Cálculos | ✅ | Avanço = arredonda(Σ peso × % ÷ 100), fase, status sugerido e pauta pela ordem do SIGA (GEP-01 a 17). **Zero constante de negócio:** os 7 pesos, os dias sem atualização, a janela da pauta e a assinatura são parâmetros com vigência (grupo PROJETOS), entram pela tela com aprovação; sem eles a tela diz o que falta. Dinheiro em centavos (BIGINT). Nenhum cálculo de rateio muda |
| G. Qualidade | ✅ | Unidade GEP-01 a 21 e NSI36-01 a 06; integração NSI36-IT-01 a 03 (MySQL, parâmetros pela fila, etapas, diário, saídas, importação e reimportação sem mudança); E2E NSI36-E2E-01 a 03 (Edge: status, etapa, diário, vistas, pauta, importação da planilha fictícia) |
| H. Operação | ⚠️ | Telas prontas; **antes de usar**, alguém com a permissão precisa cadastrar os parâmetros do grupo Projetos (pesos somando 100, dias, janela) e o Bruno dar o módulo a um perfil. Guias de uso ainda não escritos (aguarda o aceite) |
| I. Documentação | ✅ | Plano (seção 6), `decisoes-em-aberto.md` (DA-84 a 88), esta Trilha. `CHANGELOG.md` só quando publicar |
| J. Migração | ✅ | `20261230120000_nsi36_gep_regras` só acrescenta: colunas novas (nulas ou com padrão), duas tabelas novas e índice único que aceita os códigos nulos dos projetos antigos. DA-50 sobre base preenchida: 16/16 |
| K. Padrão TI Serbom | ⚠️ | K12 continua (DA-37) |

## 3. Revisões
**Independente (outro agente, só leitura), 30/12:** nenhuma falha de autorização, XSS nem quebra de CSP; migração só
acrescenta. **Nenhum Crítico nem Alto.**

| # | Achado | Tratamento |
|---|---|---|
| R1 (média) | A importação não usava as regras da ficha: concluir pela planilha não dava término realizado nem tirava o status manual; 100% no cronograma não concluía as etapas anteriores | **Corrigido** (`da437b5`): a importação passa por `aplicarEtapas`; projeto entregue fica sem Bloqueado/Suspenso. GEP-20 |
| R2 (média) | Planilha pequena com área declarada gigante (`A1:XFD1048576`) travava o processo na leitura | **Corrigido:** leitura limitada (5.100 linhas, colunas até AZ). GEP-19 monta o arquivo e prova (o leitor antigo passou de 40 s; o novo, 5 ms) |
| R3 (média) | Célula em % com 100% (guardada como 1) entrava como 1% | **Corrigido:** número de 0 a 1 é fração; texto "1" continua 1%. GEP-18 |
| R4 (baixa) | Dinheiro de fórmula com resto de vírgula flutuante (0,30000000000000004) era recusado e travava a importação | **Corrigido:** arredonda aos centavos quando o resto é só isso. GEP-18 |
| R5 (baixa) | "Resolver" aceitava nota e decisão | **Corrigido:** só risco e pendência. GEP-21 |
| R6 (baixa) | Colisão de código único aparece como "recarregue" (conflito) | Aceito: só a mensagem; o dado fica certo |
| R7 (baixa, docs) | DA-87 com o nome do parâmetro errado | **Corrigido** |

Durante a correção apareceu e foi corrigido um defeito novo: o arredondamento de R4 devolvia "1234.50" com ponto e o leitor
pt-BR recusava (pego pelo E2E-03 e pela conferência da planilha fictícia). Mensagem de erro com ponto duplo também corrigida.

## 4. Portão
`npm run ci` sobre o código final (`4f6277e`), 30/12/2026, num comando só: lint, formato, segredos (nenhum achado), unidade
**594/594** com cobertura (linhas 95,56%, ramos 88,17%, funções 93,59%), integração **81/81** (DA-50 da
`20261230120000_nsi36_gep_regras` incluído), E2E **73/73** e `npm audit` ok. A rodada anterior caiu só no `npm audit`: aviso
novo do `mysql2` (GHSA-f763-mv98-7rv9, high), que derruba também a `main`; atualizado para 3.27.0 em commit próprio (o
`mysql2` só é usado pelos testes; o servidor usa o Prisma).
