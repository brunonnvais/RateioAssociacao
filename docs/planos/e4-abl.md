# E4 — Rateio por área (ABL)

Base: `main` em `26e5875` (E3 aprovada, tag `checkpoint/e3-approved`). Branch `feature/e4-abl`.
Plano geral: `docs/plano.md`, seções 2, 3.3, 5 e 6. Regra do Bruno: nas divergências prompt × SIGA, vale o SIGA.

## O que o SIGA faz (18-rateios.js)
- **Áreas** por grupo (G1, G2, G2 ADM, G3, G3 Fria, G3 Outras, Diversos, Setor Geral), em m² ABL, por cliente. Um cliente
  pode ter **% fixo** no lugar da área (18:300-416), mas não há tela para criar (DA-21). Vacância e "Outros" aparecem como
  linhas do grupo.
- **Lançamento** (18:418-464): descrição, valor total, data, grupos marcados. Os participantes são a união dos grupos; a área
  vem da **primeira ocorrência** (18:328), e todos começam marcados, inclusive vacância e "Outros" (18:334-340).
  - Fixos: total × % fixo. Soma dos fixos ≥ 100% → recusa.
  - Demais: restante × área ÷ Σ áreas.
- **Gross-up em cascata** (18:588-610): ÷ (1 − tx adm.) para todos; se o cliente emite NF, ÷ (1 − imposto). Taxa fora de
  (0, 100) é ignorada em silêncio. A tx adm. vem de um padrão (15%) e pode ser mudada no lançamento (18:673); a NF de cada
  participante também (18:654). A NF padrão vem de uma regra pelo **nome** do cliente (18:162).
- **Exceção de pagamento** (18:612-643): o cliente com valor negociado paga esse valor; a diferença vai para os demais
  **proporcionalmente ao valor após gross-up** (DA-19). Se todos têm exceção, a diferença se perde.
- **Número OPS** sequencial sem ano e sem zero à esquerda (18:295; DA-34).
- **Comunicado** por cliente a partir de um modelo com campos (`{{cliente}}`, `{{valor}}`…, 18:58-77).

## Ordem
1. **DA-52** (desempate do maior resto pelo cadastro de clientes) no G1+G2 e no G3, antes do ABL.
2. Cadastro das áreas e % fixos por cliente e grupo, com vigência e pela fila.
3. Lançamentos ABL: participantes, tx adm., NF, exceções; cálculo no núcleo; número OPS.
4. Comunicado por cliente.
5. Telas, fechamento com foto, aceite contra o oráculo.

## 1. DA-52 — desempate pelo cadastro de clientes
- O serviço de cada cálculo passa a **ordem dos clientes do cadastro**. Cada pool do maior resto usa essa ordem no empate,
  nunca a ordem em que a lista foi digitada. A chave era o nome curto; com a **DA-53** (decidida na aprovação da E4), passou
  a ser o **código próprio do cliente** (`CLI-0001`), que nunca muda (seção 8).
- Vale para o G3 e o G1+G2 já entregues e para o ABL.
- **Teste obrigatório:** reordenar a lista de entrada (consumos, câmaras, ajustes) não muda o resultado, centavo a centavo.

## 2. Áreas e % fixos (plano 2.4; DA-21, DA-47, DA-49)
- Tabela `abl_areas`: cliente (por id), grupo (por id), **área m² ou % fixo** (um dos dois), "marcado por padrão no
  lançamento" (sim/não), vigência, situação. Uma linha por vigência do par cliente × grupo.
- **Vacância e "Outros"** são clientes do cadastro (sem NF), com "marcado por padrão" = **não** (DA-21). Assim não pagam a
  menos que alguém os marque no lançamento.
- **% fixo por cliente e grupo** (DA-21): fica neste cadastro, com vigência e pela fila. O parâmetro `abl.percentual_fixo`
  da E1 (só por cliente) não tem o grupo; ele sai do catálogo e não é usado (hoje nenhum cliente tem % fixo).
