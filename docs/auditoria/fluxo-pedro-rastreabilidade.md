# Rastreabilidade: fluxo de processo dos rateios (Pedro, 11/11/2026) × Pulso

**Fonte:** "SIGA v39.43 — Processos por módulo", 6 páginas em imagem, enviado pelo Pedro em 11/11/2026. A cópia fica fora do
Git, em `docs/referencia/`, porque tem nomes de clientes. **Este documento não traz nome de cliente nem valor real**: os
clientes aparecem pelo papel na regra, e os números pelo nome do parâmetro.

**Data:** 17/11/2026. **Autor:** Claude Code, só análise (nenhum código mudou). **Base:** a `main` em
`checkpoint/e9.0.2-approved`.

**Legenda:**
- **Existe no Pulso?** sim / parcial / não.
- **Candidato:** os "não" e "parcial" são candidatos para a E9.1 ou a E10. Nada entra sem a aprovação do Bruno.
- **Regra geral (Bruno):** nas divergências, vale o código do SIGA.

## 1. Energia G1+G2 (página 1)

| Passo | Módulo | Existe? | Onde | Diferença | Proposta |
|---|---|---|---|---|---|
| Fechamento do mês: chegam as faturas (concessionária, fornecedores, manutenção) | G1+G2 | sim | Tela "Energia G1+G2" (`src/web/js/pages/g1g2-month.js`); custos por categoria com papel (`src/server/core/g1g2/calculation.js`) | — | — |
| Novo mês (mês de referência) | G1+G2 | sim | Tela "Competências" (`competences.js`, `src/server/core/competences/`) | No Pulso o mês abre em ordem, um de cada vez, para todos os rateios | — |
| Digita a Entrada de Custos (R$) | G1+G2 | sim | `g1g2-month.js` → `PUT /api/g1g2/:mes/entradas/:secao` (`g1g2-routes.js`) | Manutenção G1/G2 lançada pelo valor total × % (DA-23) | — |
| Recalcula a tarifa R$/kWh na hora | G1+G2 | sim | `src/server/core/g1g2/calculation.js` | O Pulso calcula ao abrir o resultado do mês; não há recálculo a cada tecla | — |
| **Lança ou importa (JSON) o consumo kWh por cliente** | G1+G2 | **parcial** | Digitação na mesma tela | **Não há importação de arquivo** (JSON ou outro) em nenhum rateio do Pulso (DA-28: importação só com os layouts reais) | **Candidato E10:** importação do kWh do G1+G2 com prévia + confirmar (mesma mecânica da importação do G3, seção 3), quando o Pedro mandar um arquivo real do formato que usa |
| **"Algum kWh de exibição diferente?" → exceção "kWh só de exibição (não muda o R$)"** | G1+G2 | sim | Ajuste `KWH_EXIBICAO` (DA-22): `src/server/core/g1g2/calculation.js:98-124`, política em `src/server/composition.js:227` | Igual ao fluxo: muda só o kWh mostrado; o % e o R$ seguem o kWh real. Justificativa obrigatória. Cliente sem consumo no mês: o kWh de exibição não aparece (aviso) | Falta só a pergunta da DA-22 ao gestor: qual % mostrar no PDF |
| R$ do cliente = kWh × tarifa · % sobre o total | G1+G2 | sim | `src/server/core/g1g2/calculation.js` | — | — |
| **Gastos por cliente — gráfico de rosca do mês** | G1+G2 | **parcial** | Tabela por cliente no resultado e no Excel | **Sem gráfico** (o Pulso não tem gráfico em nenhuma tela) | **Candidato E10 (baixo):** gráfico de rosca dos gastos por cliente, só na tela interna, sem nome para fora |
| Conferência: sinaleiro verde/amarelo/vermelho (só informa) | G1+G2 | sim | Painel de conferência (`conference.js`, `src/server/core/conference/conference-service.js:197`) | No Pulso, o vermelho **bloqueia** o fechamento (o SIGA só informa): decisão do plano | — |
| Gera demonstrativo por cliente | G1+G2 | sim | Tela "Demonstrativos" (`documents.js`, `e6-routes.js`): prévia por cliente, emissão pela fila (DA-34) | No Pulso a emissão passa pela aprovação | — |
| Numeração de emissão própria · só o nome do cliente; os demais como letras | G1+G2 | sim | `src/server/core/emissions/` (RA-AAAA-NNNNNN); letras sorteadas (DA-26, `documents/participation.js`) | Letras sorteadas a cada documento (o SIGA usava posição fixa, M04) | — |
| Saídas: Excel interno (aba única, todos os nomes) e PDF ao cliente | G1+G2 | sim | Excel `Rateio Energia G1+G2` (`spreadsheets/builders.js:84`); PDF `documents/g1g2-document.js` | — | — |

