# E2 — Energia G3 e testes de aceite

Base: `main` em `5da7abc` (E1 aprovada, tag `checkpoint/e1-approved`). Branch `feature/e2-energia-g3`.
Plano geral: `docs/plano.md` (seções 2.4, 2.5, 3.1, 5 e 6). Regra do Bruno: nas divergências prompt × SIGA, vale o SIGA.

## Ordem
1. **DA-47 e DA-48** (decididas em 29/10/2026), antes de qualquer cálculo.
2. Cadastros do G3: relógios, categorias de custo e linhas do espelho ENEL (adiados da E1 para cá).
3. Entradas do mês do G3, cálculo no núcleo, resultado gravado com versão.
4. Telas do G3.
5. Testes de aceite: oráculo do SIGA, CT06/CT07 e ago/2026.

## 1. DA-47 — cadastro do cliente com vigência e mês fechado
- **Atributos do cliente que entram no cálculo têm vigência:** grupos, % de imposto e emissão de NF, códigos CV/UC. Os
  parâmetros por cliente (ex.: `g3.cm_pct_alvo`) já têm vigência desde a E1. Atributo novo de cálculo só entra com vigência.
- **A alteração vale a partir da próxima competência ABERTA daquele rateio.**
- **Vigência que cubra mês FECHADO é recusada (409),** com mensagem orientando a reabrir o mês pelo fluxo justificado. A
  recusa vale no pedido e de novo na aprovação.
- **"Daquele rateio":**
  - código CV/UC → o rateio do código;
  - grupo, imposto e NF → todos os rateios (entram em todos os cálculos que cobram o cliente).
- **Comparação por linha:** linha de vigência que não muda passa, mesmo cobrindo mês fechado. Linha nova, alterada ou
  removida que cubra mês fechado é recusada. Encerrar uma vigência aberta (dar `fim`) só vale se o `fim` cair num mês aberto.
- **O histórico fica na trilha** (já é assim desde a E1).
- **Testes:**
  - alterar imposto numa vigência que cobre set/2026 fechado → 409 com a orientação;
  - a mesma mudança como linha nova a partir do mês aberto → aceita;
  - mês reaberto pelo fluxo justificado → aceita;
  - pedido aceito, mês fechado antes da aprovação → a aprovação é recusada.

## 2. DA-48 — cancelar vigência de parâmetro
- **Vigência futura ainda não usada por nenhum mês fechado** pode ser **cancelada** pela fila, com justificativa
  obrigatória.
- **Nada é apagado.** A vigência fica com a situação "cancelada" e sai da consulta `vigenteEm`. A vigência anterior volta a
  valer no período: o `fim` dela, fechado pela cancelada, é reaberto. Tudo isso vai na trilha.
- **Vigência usada em mês fechado é imutável:** o cancelamento é recusado (409).
- Vale para valores e tabelas de divisão.
- **Banco:** colunas `situacao`, `cancelada_em`, `cancelada_por` e `motivo_cancelamento` em `parametro_valores` e
  `distribuicoes`.
- **Tela:** "Cancelar vigência" no detalhe do parâmetro, só onde é permitido.
- **Testes:** cancelar a futura → a anterior volta a valer; cancelar a usada em mês fechado → 409; justificativa vazia →
  recusa; quem pede não aprova.

## 3. Cadastros do G3 (plano 2.4; DA-07, DA-13)
| Cadastro | Campos |
|---|---|
| **Relógios** | nome de exibição, unidade (`LEITURA_X_FATOR` ou `KWH`), destino (`CLIENTE` com o cliente, `DISTRIBUICAO` com a chave, ex.: `g3.vestiario`, `LINHA_PROPRIA` para a Ediva, `NAO_COBRADO` para os relógios 1 e 2), ativo. O fator vem de `g3.fator_relogio` |
| **Categorias de custo** | nome, rateio, "entra em A" (sim/não), papel no cálculo (`MERCADO_LIVRE`, `MANUTENCAO_85_G3`, `VUC`, `CONTA_ENEL` (só para o controle da DA-04), nenhum), ativo |
| **Linhas do espelho ENEL** | nome e ordem (as 16 linhas do SIGA). Só nomes: os valores são do mês |

