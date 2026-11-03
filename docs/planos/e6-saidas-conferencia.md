# E6 — Saídas e conferência

Base: `main` em `8f44366` (E5 aprovada, tag `checkpoint/e5-approved`). Branch `feature/e6-saidas-conferencia`.
Plano geral: `docs/plano.md`, seções 1 (PDF e Excel no servidor), 2 (`demonstrativos`), 3.8 (painel), 4 (telas 12 e 14) e 6.
Pendências reunidas: `docs/planos/e6-pendencias.md`. Regra do Bruno: nas divergências prompt × SIGA vale o SIGA, **exceto no
painel de conferência, onde vale o prompt** (ERRO bloqueia).

## O que o SIGA faz (mapa completo no levantamento desta entrega)
- **PDFs** (jsPDF, A4 retrato, 1 página): G3 (15:451-746), G1+G2 (16:240-480), extrato do gerador (07:525-709), extrato do lixo
  (07:267-396) e orçamento do ABL por participante (18:1069-1165). Modelo comum: faixa de título, cliente com UC/CV, nº de
  emissão, caixa do valor com o %, seções, rodapé fixo.
- **Excel interno** (ExcelJS, uma aba, todos os nomes): G3 (15:749, muitas fórmulas), G1+G2 (16:122), gerador (07:770, fórmulas
  vivas e checagem de 100%), lixo (07:411, quase tudo valor), ABL por lançamento (18:678) e consolidado do mês (18:735).
- **Problemas** que a E6 corrige: o nº de emissão avança só de **abrir** a prévia (16:221-232); gerador e lixo repetem o mesmo
  número a cada reemissão; letras fixas pela posição (DA-26); o UC sai da posição na lista (16:258); o resumo do G3 traz o
  nome de outros inquilinos nos rótulos dos relógios (DA-03); o orçamento do ABL tem os dados do emissor fixos no código; o
  painel só informa e não existe para gerador, lixo e ABL.

## Blocos (um commit por bloco, `npm run ci` verde em cada um)
1. **Painel de conferência** (plano 3.8).
2. **Emissão**: pedido de emissão pela fila, número, versões, guarda dos arquivos.
3. **Documentos ao cliente em PDF** (G3, G1+G2, gerador, lixo, orçamento ABL) e o comunicado.
4. **Excel interno** de cada rateio.
5. **Pendências** de `e6-pendencias.md`.

## 0. Bibliotecas (DA-27; ADR `docs/decisoes-tecnicas/0005-pdf-e-excel.md`)
- **PDF:** `pdfkit` **0.20.2** (publicado em 30/08/2026), gerado no servidor (adapter). Fontes padrão do PDF (Helvetica): sem
  arquivo de fonte no repositório.
- **Excel:** SheetJS CE **0.20.3** (`xlsx`), do endereço oficial `cdn.sheetjs.com` com o hash do pacote, como no PeopleFlow.
- Versão exata, publicada há ≥ 2 semanas (cada dependência transitiva conferida), `npm audit` limpo ou exceção datada.

## 1. Painel de conferência (plano 3.8; aqui vale o prompt)
- Serviço `core/conference` com os sinais por **competência × rateio**, calculados das entradas, dos parâmetros vigentes e do
  último cálculo. **ERRO bloqueia o fechamento** (a porta `conference.errorsOf` do serviço de competência, que já existe);
  ALERTA e INFO não.

| Sinal | Rateios | Nível |
|---|---|---|
| Fatura/espelho vazio ou tarifa ≤ 0 | G3, G1+G2 | ERRO |
| Cliente com total ≤ 0 no cálculo | todos | ERRO |
| Soma de % ≠ 100% numa divisão (vestiário, VUC, gerador, lixo, fixos do ABL) | conforme o rateio | ERRO |
| Controles do lixo (`docs/regras/lixo.md`, seção 6) | lixo | ERRO |
| Categoria de custo zerada | G3, G1+G2 | ALERTA |
| Mês igual ao anterior (custos, kWh, fatura) — o anterior **pelo calendário** | G3, G1+G2 | ALERTA |
| Variação acima de `conferencia.variacao_max` no total do cliente | todos | ALERTA |
| Avisos do cálculo (≥ 24 h, contrato acima do calculado, pesos…) | conforme o rateio | ALERTA |
| Soma do CM % G3 ≠ 100% (DA-01), com o valor em R$ | G3 | INFO |
| Ajustes no mês, com a justificativa | todos | INFO |
| Sem mês anterior | todos | INFO |

- **Tela "Conferência"** (plano, tela 12): por competência, um cartão por rateio com a luz (pior sinal) e a lista de sinais;
  link a partir do detalhe da competência e da tela inicial.

## 2. Emissão (DA-34, DA-26; plano 2, tabela `demonstrativos`)
- **Só de rateio FECHADO** e com cálculo que confere com a foto do fechamento.
- **Prévia** sem número (marca "PRÉVIA — sem valor de emissão"), à vontade: abrir não consome número.
- **Emitir o lote** do rateio do mês vira **pedido na fila** (dupla aprovação: quem pede não aprova). Aprovado:
  - cada documento recebe o número `RA-AAAA-NNNNNN` (sequencial por ano, na transação da aprovação);
  - os arquivos são gerados, com SHA-256, e **guardados no banco** (tabela `demonstrativos`, só criação, DA-50);
  - as **letras** dos outros participantes são sorteadas com gerador criptográfico **a cada emissão** (DA-26); o mapa
    letra → cliente fica só no registro interno da emissão.