## 2. Energia G3, passo 1: consumo kWh (página 2)

| Passo | Módulo | Existe? | Onde | Diferença | Proposta |
|---|---|---|---|---|---|
| Fechamento do mês: relatório de rateio (kWh), aba "Informações Gerais (G3)" | G3 | sim (como entrada) | Tela "Energia G3" (`g3-month.js`) | — | — |
| Novo mês G3 | G3 | sim | Competências | — | — |
| **Importa o relatório no fim da página (prévia + confirmar)** | G3 | **não** | — | Hoje é digitação, seção por seção. O SIGA v39.45 ganhou o card de importação da planilha G3 (DA-02, atualização de 16/11) | **Candidato E10:** importação do relatório G3 com prévia em área temporária, erros por linha, confirmar ou descartar, histórico com SHA-256 (plano, seção 3.7, tabela `importacoes`; aliases de cliente, DA-30). Depende do layout real (DA-28) |
| Grava por cliente: Apoio kWh · CM kWh · SEM 1-5 · câmaras | G3 | sim | `src/server/core/g3/entries-service.js` (semanas 1 a 5, câmaras, consumos) | — | — |
| **Fonte do CM % do mês: planilha (coluna L) × regra do SIGA** | G3 | sim | Campo do mês `cmFonte` (PLANILHA, REGRA ou SIMPLES) e parâmetro `g3.cm_fonte_padrao` (DA-11); cálculo em `src/server/core/g3/calculation.js:117-143` | Igual ao fluxo. O Pulso tem também o modo simples. Padrão do mês novo = planilha (DA-11). **DA-01:** a soma dos CM % acima de 100% é proposital e **não se normaliza**: vale nas duas fontes; o excedente aparece como INFO | Confirmar com o Pedro que a "regra" do fluxo (ALVO %, ajuste entre o cliente que cede e o que recebe, câmaras pelo prefixo) é a mesma da DA-10. Parâmetros `g3.cm_pct_alvo`, `acCede`, `acRecebe`, `acPrefixo` |
| CM % oficial de cada cliente | G3 | sim | Mesmo cálculo; tabela de divisão exclusiva por relógio (`DISTRIBUICAO`, `g3/setup-catalog.js:45`) | — | — |
| Gastos por cliente + demonstrativos de consumo (kWh) | G3 | sim | Demonstrativo G3 com o consumo por câmara e a área de apoio (`documents/g3-document.js:83-87`) | O fluxo separa o demonstrativo de consumo (passo 1) do de valores (passo 2). No Pulso é **um só PDF** por cliente, com as duas partes | — |
| **Saída: relatório Excel G3 (padrão do Rateio de Lixo)** | G3 | **parcial** | Excel `Rateio Financeiro G3` (`spreadsheets/builders.js:156`) | O Pulso tem uma aba única, de valores. Não há um relatório de kWh separado no formato do Excel do lixo | **Candidato E9.1/E10 (baixo):** aba "Consumo kWh" no mesmo Excel G3, com apoio, CM, SEM 1-5 e câmaras por cliente. Confirmar com o Pedro o leiaute |

## 3. Energia G3, passo 2: valores R$ (página 3)