- "Restaurante" e "Ediva" não viram categoria (DA-13).
- A **manutenção designada não é categoria**: é digitada na competência (campo do mês), como diz a DA-06 e como o
  `manutG3.valor` do SIGA. Só a manutenção 85% G3 é categoria (entra em A).
- Toda gravação desses cadastros passa pela fila (K06), como os demais cadastros.
- **Vigência (DA-49, decidida em 29/10):** cada item tem vigências, com a regra dos parâmetros.
  - A alteração é uma vigência nova com início (padrão: o mês seguinte ao último fechado do G3) e justificativa. Ela fecha
    a anterior no mês de antes.
  - Início que cubra mês FECHADO do G3 → recusa (409), no pedido e de novo na aprovação.
  - Cancelar uma vigência não usada em mês fechado: pela fila, com justificativa, e a anterior volta a valer (DA-48).
  - Nome e papel são conferidos mês a mês: dois itens ativos não podem ter o mesmo papel em nenhum mês.
  - O cálculo lê o cadastro **do mês da competência**.
  - **Banco:** as três tabelas passam a guardar uma linha por vigência (`item_id`, `inicio`, `fim`, `situacao`,
    justificativa e cancelamento). As tabelas da 1ª versão só tinham dados de teste e são recriadas.

## 4. Entradas do mês do G3 (plano 2.4)
Tabelas: `g3_espelho_enel` (linha, quantidade, valor), `custos_mes` (categoria, valor), `leituras_relogio` (relógio, leitura
ou kWh), `g3_consumos` (cliente, apoio kWh, CM kWh, CM % da planilha), `g3_camaras` (cliente, código, kWh) e `g3_meses`
(base AJ9 digitada, DA-09; fonte do CM % do mês, DA-11; kWh do VUC; manutenção designada, DA-06; versão do mês).
- **Migrations (DA-50):** a partir daqui, sempre preservando os dados (ALTER com valor padrão).
- **Semanas 1 a 5 (pedido do Bruno, 29/10):** nas câmaras e nos consumos (`sem1`..`sem5`). Não entram no cálculo, mas o
  demonstrativo G3 mostra "Consumo por câmara (kWh)" com SEM 1 a SEM 5 (SIGA 15:467-728) e o Excel interno mostra as semanas
  dos clientes e das câmaras (14:455-495). Os `pesosSemana` do SIGA só são carregados e copiados (14:73, 96, 230): nenhuma
  tela, cálculo ou saída os lê, e ficam fora.
- Cada seção é gravada inteira, sem fila, com a versão do mês e a trilha. A tela fica em `/g3/meses/AAAA-MM`, aberta a partir
  do detalhe da competência.
- Só com o rateio G3 ABERTO ou EM CONFERÊNCIA (porta `assertWritable` da E1, com a trava de fechamento pendente).
- Números pelo leitor pt-BR único. Clientes sempre por ID.
- **Importação de planilhas:** fora, até as planilhas reais chegarem (DA-28). Até lá: digitação na tela e a carga das
  fixtures do oráculo **só em desenvolvimento e teste**.

## 5. Cálculo no núcleo (plano 3.1; `core/rateios/g3/`)
Racional exato do começo ao fim; centavos só no fim, por linha, fechando cada pool pelo maior resto.
1. **Tarifa** = (Σ R$ do espelho + Mercado Livre) ÷ (kWh ponta + fora ponta). ML fixo ou do mês por `g3.ml_tarifa_fonte` (DA-05).
2. **Relógios (B):** kWh = leitura × fator ou kWh direto; R$ = kWh × tarifa; destino pelo cadastro. **Sem tarifa = ERRO**
   e o cálculo não fecha (DA-08).
3. **A** = Σ das categorias "entra em A".
4. **C = A − B.** Base do cliente de `g3.cliente_base_menos_manutencao_85` = C − `manutencao_85_g3` (DA-06).
5. **CM %** pela fonte do mês (planilha, regra ou simples), com `g3.base_modo` (como planilha ou normalizado). A soma pode
   passar de 100% (DA-01). No modo regra: ALVO ± ajuste AC; cliente sem ALVO cai no simples (DA-10, reproduzir o SIGA).
6. **Cliente** = base × CM % + VUC × participação + `manutencao_designada` (só o cliente do parâmetro) + Relógio 6 ×
   participação + relógios com destino nele + ajustes. **Ediva** = relógio dela + ajustes.