- **Reemissão** = nova versão do mesmo número (`/v2`), com motivo, pela fila; a versão anterior fica marcada como substituída.
- **Baixar** o documento emitido devolve exatamente o arquivo guardado (mesmo hash). FINANCEIRO baixa e exporta (plano, seção 4).
- **Tela "Demonstrativos"** (plano, tela 14): por competência e rateio — prévia, pedir emissão, documentos emitidos e versões,
  baixar PDF e Excel, comunicado.

## 3. Documentos ao cliente (PDF, A4 retrato, 1 página)
Mesmo desenho do SIGA (faixa de título, cliente, nº de emissão, caixa do valor, seções, rodapé), com as correções:
- **Identificação** do cliente pelo código do cadastro do rateio (UC ou CV, `cliente_codigos`, com vigência), nunca pela posição.
- **G3:** composição do valor (energia, restaurante, relógios, VUC, manutenção, ajustes marcados "mostrar"), resumo dos
  custos [A]/[B]/[C]/total e consumo por câmara (SEM 1-5). Relógios de outros clientes **agrupados** numa linha (DA-03,
  parâmetro `g3.relogios_outros_clientes_no_pdf`); o resumo da manutenção pelo cliente do parâmetro, não por nome (DA-12).
- **G1+G2:** valor, % do consumo, kWh (o de exibição, DA-22), custos do mês por categoria (`descricao_cliente`) e total do grupo
  (DA-24).
- **Gerador:** sua parte (kW, litros), total da usina, custos (diesel, manutenção, depreciação), quedas do mês e participação
  com **letras sorteadas**.
- **Lixo:** sua parte em três linhas (A, B, C com o ajuste do contrato embutido; o cliente do contrato com as linhas
  proporcionais ao contrato, `lixoVisaoCliente` 07:260), custos do mês e participação com **letras sorteadas**. Rótulos da
  DA-18b para validar; cliente com total zero sem documento (DA-18c).
- **ABL — orçamento** por participante do lançamento: nº OPS, emissor, destinatário (área ou % fixo, participação), valor
  (com imposto quando há NF). Os dados do emissor (razão social, endereço, contato) viram **parâmetros de texto** (zero
  constante no código).
- **Comunicado** do ABL: o texto do modelo (E4), com as unidades corrigidas (pendência 1).
- **Teste automático:** o texto de cada PDF não contém o nome de nenhum outro cliente do mês (plano, seção 6), e os valores
  batem com o cálculo gravado.

## 4. Excel interno (todos os nomes; uso interno)
Uma planilha por rateio e mês, com as entradas, o cálculo e uma aba de conferência; **fórmulas vivas** onde o SIGA tem (tarifa,
kWh × tarifa, total × %, somas, checagem de 100%), com o valor em centavos ao lado para conferir. ABL: consolidado do mês, um
bloco por lançamento. Teste: a planilha relida com SheetJS tem as fórmulas e os totais do cálculo.

## 5. Pendências (`docs/planos/e6-pendencias.md`)
- Tela de **alteração do lançamento ABL** (pela fila, com justificativa) — DA-53.
- Comunicado: unidade em `{{participacao}}` e `{{valor}}` (ou explicação na tela do modelo).
- Erro de exceção no lançamento ABL: foco no campo de justificativa do cliente com erro.
- Botão "Copiar do mês anterior" na manutenção designada do G3 (DA-51, opcional): só preenche, não grava.
- Ressalvas da E4: um só modelo de comunicado vigente; grupo inativo recusado também na API; chave estrangeira em
  `abl_participantes`.
- Conferir o texto "As entradas da Energia G1+G2" (já corrigido em `97f235a`).

## Fora da E6
- Envio por e-mail do sistema (DA-29). Importação de planilhas (DA-28). Pacote de homologação (E7).

## Decisões que tocam a E6
| ID | Situação | Efeito |
|---|---|---|
| DA-03, DA-12, DA-22, DA-24 | propostas adotadas | conteúdo dos PDFs de energia |
| DA-18 (b, c) | aberta (propostas) | rótulos do extrato do lixo; cliente com total zero |
| DA-26 | proposta adotada | letras sorteadas a cada emissão |
| DA-27 | proposta adotada | pdfkit e SheetJS (ADR 0005) |
| DA-29 | aberta | envio por e-mail fora |
| DA-34 | proposta adotada | `RA-AAAA-NNNNNN` na emissão aprovada; reemissão `/v2` |
| DA-51, DA-53 | decididas | botão "Copiar do mês anterior"; alteração do lançamento ABL |
| DA-54 | decidida | trava do fechamento (base do painel) |

## Pronto quando
- Painel com os sinais da tabela e ERRO bloqueando o fechamento, nos cinco rateios.
- Emissão pela fila, numerada, com versões, letras sorteadas e arquivos guardados com hash.
- PDFs dos cinco rateios e Excel interno, com os testes de conteúdo (sem nome de outro cliente; valores = cálculo).
- Pendências resolvidas.
- `npm run ci` verde; revisão independente; Trilha A–K em `docs/auditoria/e6.md`; **parada para aprovação do Bruno**.