| Passo | Módulo | Existe? | Onde | Diferença | Proposta |
|---|---|---|---|---|---|
| **Importa o arquivo ou "Carregar da planilha"** (análise de energia elétrica, fatura ENEL do relógio 2) | G3 | **não** | — | Espelho da fatura ENEL, custos e relógios são digitados (DA-28) | **Candidato E10:** junto com a importação do passo 1 (mesma mecânica) |
| Tarifa unitária = (ENEL "FIO" + Mercado Livre) ÷ kWh faturado | G3 | sim | `src/server/core/g3/calculation.js:45-71` (DA-05: Mercado Livre do mês ou fixo, por parâmetro) | — | — |
| Relógios internos: R$ = kWh × tarifa unitária | G3 | sim | `g3/calculation.js:73-91` (leitura × fator ou kWh direto, DA-07, DA-13) | — | — |
| Nota: relógio 3 = 100% do cliente do relógio 3; relógio 6 (vestiário) = leitura × fator, dividido por tabela; relógio 4 + 6 → restaurante | G3 | sim | Cadastro de relógios com destino `CLIENTE` (100%), `DISTRIBUICAO` (tabela com vigência) ou não cobrado (`g3/setup-catalog.js:44-45`; tela "Cadastros G3", `g3-setup.js`) | No Pulso, os % e o fator são cadastro com vigência, não constantes | — |
| C = custos do mês (A) − relógios internos (B) | G3 | sim | `g3/calculation.js:94-99` | — | — |
| **Cliente com manutenção da subestação? Sim → base = C − D (sem a manutenção preventiva da subestação 85%); Não → base = C** | G3 | sim | `g3/calculation.js:94-101`: categoria com papel `MANUTENCAO_85_G3` e parâmetro "Cliente com base C − manutenção 85% G3" (DA-06) | Igual ao fluxo; o cliente é parâmetro com vigência, não nome fixo | — |
| Consumo do cliente = base × CM % oficial (clientes com tabela exclusiva) | G3 | sim | `g3/calculation.js` (passo 5 em diante) | — | — |
| + VUC · manutenção G3 · relógio 6 · relógio 3 · restaurante · exceções = total R$ | G3 | sim | `g3/calculation.js:107` (VUC por kWh ou custo) e componentes | — | — |
| **Exceção do mês (ajuste R$ ou kWh de exibição, com descrição)** | G3 | **parcial** | Ajuste `VALOR` com justificativa (DA-42), `g3/calculation.js:181`; o G3 usa a política padrão, só `VALOR` (`competences-service.js:85`) | **O ajuste de R$ existe; o kWh de exibição no G3 não existe** (só no G1+G2, `composition.js:226-227`, DA-22) | **Candidato E9.1:** aceitar `KWH_EXIBICAO` no G3 (só o kWh mostrado; R$ e % pelo real), com justificativa e aviso no demonstrativo, como no G1+G2. Antes: conferir no código do SIGA v39.45 se o G3 tem esse ajuste |
| Resumo e conferência (sinaleiros) | G3 | sim | Painel de conferência | O vermelho bloqueia o fechamento | — |
| Demonstrativo um a um ou "Gerar todos (PDF)" | G3 | sim | Prévia por cliente (`documents.js`); a emissão do mês gera todos os PDFs, pela fila | Os PDFs definitivos só saem com a aprovação | — |
| Saídas: Excel interno G3 R$; demonstrativo G3 em 1 página (resumo dos custos + kWh por câmara) | G3 | sim | `spreadsheets/builders.js:156`; `documents/g3-document.js` (A4, relógios de outros clientes agrupados, DA-03) | — | — |

## 4. Rateios: intermediações, rateio por área ABL (página 4)