7. **VUC** = kWh do VUC × tarifa, quando houver kWh; senão o custo da categoria VUC.
8. **Pools do maior resto:** consumo (CM %), VUC, Relógio 6, e cada item 100% de um cliente.
9. **Controles:** custo total, total cobrado e diferença; excedente do CM % = C × (Σ − 1); ENEL de A × espelho (DA-04: só
   mostra os dois valores). Os sinais do painel e o bloqueio do fechamento entram na E6.
- **Resultado gravado** em `calculos` e `calculo_linhas` (plano 2.5): versão, hash das entradas e dos parâmetros, linhas
  por cliente e componente com o valor exato (texto racional) e os centavos. Recalcular gera nova versão.
- **Foto do fechamento (DA-49):** ao aprovar o fechamento do G3, grava-se a foto das vigências usadas (parâmetros,
  cadastro do cliente e do G3) e das entradas do mês, com o hash do último cálculo. A foto fica no mês e aparece na
  conferência e na auditoria.
- **Teste obrigatório (DA-49):** reabrir e recalcular um mês fechado dá o mesmo resultado (centavo a centavo, mesmo hash
  das entradas), se nada mudou nas entradas daquele mês, mesmo com cadastros e parâmetros alterados para os meses seguintes.
- **Quem calcula:** OPERADOR (módulo novo `g3`, ações ver e editar). Calcular não precisa de aprovação. A revisão é o
  fechamento, que já é aprovado.

## 6. Telas
1. **Energia G3 do mês** (a partir do detalhe da competência): espelho ENEL, custos, relógios, consumos e câmaras, CM %
   (fonte do mês e prévia dos três modos), "Calcular", resultado por cliente com a composição e os controles.
2. **Cadastros do G3:** relógios, categorias de custo, linhas do espelho.
3. **Parâmetros:** "Cancelar vigência" (DA-48).

Todas em 390×844, sem rolagem horizontal, com prints em `docs/qa/e2-celular/`.

## 7. Testes de aceite (plano 5)
- **Fixtures** `tests/aceite/fixtures/g3-2026-08.json` e `g3-2026-09.json`, geradas das fixtures do oráculo, com os clientes
  como códigos (DA-35).
- **CT06/CT07 (set/2026), tolerância R$ 0,01:** tarifa 0,368758; C 2.236.755,47; base menos manutenção 2.222.390,47; os 6
  totais do PMBOK.
- **Oráculo:** para ago e set/2026, SIGA (float) × sistema novo (centavos) por cliente, diferença ≤ R$ 0,01. Σ linhas = total
  do cliente e Σ clientes = total geral, **exatos**.
- **Três modos do CM %** em set/2026 comparados com o oráculo (inclusive o centavo da Seara no modo regra, DA-10).
- **Ponta a ponta:** carregar a fixture num banco de teste, calcular pela API e comparar com o CT06/CT07.

## Fora da E2
- Importação de planilhas (DA-28), a não ser que as planilhas cheguem durante a entrega.
- Painel de conferência com bloqueio, PDF e Excel (E6).
- G1+G2, ABL, gerador e lixo (E3–E5).

## Decisões que tocam a E2
| ID | Situação | Efeito |
|---|---|---|
| DA-47, DA-48 | decididas (29/10) | seções 1 e 2 |
| DA-49 | decidida (29/10) | cadastros do G3 com vigência (seção 3); foto do fechamento e teste de recálculo (seção 5) |
| DA-01, DA-05, DA-06 | decididas | cálculo como o SIGA |
| DA-07, DA-08, DA-11, DA-13 | propostas adotadas | relógios por cadastro; sem tarifa é erro; fonte padrão "planilha"; sem "Restaurante" e "Ediva" |
| DA-04, DA-09, DA-10 | abertas | DA-04: só mostra os dois valores. DA-09: base AJ9 digitada. DA-10: reproduz o SIGA |
| DA-28 | aberta | importação fora até as planilhas chegarem |

## Pronto quando
- CT06/CT07 dentro de R$ 0,01; ago/2026 também; diferença com o oráculo ≤ R$ 0,01 por cliente.
- `npm run ci` verde.
- Revisão independente feita e Trilha A–K em `docs/auditoria/e2.md`.
- **Parada para aprovação do Bruno.**