- **Setor Geral** é um grupo como os outros, com as áreas próprias (no SIGA, a soma das áreas do cliente).
- Mesma regra de vigência da DA-47/DA-49: alteração vale a partir da próxima competência aberta do ABL; vigência que cubra
  mês FECHADO do ABL → 409; cancelamento de vigência não usada em mês fechado. Pela fila (aprovação de cadastro, DA-41).

## 3. Lançamentos ABL (plano 2.4 e 3.3)
- Tabelas `abl_lancamentos` (número, competência, descrição, valor total em centavos, data, tx adm., grupos, situação) e
  `abl_participantes` (cliente, grupo de origem, área ou % fixo usado, emite NF, % imposto, valor negociado e justificativa).
- **Número** `OPS-AAAA-NNNN`, sequencial por ano, dado na criação (DA-34). Nunca reaproveitado.
- **Competência:** o mês do lançamento. Só com o ABL do mês ABERTO ou EM CONFERÊNCIA; fechamento pendente congela.
- **Participantes:** a união dos grupos marcados. Quando o cliente aparece em mais de um grupo, **o grupo de origem é
  escolhido no lançamento** (padrão: o primeiro grupo marcado, como o SIGA), e a área usada é a desse grupo (DA-21).
  Começam marcados os que têm "marcado por padrão" = sim.
- **Tx adm.:** cópia do parâmetro `abl.tx_adm_padrao` vigente no mês; pode ser mudada no lançamento (como o SIGA), com a
  trilha. Fora de [0, 100) → **erro** (o SIGA ignora em silêncio).
- **NF e imposto:** cópia do cadastro fiscal do cliente vigente no mês (DA-47), pelo id (o SIGA decide pelo nome). Mudar a NF
  de um participante no lançamento é possível, como no SIGA, com justificativa e trilha.
- **Exceção de pagamento** (DA-19): valor negociado com justificativa obrigatória; a diferença vai aos demais pelo valor após
  gross-up. **Recusado:** todos com exceção, ou algum valor final negativo.
- Gravar, alterar e excluir lançamento: sem fila (a revisão é o fechamento, aprovado), com trilha. Excluir = marcar com motivo,
  nada se apaga (como os ajustes da E1).

## 4. Cálculo no núcleo (`core/abl/`)
1. Fixos: total × % fixo. Soma dos fixos ≥ 100% → recusa. Sobra sem cliente por área → recusa (18:438).
2. Por área: restante × área ÷ Σ áreas dos participantes por área. Área total zero → recusa.
3. **Pool do valor-base:** os valores-base fecham exatos com o total do lançamento (maior resto, desempate DA-52).
4. Gross-up em cascata por cliente: ÷ (1 − tx adm.); com NF, ÷ (1 − imposto). Racional exato.
5. Exceção: negociado fixo; a diferença vai aos demais pelo valor após gross-up.
6. **Pool do valor final:** os valores finais (não negociados) fecham pelo maior resto sobre a soma exata; os negociados
   entram em centavos exatos.
7. **% de participação** = parte do cliente no total do lançamento (DA-20, proposta).
- Resultado gravado **no próprio lançamento** (`abl_lancamentos.resultado`, versão e hash; valores de cada participante em
  `abl_participantes`): a tabela `calculos` é uma por mês e rateio, e o ABL tem vários lançamentos no mês. Foto no fechamento
  do mês (DA-49: lançamentos, áreas vigentes, cadastro do cliente), com a conferência de cada lançamento contra o cadastro do
  mês (os divergentes ficam listados).

## 5. Comunicado
- Modelo de texto com os campos do SIGA (`{{descricao}}`, `{{cliente}}`, `{{area}}`, `{{participacao}}`, `{{valor}}`,
  `{{numOps}}`, `{{data}}`), guardado no cadastro do ABL e alterado pela fila. Entra pela tela na homologação (como os valores
  da DA-43); o texto do SIGA (18:58-77) serve de ponto de partida.