| Passo | Módulo | Existe? | Onde | Diferença | Proposta |
|---|---|---|---|---|---|
| Cadastro de ABL por grupo (uma vez; edita quando mudar) | ABL | sim | Tela "Cadastros do ABL" (áreas com vigência, DA-21; `abl-routes.js`) | Alteração vira pedido (dupla aprovação) | — |
| Chegou uma despesa a ratear → Novo rateio: descrição, valor total, data | ABL | sim | Tela "Rateio ABL" (`abl-month.js`), `src/server/core/abl/lancamentos-service.js` | O lançamento vira pedido na fila (`approvals.registerExecutor('abl', …)`) | — |
| Escolhe um ou mais grupos | ABL | sim | `lancamentos-service.js:107-121` (grupos marcados) | — | — |
| Desmarca quem fica de fora | ABL | sim | Participantes do lançamento (`lancamentos-service.js:121-131`) | — | — |
| Lançar rateio | ABL | sim | Mesma tela | Pela fila | — |
| % do cliente = m² do cliente ÷ m² dos participantes | ABL | sim | `src/server/core/abl/calculation.js` | — | — |
| Tx adm. "por dentro": ÷ (1 − tx) | ABL | sim | `abl/calculation.js:70-74`; padrão no parâmetro `abl.tx_adm_padrao`, editável por lançamento | Taxa fora da faixa é **erro** (o SIGA ignorava) | — |
| Precisa NF? Sim → + % imposto (clientes que já entram marcados) | ABL | sim | NF e imposto do **cadastro fiscal do cliente** (DA-47), `lancamentos-service.js:73-77` | — | — |
| Valor final por cliente | ABL | sim | `abl/calculation.js` (fecha pelo maior resto) | — | — |
| Rateios lançados: abre, ajusta a exceção de pagamento | ABL | sim | Exceção de pagamento (valor negociado, DA-19): `abl/calculation.js:78-108` | Recusas a mais: todos com exceção, diferença sem para quem ir, valor final negativo | — |
| Gera PDF + comunicado (modelo com {{cliente}}, {{valor}}…) | ABL | sim | Comunicado por cliente a partir do modelo vigente (`abl-month.js:93-100`); PDF `documents/abl-document.js` | — | — |
| Saída: relatório de conferência consolidado (Excel) | ABL | sim | Excel `Relatório de Conferência` (`spreadsheets/builders.js:462`) | — | — |
| **Saída: e-mail ao cliente com o comunicado (contatos cadastrados)** | ABL | **parcial** | Os contatos estão no cadastro do cliente (`clients.js:274-278`, dado pessoal, só com a permissão "Contatos de clientes"); o comunicado sai como texto para copiar | **O Pulso não envia e-mail** (DA-29: o SIGA abria um `mailto:`; a proposta foi gerar texto e PDF para o operador enviar, porque o envio depende do serviço de e-mail da TI) | **Candidato E10:** (a) **curto prazo**, botão "Abrir no e-mail" (`mailto:` com os contatos cadastrados, o assunto e o texto; o PDF é anexado à mão), sem servidor de e-mail, igual ao SIGA; (b) **depois**, envio pelo servidor, com o serviço de e-mail da TI e registro na trilha. A DA-29 continua com o Bruno |

## 5. Rateios: gerador, usina de geradores G3 (página 5)

| Passo | Módulo | Existe? | Onde | Diferença | Proposta |
|---|---|---|---|---|---|
| Queda de energia ou teste: a subestação anota o horário da queda e do retorno | Gerador | sim (entrada) | Tela "Gerador" (`gerador-month.js`) | — | — |
| + Queda / teste | Gerador | sim | "Adicionar ocorrência" (`gerador-month.js:27`); `src/server/core/gerador/entries-service.js` com data **e** hora (DA-17) | O Pulso usa data e hora: duração ≥ 24 h com aviso e > 72 h com confirmação; entra no mês pela data da queda | — |
| **"+ Repetir semanal"** | Gerador | **não** | — | Não existe. No SIGA, o "repetir semanal" podia gerar uma data de outro mês, que entrava no total (DA-17) | **Candidato E9.1:** botão "Repetir semanal" que cria as ocorrências seguintes (+7 dias, mesma hora e duração) **só dentro do mês aberto**, para revisão antes de gravar. Resolve o defeito do SIGA, porque o Pulso já recusa data fora da competência |
| **Base de cálculo do mês (copiada do mês anterior)** | Gerador | sim (de outra forma) | Parâmetros com vigência: `gerador.litros_hora`, `kw_hora`, `preco_diesel`, `manutencao_kw`, `depreciacao_kw` (`gerador/calc-service.js:10-16`) | **Mesmo efeito:** o valor vigente continua valendo nos meses seguintes até alguém mudar (sem cópia). Mudar o preço do diesel no mês é um pedido de parâmetro com vigência (dupla aprovação) | Explicar ao Pedro na homologação. Se ele quiser trocar o preço todo mês, avaliar o diesel como **entrada do mês** (sem fila); hoje é parâmetro |
| Tempo = retorno − queda; litros = h × L/h; kW = h × kW/h; valor do kW = diesel + manutenção + depreciação; R$ da ocorrência = kW × valor | Gerador | sim | `src/server/core/gerador/calculation.js` | — | — |
| Ajusta clientes e % (+ cliente) · observação do mês | Gerador | sim | Divisão `gerador.clientes` com vigência (parâmetro) e observação do mês (`entries-service.js`) | Mudar os clientes ou os % é pedido de parâmetro (fila); a observação é entrada do mês | — |
| Financeiro: cada cliente paga o seu % do total do mês | Gerador | sim | `gerador/calculation.js` | — | — |
| Gera extratos (um ou todos); saídas Excel + PDF por cliente (os demais como letras) | Gerador | sim | Excel `Relatório Gerador` (`spreadsheets/builders.js:290`), PDF `documents/gerador-document.js`, letras (DA-26) | — | — |

## 6. Rateios: lixo orgânico (página 6)

| Passo | Módulo | Existe? | Onde | Diferença | Proposta |
|---|---|---|---|---|---|
| **Lança só os valores amarelos: lixo G1/G2 e lixo G3** | Lixo | sim | Entradas do mês: **lixo G1/G2, lixo G3 e CADRI** (`src/server/core/lixo/entries-service.js:1-10`) | O Pulso pede também o **CADRI** como entrada do mês (vazio = zero), lançado no mês em que é pago (`docs/regras/lixo.md:28`). O fluxo o põe entre os "fixos guardados (anual)" | Confirmar com o Pedro: o CADRI anual é lançado no mês em que é pago (como hoje) ou rateado todo mês? Sem mudança até a resposta |
| Fixos guardados: caminhão, controle de pragas, CADRI (anual) | Lixo | sim | Parâmetros com vigência `lixo.caminhao`, `lixo.pragas` (`lixo/calc-service.js`) | Ver o CADRI acima | — |
| **Pesos da pesagem de 10 dias, com ±10 p.p.** (bloco G1/G2 +10 p.p.; cliente dividido G2/G3 −10 p.p.; cliente do contrato; Via) | Lixo | sim | Parâmetros `lixo.pesagem_*` e `lixo.ajuste_peso_g12` / `ajuste_peso_cliente_g2g3`; os dois ajustes precisam somar zero (`lixo/calculation.js:61-68`) | O contrato e a Via não recebem ajuste, como no fluxo | — |
| Tx adm. = (lixo + caminhão + pragas) × % | Lixo | sim | `lixo/calculation.js` (passo 2; o CADRI fica fora da base, DA-18a) | — | — |
| (A) lixo = total × peso de cada grupo; (B) lixo da Via distribuído pela fatia de cada grupo; (C) ADM = caminhão + pragas + tx adm. + CADRI, por fatia | Lixo | sim | `lixo/calculation.js:77-96` | — | — |
| **O cliente dividido G2/G3 recebe 5% do bloco G1/G2 (lixo, Via e ADM)** | Lixo | sim | `lixo/calculation.js:88-96` (o bloco soma 95%; os 5% do cliente dividido entram nas colunas B e C) | — | — |
| **O cliente do contrato fixo passou do contrato? Sim → excedente: 50% ao bloco G1/G2 (pelo % de cada um) · 50% ao cliente dividido** | Lixo | sim | `lixo/calculation.js:98-125` | **Atenção à leitura:** o fluxo diz "50% / 50%". O código do SIGA, e o Pulso com ele (DA-14), aplica **também os 5%** sobre os 50% do bloco. Fica **47,5% para o bloco G1/G2** (50% × 95%) e **52,5% para o cliente dividido** (50% + 50% × 5%). **Confirmado: é o 47,5 / 52,5 já implementado**, e o fluxo do Pedro é coerente com ele, porque o box anterior diz que os 5% do bloco vão ao cliente dividido | Nenhuma mudança (vale o código do SIGA). Mostrar ao Pedro o exemplo de `docs/regras/lixo.md` para ele confirmar que o "50%" do desenho já inclui os 5% |
| Não passou do contrato → rateio por cliente do mês | Lixo | sim | Abaixo do contrato, a diferença vira desconto dos demais (DA-15) | O fluxo não mostra o desconto abaixo do contrato; o Pulso reproduz o SIGA | — |
| Gera extratos (um ou todos); saídas Excel (modelo padrão) + PDF por cliente | Lixo | sim | Excel `Rateio Lixo` (`spreadsheets/builders.js:373`), PDF `documents/lixo-document.js` | — | — |