- Na tela do lançamento: o comunicado de cada cliente, pronto para copiar. O envio por e-mail não faz parte da E4.

## 6. Telas
1. **Cadastros do ABL:** áreas e % fixos por grupo, com vigência, histórico e "Cancelar vigência"; o modelo do comunicado.
2. **ABL do mês** (a partir do detalhe da competência): lançamentos do mês, novo lançamento (grupos, participantes, grupo de
   origem, tx adm., NF, exceções), resultado e comunicados.
- Permissões novas: `abl-setup` (ver/editar) e `abl` (ver/editar), como as do G3 e do G1+G2 (DA-45).
- Prints em 390×844 em `docs/qa/e4-celular/`; teste de celular à mão pelo Bruno.

## 7. Testes de aceite (plano 5)
- **Fixture** `tests/aceite/fixtures/abl-ops3641.json`, gerada da fixture do oráculo (áreas e o lançamento OPS-3641), clientes
  como códigos (DA-35).
- **Oráculo:** OPS-3641 (Esgotamento, R$ 19.470,00, G3 + Diversos, tx adm. 15%, NF 14,25% para três clientes): cada valor
  final do sistema novo × `valorBaseCalculado` do SIGA, ± R$ 0,01; com exceção de pagamento × `calcularValoresFinais`.
- **Casos de recusa:** todos com exceção; valor final negativo; fixos ≥ 100%; tx adm. ou imposto fora da faixa; sobra sem
  cliente por área; área zero.
- **Exatos:** Σ valores-base = total do lançamento; Σ componentes = total do cliente.
- **Ponta a ponta:** cadastro e lançamento pela API num banco de teste, comparando com o oráculo.

## 8. DA-53 — código próprio do cliente (aprovação da E4, antes do merge)
- Coluna `clientes.codigo`, gerada pelo sistema na criação (o próximo da sequência) e **imutável** (trigger no banco); exibida
  como `CLI-0001` na lista e no detalhe do cliente. Os clientes existentes recebem o código pela ordem atual do cadastro (nome
  curto). Migration só com ALTER e UPDATE (DA-50).
- É a chave do desempate em todos os rateios (G3, G1+G2, ABL) e vai na foto do fechamento (`cadastroClientes`, em ordem de
  código). O nome curto pode ser renomeado sem afetar cálculo.
- **Teste obrigatório:** renomear o cliente e recalcular um mês reaberto não move nenhum centavo (G1+G2, G3 e ABL).
- A tela de alteração do lançamento ABL (pela fila, com justificativa) fica para a **E6**.

## Fora da E4
- PDF de orçamento e Excel interno do ABL (E6). Envio do comunicado por e-mail.
- Importação de planilhas (DA-28).
- Gerador e lixo (E5).

## Decisões que tocam a E4
| ID | Situação | Efeito |
|---|---|---|
| DA-52 | decidida (30/10) | seção 1 |
| DA-53 | decidida (30/10) | código próprio e imutável do cliente como chave do desempate e na foto (seção 8) |
| DA-19 | decidida | exceção pelo valor após gross-up |
| DA-20 | aberta | % de participação no total do lançamento (proposta) |
| DA-21 | aberta | grupo de origem escolhido; vacância e "Outros" desmarcados; % fixo por cliente e grupo com vigência (propostas) |
| DA-34 | proposta adotada | número `OPS-AAAA-NNNN` |
| DA-47, DA-49, DA-50 | decididas | vigência das áreas, foto no fechamento, migrations preservam dados |

## Pronto quando
- OPS-3641 bate com o oráculo (± R$ 0,01), com e sem exceção; casos de recusa cobertos; DA-52 com o teste de reordenação.
- `npm run ci` verde.
- Revisão independente feita e Trilha A–K em `docs/auditoria/e4.md`.
- **Parada para aprovação do Bruno.**