## 7. Aba "Contas" (DA-73)
**Não aparece no fluxo.** As 6 páginas cobrem só G1+G2, G3 (passos 1 e 2), ABL, gerador e lixo; nenhuma tem "Contas", conta
de consumo avulsa ou calculadora. A DA-73 continua aberta, sem código, esperando os exemplos do Pedro.

## 8. Candidatos (resumo)

| # | Item | Situação no Pulso | Para | Peso |
|---|---|---|---|---|
| C1 | kWh de exibição no G3 (exceção do mês), como no G1+G2 | parcial (só ajuste de R$) | E9.1 | pequeno (política de ajuste + demonstrativo) |
| C2 | "+ Repetir semanal" no gerador, só dentro do mês aberto | não | E9.1 | pequeno (só a tela) |
| C3 | Aba "Consumo kWh" no Excel G3 | parcial | E9.1 ou E10 | pequeno |
| C4 | Botão "Abrir no e-mail" (`mailto:`) com o comunicado do ABL e os contatos cadastrados | parcial | E10 (DA-29) | pequeno; o envio pelo servidor é médio e depende da TI |
| C5 | Importação do relatório G3 (passo 1) e da análise de energia (passo 2), com prévia + confirmar | não | E10 (DA-28) | grande; depende dos layouts reais |
| C6 | Importação do kWh do G1+G2 (JSON ou planilha) | parcial (só digitação) | E10 (DA-28) | médio, sobre a mecânica do C5 |
| C7 | Gráfico de rosca dos gastos por cliente | parcial (tabela) | E10 | pequeno |
| C8 | Preço do diesel como entrada do mês (hoje é parâmetro com vigência) | sim, de outra forma | só se o Pedro pedir | pequeno |

**Registro (Bruno, 17/11/2026):** os candidatos estão no plano da E9.1/E10 (`docs/planos/e9-revisao-tecnica.md`), com a
prioridade: C2 e C1 na E9.1, e o C4 também, se for pequeno. As perguntas abaixo estão na lista única de perguntas para o
Pedro (roteiro de teste com dados reais, seção 0.3, Q2 a Q6).

**Perguntas ao Pedro** (não bloqueiam nada hoje):
1. CADRI: lançado no mês em que é pago (como hoje) ou rateado todo mês?
2. Excedente do contrato do lixo: o "50% / 50%" do desenho já inclui os 5% do bloco (dá 47,5 / 52,5)?
3. A "regra" do CM % do fluxo é a mesma da DA-10?
4. Em que formato chega o kWh do G1+G2 que ele "importa (JSON)"? Mandar um arquivo de exemplo, sem dados reais se possível.
5. O preço do diesel muda todo mês?
