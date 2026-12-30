# Decisões em aberto — Pulso

Registro único de dúvidas, divergências entre o pedido e o SIGA e propostas provisórias. **Nenhuma regra é inventada:** enquanto não houver resposta, o sistema usa a **[PROPOSTA]** como parâmetro com vigência (dá para trocar sem mexer no código) ou bloqueia a funcionalidade.

- **Situação:** `ABERTA` · `PROPOSTA ADOTADA (provisória)` · `DECIDIDA` (com quem, quando e fonte).
- **Bloqueia:** entrega que não pode fechar sem a resposta.
- **Citações:** `15:164` = `docs/referencia/SIGA_v39.30_codigo-fonte/src/js/15-energia-g3-rateio-rs.js`, linha 164.

## Respostas do Bruno em 28/10/2026 (aprovação do plano)

**Regra geral:** nas divergências entre o prompt e o SIGA, **o código do SIGA é a referência**, porque é ele que reproduz os valores do PMBOK. A exceção é o painel de conferência, onde vale o prompt (melhoria sobre o SIGA).

| Item | Decisão |
|---|---|
| Tarifa G3 (DA-05) | Siga o SIGA |
| Os dois "D" (DA-06) | Siga o SIGA, com nomes explícitos |
| Lixo, excedente do Swift (DA-14, DA-15) | Siga o código |
| Exceção ABL (DA-19) | Siga o SIGA. O % fixo vira parâmetro com vigência no cadastro (melhoria) |
| Painel de conferência | ERRO bloqueia o fechamento; ALERTA e INFO não. "Soma ≠ 100%" vale para todos os rateios, **exceto o CM % do G3**, que é só INFO |

## Respostas do Tadeu em 04/11/2026 (pré-requisitos da homologação)

Repassadas pelo Bruno em 04/11/2026 (e-mail do Tadeu de 04/11). Os nomes reais dos usuários **não** entram no repositório.

| Item | Resposta |
|---|---|
| Usuários (DA-33, N1) | Respondido: operador, aprovador, financeiro e diretoria definidos, fora do repositório |
| Servidor e Git (DA-38, N2) | "Em processo de compras": aguardando. O roteiro de subida ganhou a opção provisória numa estação Windows |
| Planilhas, cadastro, emissor com o modelo do orçamento, comunicado (N3, N4, N5, N9; DA-61) | Recebidos em 05/11/2026: set/2026 (N3; falta ago e o ABL de set), emissor com o modelo do orçamento (N5; falta o CNPJ) e o comunicado (N9). O cadastro (N4) continua pendente |
| DA-60 (logo VSA), DA-03 (relógios agrupados), DA-26 (letras sorteadas) | DECIDIDAS: propostas aceitas |
| Escopo | Os 5 rateios, confirmado |
| DA-64 | O sistema **substitui** os rateios do SIGA a partir de jan/2027, sem convivência |
| DA-65 | Primeiro mês em produção = jan/2027 (a confirmar: é a competência 01/2027?) |
| Regras do SIGA (DA-05 Mercado Livre fixo, DA-14 52,5/47,5 do lixo, DA-19 exceção do ABL) | O Pedro apresenta em 06/11/2026; ficam como estão até lá |
| Item 13: mês fechado | Definitivo, sem reabertura (DA-69, nova; a DA-62 fica SUBSTITUÍDA) |
| Item 11: PDF do lixo do cliente do contrato fixo (DA-63) | Só o valor do contrato |
| Item 14: manutenção do G1/G2 (DA-23) | 15% por padrão, ajustável por tipo de serviço, até 25% |

## Antes da E0/E1

### DA-35 — Valores reais de clientes nas fixtures do Git
- **Situação:** DECIDIDA (Bruno, 28/10/2026). Os valores entram como **dado de referência autorizado**, com uma condição: nas fixtures, os nomes dos clientes viram códigos (`CLI-01` a `CLI-06` no G3; os demais rateios continuam a sequência), e os valores ficam como estão. Os nomes reais ficam só no cadastro em homologação.
- **Como foi aplicado:**
  - A tabela nome → código fica fora do Git, em `docs/referencia/`.
  - As cópias do SIGA usadas como oráculo também têm os literais de nome trocados pelos códigos, para não haver nome real em código nem em dado de teste.
  - Documentos de regra (plano, `regras/`) continuam citando os clientes pelo nome, porque descrevem o negócio.
- **Contexto:**
  - O prompt manda usar set/2026 dos patches do SIGA como fixture de CI.
  - Esses são valores financeiros reais dos clientes: consumos, custos, CM % e totais.
  - O mesmo prompt diz: "dados reais só entram em homologação; testes usam fixtures".
- **Proposta:** tratar os patches do SIGA como **dado de referência autorizado** para o teste de aceite, versionado em `tests/aceite/fixtures/` com a origem e o SHA-256 do SIGA. O repositório continua interno, sem remoto público. Não há dado pessoal nesses valores.

### DA-36 — Código do SIGA com dados pessoais dentro do repositório
- **Situação:** DECIDIDA (Bruno, 28/10/2026). `docs/referencia/` inteiro vai para o `.gitignore`. Só os arquivos de cálculo do SIGA usados como oráculo são versionados, sem seeds e sem dados pessoais (`tests/oraculo/`, entrega E0).
- **Contexto:** o zip do SIGA tem dados pessoais (achado A06 da auditoria):
  - `src/js/dados/consulta-rq-cg-seed.js` (1,7 MB: 9.581 RQs, 72 logins);
  - nomes e e-mails em `18:86`;
  - atas com nomes em `19:24-84`.
- **Proposta:**
  1. `docs/referencia/` fica **fora do Git** (.gitignore), exceto a Trilha e os PDFs.
  2. Para o oráculo, só os arquivos de cálculo necessários (13, 14, 15, 16, 06, 07 e o trecho puro do 18) vão para `tests/aceite/oraculo-siga/`. Cada um fica com o SHA-256 do original, e a linha `18:86` é trocada por uma lista vazia, com a diferença documentada.

### DA-31 — Mudança de parâmetro passa por aprovação?
- **Situação:** DECIDIDA (Bruno, 28/10/2026): **sim**. Nova vigência de parâmetro exige aprovação de outra pessoa (K06).
- **Contexto:**
  - O prompt exige dupla aprovação só para **fechar o mês** e **emitir demonstrativos**.
  - A Trilha K06 pede dupla aprovação para "alterações sensíveis (cobrança, cadastro)".
- **Proposta:** a nova vigência de um parâmetro de cálculo e as mudanças no cadastro fiscal (NF, imposto) também vão para a fila. Quem pede não aprova.

### DA-32 — Estado do mês: um só ou por rateio?
- **Situação:** DECIDIDA (Bruno, 28/10/2026): estado **por rateio**.
- **Contexto:**
  - A fatura ENEL, o lixo e o gerador chegam em datas diferentes.
  - Um estado único travaria o G3 esperando o lixo.
- **Proposta:**
  - O estado ABERTO → EM CONFERÊNCIA → FECHADO vale **por rateio** dentro da competência.
  - A tela mostra o mês como "fechado" só quando todos estiverem fechados.

### DA-33 — Usuários reais e matriz perfil × ação
- **Situação:** DECIDIDA (Tadeu, 04/11/2026): operador, aprovador, financeiro e diretoria definidos. Os nomes ficam **fora do
  repositório** (cadastro só na homologação, pela tela "Usuários"). A matriz perfil × ação é a do plano. **Decide:** Bruno/gestor da área. **Bloqueia:** E7 (o seed de desenvolvimento usa nomes fictícios).
- **Contexto:** o prompt define os perfis, mas não quem são as pessoas.
- **Proposta:** a matriz da seção 4 do plano.
- **Perguntas:**
  - Quem é OPERADOR (Pedro? um segundo operador?).
  - Quem é APROVADOR (o gestor da área, patrocinador ainda "em aberto" no PMBOK).
  - Quem é FINANCEIRO e quem é DIRETORIA.

### DA-38 — Infraestrutura própria
- **Situação:** PROPOSTA ADOTADA. **Decide:** Bruno. **Bloqueia:** E0.
- **Servidor da homologação (N2, Tadeu, 04/11/2026):** "em processo de compras" — aguardando. Enquanto não chega, o roteiro de
  subida tem a opção provisória numa estação Windows com Docker Desktop, com os cuidados do M4 da revisão da E7.
- **Proposta:** containers, volumes, segredos e chave de backup próprios.
  - MySQL na porta 3320 (só em desenvolvimento; em homologação, sem porta publicada);
  - app na 5190 e E2E na 5191 (a 5180 é do E2E do PeopleFlow);
  - HTTPS na 8543.
  
  Nada compartilhado com o PeopleFlow.

## Energia G3

### DA-01 — Soma dos CM % acima de 100%
- **Situação:** DECIDIDA.
- **Decisão:** é regra de negócio propositada, não se normaliza.
  - Fonte: e-mail de Antonio Tadeu Damasceno para Bruno Novais, 28/10/2026, assunto "RES: PMBOK - SIGA": "É PROPOSITAL!!".
- **Contexto da auditoria (A01):** em set/2026 a soma é 106,2%, e o total cobrado fica R$ 139.339,16 acima do custo. A auditoria pediu a decisão do gestor da área.
- **Como fica no sistema:**
  - o excedente aparece como INFO no painel e no relatório interno;
  - o modo normalizado existe como parâmetro, desligado por padrão.

### DA-02 — Versão do SIGA de referência
- **Situação:** ABERTA. **Decide:** Pedro/TI. **Bloqueia:** nenhuma.
- **Contexto:** o PMBOK homologa a v39.27; o código entregue é a v39.30 (achado M01).
- **Proposta:** as regras e o oráculo usam a v39.30. Os valores CT06/CT07 do PMBOK continuam como gabarito, e a v39.30 os reproduz.
- **Atualização (16/11/2026):** a referência passa a ser o **SIGA v39.45**, congelado pelo Pedro em **15/11/2026**. A cópia
  fica fora do Git: `docs/referencia/SIGA_v39.45.html`, SHA-256 `08017acc…e329cd`.
  - A comparação v39.30 → v39.45 **não encontrou mudança nos cálculos** de gerador, lixo, G1/G2, ABL/rateios e sinaleiros.
  - No **G3**, as únicas mudanças são:
    - (a) um **patch forçado** com os custos e a RS de out/2026 (`G3RS_FORCAR = { '2026-10': 'v39.42' }`);
    - (b) o **card e o relatório de importação da planilha G3**;
    - (c) os rótulos **"cat — descrição"** no Excel.
  - **Consequência:**
    - as regras do Pulso e o oráculo (`tests/oraculo/`, extraído da v39.30) continuam valendo, sem mudança de cálculo;
    - **out/2026 do G3** fica como caso de conferência pendente, até chegar a planilha do Pedro
      (`docs/auditoria/siga-41-rastreabilidade.md`, seção "v39.45");
    - a importação da planilha G3 entra no inventário da Fase 2 como candidata (`docs/planos/fase2-facilities.md`).

### DA-03 — Relógios de outros clientes no PDF G3
- **Situação:** DECIDIDA (Tadeu, 04/11/2026): proposta aceita, relógios **agrupados**. **Decide:** gestor da área. **Bloqueia:** E6.
- **Contexto:** todo demonstrativo G3 mostra em R$ o relógio da Ediva, o Relógio 3 do Assaí e o vestiário, como deduções do bloco [B] (15:482-508; achado A05).
- **Proposta:** agrupar em uma linha, "Relógios internos de outros clientes". Parâmetro `g3.relogios_outros_clientes_no_pdf` com o padrão "agrupados".

### DA-04 — Custo "ENEL" de A × espelho da fatura
- **Situação:** ABERTA. **Decide:** operador/área de energia. **Bloqueia:** E2 (só o sinal).
- **Contexto:**
  - Em set/2026 o custo "ENEL" que entra em A é 822.272,08.
  - A soma do espelho que entra na tarifa é 954.426,17.
  - Não existe conferência entre os dois.
- **Pergunta:** a diferença é esperada (ex.: a ENEL de A já sem a parte do ML ou da gestão)?
- **Proposta:** sinal INFO mostrando os dois valores.

### DA-05 — Mercado Livre usado na tarifa
- **Apresentação em 06/11/2026** (Tadeu, 04/11): o Pedro apresenta esta regra do SIGA; fica como está até lá.
- **Situação:** DECIDIDA (Bruno, 28/10/2026): siga o SIGA. Parâmetro com vigência `g3.ml_tarifa_fonte` = `FIXO` (valor `g3.ml_tarifa_fixo`, R$ 1.172.958,20) ou `DO_MES` (custo de Mercado Livre da competência), como o `mlFonte` do SIGA. A pergunta abaixo continua valendo para a área de energia escolher o valor de cada vigência.
- **O que o SIGA faz:** usa o **valor fixo** 1.172.958,20 (15:36, 15:117), e não o ML do mês (1.233.791,36 em set/2026). Gera só um aviso quando os dois diferem (15:199). Com o ML do mês, a tarifa e todos os totais mudam.
- **Pergunta:** o fixo é regra (por contrato?) ou herança da planilha?
- **Proposta:** parâmetro `g3.ml_tarifa_fonte` = "fixo", com o valor fixo vigente. Esta é a configuração que reproduz o CT06.

### DA-06 — Os dois "D" da manutenção
- **Situação:** DECIDIDA (Bruno, 28/10/2026): siga o SIGA. Nomes sem ambiguidade em todo o sistema:
  - `manutencao_85_g3` (categoria de custo, R$ 14.365,00 em set/2026): entra em A e **sai da base da Seara** (`base_seara = C − manutencao_85_g3`);
  - `manutencao_designada` (R$ 5.544,33 em set/2026, digitado na competência): **somado só ao cliente designado** (parâmetro `g3.cliente_manutencao_designada`).
  
  Nenhum campo, tela ou variável se chama só "D". A origem do 5.544,33 continua como pergunta para o gestor.
- **O que o SIGA faz:**
  - **D85** = custo "Manutenção Preventiva Subestação (85% G3)" do mês (14.365,00). Entra em A e sai da base da Seara (C − D).
  - **Manutenção designada** = valor digitado no G3 R$ (5.544,33, fixo nos patches de ago e set). É somada só ao total do cliente designado (15:144, 15:170).
  - Os dois valores não têm relação calculada.
  - No modo normalizado, a parte da Seara nos 14.365 não é recuperada de ninguém.
- **Perguntas:**
  - De onde vem o 5.544,33?
  - Ele deveria ser derivado do D85?
- **Proposta:** reproduzir como está, com dois campos distintos e rótulos claros.

### DA-07 — Relógios: unidades e nomes
- **Situação:** PROPOSTA ADOTADA. **Decide:** operador.
- **O que o SIGA faz:**
  - Relógios 1 e 2 são lidos (× 40), mas não cobrados.
  - Relógio 3 e Ediva vêm em kWh direto, sem fator.
  - Relógio 6 = leitura × 40.
  - A Ediva é chamada de "Relógio 4 + 6" em 15:29 e 15:390, enquanto "Relógio 6" é o vestiário.
- **Proposta:** um cadastro de relógios com a unidade (leitura × fator ou kWh) e o destino. O nome de exibição será confirmado pelo operador.

### DA-08 — Mês sem tarifa
- **Situação:** PROPOSTA ADOTADA. **Bloqueia:** nenhuma.
- **O que o SIGA faz:** sem tarifa, Ediva e Relógio 6 usam o custo digitado, e o Relógio 3 vira 0 (15:131-139).
- **Proposta:** sem tarifa é **ERRO**. O cálculo não fecha e o fallback deixa de existir.

### DA-09 — Base AJ9 do modo "regra"
- **Situação:** ABERTA. **Decide:** área de energia.
- **Contexto:** `regraCm.base` (5.742.717,26 em set/2026) é digitada. Não bate com Σ(apoio + CM) = 6.098.765,73.
- **Pergunta:** qual é a fórmula da célula AJ9 da planilha?
- **Proposta:** campo digitado por mês, até haver resposta.

### DA-10 — Modo "regra" do CM %
- **Situação:** ABERTA. **Decide:** área de energia.
- **O que o SIGA faz:**
  - Cliente sem ALVO cai no modo simples, individualmente (14:142).
  - O ajuste AC só vale para Seara (cede) e Friboi (recebe).
  - Em set/2026, o modo regra dá Seara 1 centavo acima do modo planilha.
- **Proposta:** reproduzir, com os clientes do ajuste como parâmetro.

### DA-11 — Fonte do CM % num mês novo
- **Situação:** PROPOSTA ADOTADA. **Decide:** operador.
- **O que o SIGA faz:** num mês novo, zera os CM % da planilha e usa "regra" se o mês anterior tinha regra (14:227-233).
- **Proposta:**
  - O padrão vem do parâmetro `g3.cm_fonte_padrao` = "planilha" (coluna L), que é a fonte usada em ago e set.
  - Trocar a fonte do mês fica registrado na trilha.

### DA-12 — Resumo da manutenção no PDF
- **Situação:** PROPOSTA ADOTADA.
- **O que o SIGA faz:** o resumo mostra a manutenção e o "C − D" pela regex `/seara/i` (15:493-508), e não pelo cliente designado.
- **Proposta:** usar os parâmetros `g3.cliente_manutencao` e `g3.cliente_base_menos_d`.

### DA-13 — Categorias "Restaurante" e "Ediva"
- **Situação:** PROPOSTA ADOTADA.
- **O que o SIGA faz:**
  - "Restaurante" só gera aviso, para evitar contar duas vezes (15:194).
  - "Ediva" e "Relógio 6" só servem de fallback.
  - A tarifa em kWh do módulo 14 soma as 9 categorias e conta duas vezes (14:19-21).
- **Proposta:**
  - Essas categorias não existem no cadastro novo.
  - A metodologia de 14:16-25 (tarifa em kWh) **não** é implementada; só a do `g3rsCalc`.
  - Confirmar com o operador se alguém usa o Excel "Rateio Energia G3" (14:467).

## Lixo e Gerador

### DA-14 — Repartição do excedente do Swift
- **Apresentação em 06/11/2026** (Tadeu, 04/11): o Pedro apresenta esta regra do SIGA; fica como está até lá.
- **Situação:** DECIDIDA (Bruno, 28/10/2026): siga o código (52,5% Xodó / 47,5% G1/G2), documentado em `regras/lixo.md`.
- **O que o SIGA faz:**
  - O código dá 52,5% ao Xodó (50% + 5% de 50%) e 47,5% aos clientes G1/G2 (07:78).
  - As premissas escritas no próprio SIGA dizem 50/50 (07:8, 07:28).
- **Proposta:** reproduzir o código. Os valores atuais são cobrados assim.

### DA-15 — Swift abaixo do contrato de R$ 3.500
- **Situação:** DECIDIDA (Bruno, 28/10/2026): siga o código. A diferença vira desconto dos demais, documentado em `regras/lixo.md`.
- **O que o SIGA faz:** quando o calculado fica abaixo do contrato, o Swift paga os 3.500 assim mesmo. A diferença vira **desconto** para G1/G2 e Xodó (07:67, 07:81). Não há piso.
- **Pergunta:** o contrato vale nos dois sentidos?
- **Proposta:** reproduzir, com um sinal INFO quando acontecer. Na E5, o cálculo mostra um AVISO; o nível no painel de
  conferência é da E6.

### DA-16 — Divisão G2/G3 do Xodó
- **Situação:** ABERTA. **Decide:** gestor da área.
- **O que o SIGA faz:** usa 52,67642024016139% fixo, descrito como "média histórica" (07:18, 07:509). Só aparece na tela e no Excel, não no extrato.
- **Pergunta:** qual é a origem desse número?
- **Proposta:** parâmetro com vigência, só informativo.

### DA-17 — Ocorrências do gerador
- **Situação:** PROPOSTA ADOTADA. **Decide:** operador.
- **O que o SIGA faz:**
  - Usa só a hora: queda = retorno dá 0 h, e não existe duração ≥ 24 h (06:51-56).
  - Soma todas as ocorrências da lista, mesmo as de outro mês (o "repetir semanal" pode gerar 07/09 em agosto).
- **Proposta:**
  - Queda e retorno com data e hora.
  - Entra na competência pela data da queda.
  - Duração ≥ 24 h permitida, com sinal ALERTA (na E5, AVISO no cálculo; o nível no painel de conferência é da E6).
  - Para os dados existentes, o resultado é idêntico.
- **Complemento DECIDIDO** (Bruno, 02/11/2026, na aprovação da E5): queda de **mais de 72 h** exige **confirmação explícita**
  no lançamento ("Confirmo a duração"), além do AVISO de 24 h; a confirmação fica gravada na ocorrência.

### DA-18 — Detalhes do lixo
- **Situação:** ABERTA. **Decide:** gestor da área.
- **Pontos:**
  - **(a) CADRI:** fica fora da base da taxa adm., mas dentro do pool (07:53-54). É intencional?
  - **(b) Rótulos do extrato com dois sentidos:** "Serviço de coleta" é o caminhão em "custos do mês" e a parcela da Via em "sua parte" (07:281-285).
  - **(c) FM com 0%:** fica fora de tudo e some do demonstrativo.
  - **(d) Ajuste de ADM sobre AB14:** é aplicado sobre o ADM dos 95% (AB14), e não sobre o pool inteiro (07:71-72).
- **Proposta:**
  - (a) e (d): reproduzir.
  - (b): rótulos novos, "Coleta (parcela da Via)" e "Caminhão", para validar com o gestor. Continua na **DA-63** (QA da E6).
  - (c): manter o cliente no cadastro, sem demonstrativo quando o total for zero.

## ABL

### DA-19 — Redistribuição da exceção de pagamento
- **Apresentação em 06/11/2026** (Tadeu, 04/11): o Pedro apresenta esta regra do SIGA; fica como está até lá.
- **Situação:** DECIDIDA (Bruno, 28/10/2026): siga o SIGA (proporcional ao valor após gross-up). O % fixo fica no cadastro como parâmetro com vigência (melhoria; ver DA-21).
- **O que o SIGA faz:** redistribui proporcionalmente ao **valor após gross-up** de cada cliente (18:622-643), e não pela área. Se todos têm exceção, a diferença se perde.
- **Proposta:**
  - Reproduzir a proporção pelo valor.
  - Recusar quando todos têm exceção ou quando algum valor final fica negativo.

### DA-20 — "Participação %" mostrada ao cliente
- **Situação:** ABERTA. **Decide:** gestor da área.
- **O que o SIGA faz:** para os clientes por área, mostra a parte **dentro do grupo por área** (18:446-447), que soma mais de 100% quando há fixos. O relatório de conferência mostra outro número (18:865).
- **Proposta:** mostrar a participação no total do lançamento.

### DA-21 — Montagem dos participantes e % fixo
- **Situação:** ABERTA. **Decide:** operador.
- **O que o SIGA faz:**
  - Na união dos grupos, a área vem da primeira ocorrência: Setor Geral + G3 usa a área somada (18:328).
  - Vacância e "Outros" entram marcados por padrão e passam a pagar (18:334-340).
  - Não existe tela para **criar** % fixo (18:410-416). Hoje nenhum cliente tem % fixo.
- **Proposta:**
  - O grupo de origem é escolhido no lançamento.
  - Vacância e "Outros" ficam desmarcados.
  - O % fixo é um parâmetro com vigência por cliente e grupo.
- **Pergunta:** quais clientes têm % fixo hoje?

## Energia G1+G2

### DA-22 — kWh de exibição
- **Situação:** ADOTADA (Bruno, 30/10/2026, na aprovação da E3): **confirmar na homologação com a área**.
- **O que o SIGA faz:** o kWh de exibição muda o kWh mostrado, mas o % continua pelo kWh real (16:248-249). O PDF fica incoerente: % ≠ kWh ÷ total.
- **Proposta:** ajuste `KWH_EXIBICAO` com justificativa obrigatória e mostrado no demonstrativo.
- **Pergunta ao gestor:** qual % mostrar nesse caso?
- **No G3 (E9.1, C1; Bruno, 18/11/2026), pelo código do SIGA v39.45 (`kwhExibDe`):**
  - o kWh de exibição troca só o número do "Consumo total (kWh)" do demonstrativo, com o rótulo igual;
  - vale para quem tem linha no mês, inclusive o cliente só de relógio próprio (o restaurante do SIGA);
  - vale o **primeiro** lançado (`exc.find`); os seguintes viram aviso no cálculo. No G1+G2 continua valendo o último, como na E3.

### DA-23 — Manutenção 15% G1/G2
- **Situação:** PROPOSTA ADOTADA (Bruno, 04/11/2026) — **confirmar com o Pedro em 06/11/2026**. Regra do Tadeu (04/11/2026,
  item 14): 15% por padrão, ajustável, com limite de 25%. Feita na E7.2 (plano, seção 5):
  - campo **"Manutenção G1/G2 (%)"** no lançamento da categoria com o papel "Manutenção G1/G2", que recebe o **valor total** do
    serviço; o % vem com 15% preenchido, vai de 0 a 25% e, diferente de 15%, pede justificativa;
  - 15% e 25% são parâmetros com vigência (`g1g2.manutencao_pct_padrao`, `g1g2.manutencao_pct_maximo`);
  - custo do mês = total × %; % diferente do padrão é ALERTA no painel;
  - **sem catálogo de tipos de serviço** por enquanto; **o G3 continua como está**; vale desde o primeiro mês.

  Antes: adotada a proposta "continuar digitado" (Bruno, 30/10/2026). **Decide:** área de energia.
- **O que o SIGA faz:** a divisão 15% / 85% só existe no nome das categorias (13:9, 15:15). Os dois valores são digitados.
- **Pergunta:** derivar os dois do custo total da manutenção, com o % como parâmetro?
- **Proposta:** continuar digitado, com sinal ALERTA se 15 + 85 não fechar com o total informado.

### DA-24 — Totais do grupo no PDF do G1+G2
- **Situação:** ADOTADA a proposta (Bruno, 30/10/2026, na aprovação da E3): **confirmar na homologação com a área**. **Decide:** gestor da área.
- **O que o SIGA faz:** o PDF de cada cliente mostra o custo **total** do mês por categoria e o kWh total do grupo (16:333-480). Não nomeia os outros clientes.
- **Proposta:** manter como está.

## Técnicas e de saída

### DA-25 — Modo de arredondamento
- **Situação:** PROPOSTA ADOTADA. **Bloqueia:** E1.
- **Contexto:**
  - O SIGA não arredonda; só a tela arredonda, com meio para longe do zero.
  - A ABNT NBR 5891 usa meio para o par.
- **Proposta:** meio para cima (afastando do zero), igual ao ARRED do Excel e à tela do SIGA. O resíduo é tratado pelo maior resto; empate pela ordem do cadastro.
- **Contexto do aceite:** a tolerância de R$ 0,01 é por cliente.

### DA-26 — Letras sorteadas
- **Situação:** DECIDIDA (Tadeu, 04/11/2026): proposta aceita, letras **sorteadas** a cada emissão.
- **O que o SIGA faz:** usa letras fixas pela posição (07:287, 07:544; achado M04).
- **Proposta:**
  - Sorteio criptográfico a cada emissão, em todo documento ao cliente que cite outros participantes (gerador, lixo, ABL).
  - O mapa letra → cliente fica só no registro interno da emissão.

### DA-27 — Bibliotecas de PDF e Excel
- **Situação:** PROPOSTA ADOTADA, com ADR na E0.
- **Proposta:**
  - **Excel:** SheetJS CE 0.20.3 (a mesma do PeopleFlow: sem dependências, já auditada, escreve fórmulas, com estilo limitado).
  - **PDF:** pdfkit, gerado no servidor.
  - Versões exatas confirmadas na E0, publicadas há pelo menos 2 semanas e sem CVE aberta.
  - ExcelJS 4.4.0 (usada pelo SIGA) fica descartada se o `npm audit` apontar problemas nas dependências dela.

### DA-28 — Layouts das planilhas
- **Situação:** ABERTA. **Decide:** Pedro. **Bloqueia:** a importação (seção 3.7 do plano).
- **Contexto:**
  - O SIGA não lê a planilha "Informações Gerais" do G3: os dados de set/2026 estão digitados nos patches.
  - Sem as planilhas reais de ago e set/2026, não há layout para validar.
- **Proposta:** a E2 entra com digitação e carga das fixtures. A importação entra quando as planilhas chegarem.

### DA-29 — Envio do comunicado
- **Situação:** ABERTA. **Decide:** Bruno.
- **O que o SIGA faz:** abre um `mailto:` com os e-mails cadastrados (18:1012-1067).
- **Proposta:** gerar o texto e o PDF para o operador enviar. Envio por e-mail do sistema fica fora desta versão, porque depende do serviço de e-mail da TI (como no PeopleFlow, D53).

### DA-30 — Cadastro inicial dos clientes
- **Situação:** ABERTA. **Decide:** Facilities/Financeiro. **Bloqueia:** E7.
- **Contexto:**
  - Os nomes mudam entre módulos: "FM" × "FM Logistic", "Iron" × "Iron Mountain", "Swift" × "JBS - Swift", "Sendas" × "Assaí".
  - Faltam razão social, CNPJ e grupo oficial de cada cliente.
- **Proposta:** seed fictício em desenvolvimento. A lista real entra em homologação, com aliases.

### DA-34 — Numeração
- **Situação:** PROPOSTA ADOTADA.
- **O que o SIGA faz:**
  - O nº de emissão (semana + ano + sequência global) avança até ao abrir a prévia (16:250).
  - O nº OPS não tem zero à esquerda e pode repetir entre anos (18:295).
- **Proposta:**
  - Demonstrativo: `RA-AAAA-NNNNNN`, sequencial por ano, atribuído **só na emissão aprovada**.
  - Lançamento ABL: `OPS-AAAA-NNNN`.
  - Reemissão = nova versão do mesmo número (`/v2`), com o motivo.

### DA-39 — Senha provisória sem e-mail
- **Situação:** DECIDIDA (Bruno, 28/10/2026): aceita como está (com a proteção A1 da revisão).
- **Contexto:** sem e-mail (DA-29), a senha provisória do PeopleFlow, que ia por e-mail, não tem como chegar à pessoa.
- **Proposta:**
  - Aprovado o usuário, ele nasce sem senha.
  - Outro administrador (nunca a própria pessoa) gera a senha provisória. Ela aparece uma única vez na tela de quem gerou, vale 24 h e a troca é obrigatória no 1º acesso.
  - A ação fica na trilha, sem a senha.
  - "Esqueci a senha" passa a ser pedir uma provisória nova ao administrador.
  - Proteção da revisão (A1): o usuário cuja senha foi gerada por alguém nunca decide os pedidos dessa pessoa.
- **Detalhe e riscos:** ADR 0004.

### DA-40 — Exceção do `npm audit` herdada do PeopleFlow
- **Atualização (E9, 13/11/2026, pedido do Bruno):** o qs passou a **6.16.2** em `overrides` (publicado em 27/10/2026, 17 dias;
  estava previsto para 10/11 e atrasou). O 6.17.x não entrou: o pedido foi o 6.16.2. **Avisar o Bruno para atualizar o
  PeopleFlow** também.
- **Situação:** **FEITA em 05/11/2026** (E7.2). O body-parser **2.4.0** (publicado em 22/10/2026, 2 semanas em 05/11) e o qs
  **6.16.1** (14/10/2026; o 6.16.2 e o 6.17.x ainda não têm 2 semanas) entram com versão exata em `overrides` (package.json).
  O `npm audit` não traz mais o aviso do body-parser nem o do qs, e a exceção E-SEC-1-RA **saiu** de
  `security/audit-exceptions.json`. A mitigação no código fica (corpo compactado → 415; JSON com `inflate: false`). O qs
  6.16.2 pode entrar a partir de 10/11/2026, se for preciso. **Avisar o Bruno para atualizar o PeopleFlow.**
- **Antes:** DECIDIDA (Bruno, 28/10/2026): exceção aceita até 05/11/2026; atualizar o body-parser junto com o PeopleFlow.
- **Contexto:** o Express 5.2.1 traz o body-parser com o aviso GHSA-27r3-jxmh-p828 (high). No PeopleFlow, o Bruno aceitou a exceção E-SEC-1 em 26/10, até 05/11, porque a correção tem menos de 2 semanas.
- **Situação no Pulso:** registrei a mesma exceção (`security/audit-exceptions.json`, E-SEC-1-RA), com a mesma mitigação no código (corpo compactado → 415; JSON com `inflate: false`).
- **Pergunta:** confirmar a exceção para o Pulso.
- **Em 05/11:** atualizar o body-parser junto com o PeopleFlow.

## E1 — Cadastros, parâmetros e competência (propostas para o Bruno)

### DA-41 — Quem aprova cadastro, parâmetros e competência
- **Situação:** DECIDIDA (Bruno, 29/10/2026, na aprovação da E1): aprovada como está.
- **Proposta:** quem decide é o perfil **APROVADOR** (gestor):
  - cadastro de clientes e grupos;
  - novas vigências de parâmetros;
  - fechamento e reabertura do mês.

  O ADMIN decide só acesso (usuários e perfis). Assim a TI não aprova cobrança, e Facilities não aprova acesso.

### DA-42 — Ajustes manuais sem fila individual
- **Situação:** DECIDIDA (Bruno, 29/10/2026, na aprovação da E1): aprovada como está.
- **Proposta:**
  - O ajuste exige justificativa e vai para a trilha (autor, data, antes e depois).
  - Pode aparecer no demonstrativo, conforme a opção do próprio ajuste.
  - Não passa pela fila um a um: a revisão é o **fechamento do mês**, que é aprovado e mostra todos os ajustes.
  - Mês fechado não aceita ajuste.
- **Alternativa:** cada ajuste vai para a fila. É mais seguro, mas dobra o trabalho do gestor no fim do mês.

### DA-43 — Valores iniciais dos parâmetros
- **Situação:** DECIDIDA (Bruno, 29/10/2026, na aprovação da E1): aprovada como está.
- **Proposta:**
  - O código só tem o catálogo, isto é, o que cada parâmetro é (tipo, unidade, faixa). Nenhum valor.
  - Os valores reais (fator 40, divisão do vestiário, taxa de 13,5% etc.) entram na homologação pela tela, com aprovação, a partir de uma lista que o operador confere com o SIGA.
  - Testes e desenvolvimento usam valores fictícios ou os das fixtures do oráculo (clientes como códigos).

### DA-44 — Vigência por competência
- **Situação:** DECIDIDA (Bruno, 29/10/2026, na aprovação da E1): aprovada como está.
- **Proposta:**
  - Vigência em meses (AAAA-MM): início incluso, fim opcional, nunca sobrepostos.
  - Um rateio usa o valor vigente no mês da competência.
  - Não existe parâmetro com data no meio do mês, porque o SIGA também calcula por mês.

### DA-45 — O que FINANCEIRO e DIRETORIA veem na E1
- **Situação:** DECIDIDA (Bruno, 29/10/2026, na aprovação da E1): aprovada como está.
- **Contexto:** o plano (seção 4, DA-33) diz só "FINANCEIRO consulta e exporta mês fechado" e "DIRETORIA consulta tudo,
  inclusive a trilha". Não detalha os módulos da E1. A semente da E1 (plano da E1, seção 6) deu "ver" a esses perfis sem
  decisão registrada.
- **Proposta:**
  - DIRETORIA e FINANCEIRO **só consultam**: "ver" em Clientes e grupos, Parâmetros, Competências e Ajustes. Nenhuma
    gravação, nenhuma aprovação.
  - FINANCEIRO **também exporta**: na E1, o CSV da lista de clientes (`clients × export`); na E6, o PDF e o Excel do mês
    fechado.
  - FINANCEIRO vê os **contatos** dos clientes (dado pessoal), porque prepara o comunicado. A DIRETORIA não vê contatos.
  - O ADMIN mantém "ver" em Clientes, Parâmetros e Competências para dar suporte, sem gravar nem aprovar (DA-41).
- **Perguntas:** FINANCEIRO precisa mesmo dos contatos? A DIRETORIA deve exportar?

### DA-46 — Dois pedidos de cadastro com o mesmo nome
- **Situação:** DECIDIDA (Bruno, 29/10/2026).
- **Regra:** enquanto um pedido de cadastro de cliente está pendente, outro pedido com o mesmo nome curto (sem diferenciar
  maiúsculas) é recusado com **409 "pendente"** ("Já existe uma alteração deste registro esperando aprovação"). É a regra
  da E0 de uma pendência por registro. As chaves únicas do banco são a última barreira (teste E1-IT-002).

### DA-47 — Mudar o cadastro do cliente depois de um mês fechado
- **Situação:** DECIDIDA (Bruno, 29/10/2026). Achado M2 da revisão independente da E1. Implementar no início da E2, antes
  do cálculo, com teste.
- **Decisão:**
  - Grupo, imposto, códigos e **qualquer atributo do cliente que entra no cálculo** têm vigência.
  - A alteração vale a partir da **próxima competência ABERTA daquele rateio**.
  - Vigência que cubra mês **FECHADO** é recusada (**409**), com mensagem orientando a reabrir o mês pelo fluxo justificado.
  - O histórico fica na trilha.
- **Confirmação (Bruno, 29/10/2026):** "ativo" fica sem vigência por enquanto. Se a E2 mostrar que ele entra no cálculo,
  ganha vigência e o Bruno é avisado.
- **Contexto:** os parâmetros não mudam em mês fechado (a vigência nova só começa em mês aberto). O cadastro do cliente
  (grupos, % de imposto, códigos CV/UC, todos com vigência) ainda não tem essa trava: uma edição aprovada pode trocar o
  imposto de uma vigência que cobre set/2026 já fechado, e o que valeu naquele mês muda.
- **Proposta:** a mesma regra dos parâmetros. Linha de vigência que cobre um mês fechado de algum rateio não muda nem sai;
  a correção é uma linha nova a partir do primeiro mês aberto (ou reabrir o mês, com justificativa).
- **Alternativa:** guardar no fechamento uma cópia do cadastro usado no mês (o cálculo da E2+ leria a cópia).

### DA-48 — Corrigir uma vigência de parâmetro lançada errada
- **Situação:** DECIDIDA (Bruno, 29/10/2026). Achado M3 da revisão independente da E1.
- **Decisão:**
  - Vigência futura **ainda não usada por nenhum mês fechado** pode ser **CANCELADA** pela fila de aprovação, com
    justificativa obrigatória.
  - Nada é apagado: a vigência fica com a situação "cancelada" na trilha.
  - Vigência usada em mês fechado é **imutável**.
  - Teste dos dois casos.
- **Confirmação (Bruno, 29/10/2026):** o critério é "nenhum mês fechado no período da vigência", inclusive para vigência que
  começou num mês ainda aberto.
- **Contexto:** hoje a vigência nova precisa começar depois da última. Se alguém aprovar início 2027-10 por engano, em vez de
  2026-10, nenhuma correção pode começar antes de 2027-10. O mesmo vale para corrigir um mês aberto anterior à última
  vigência.
- **Proposta:** permitir, pela fila e com justificativa, **substituir ou cancelar** uma vigência cujo início seja depois do
  último mês fechado do rateio. O que já valeu em mês fechado continua imutável.

### DA-49 — Cadastros do G3 com vigência e foto do mês fechado
- **Situação:** DECIDIDA (Bruno, 29/10/2026).
- **Decisão:**
  - As linhas do espelho ENEL, as categorias de custo e os relógios do G3 têm **vigência**, com a mesma regra da DA-47 e
    da DA-48.
  - A alteração vale a partir da **próxima competência aberta do G3**.
  - Vigência que cubra mês **FECHADO** do G3 é recusada (**409**).
  - Vigência ainda não usada em mês fechado pode ser **cancelada** pela fila, com justificativa. Nada é apagado.
  - Mês reaberto e recalculado usa o cadastro **que valia naquele mês**, não o atual.
  - **Teste obrigatório:** reabrir e recalcular um mês fechado dá o mesmo resultado se nada mudou nas entradas daquele mês.
  - **Ao fechar um mês, grava-se uma foto** das vigências (parâmetros, cadastro do cliente e do G3) e das entradas usadas
    no cálculo, para conferência e auditoria.
- **Implementação:** o mecanismo dos parâmetros (E1 e DA-48). Cada alteração é uma vigência nova, que fecha a anterior no mês
  de antes. O cálculo lê o cadastro pelo mês da competência. A foto do fechamento entra junto com o cálculo (plano da E2,
  seção 5).

### DA-50 — Migrations preservam os dados
- **Situação:** DECIDIDA (Bruno, 29/10/2026).
- **Decisão:**
  - Nenhuma migration pode apagar ou recriar tabela com dados.
  - **Durante o desenvolvimento (até a E6)** ainda pode, como na DA-49 (as tabelas recriadas só tinham dados de teste).
  - **A partir do pacote de homologação (E7)**, toda migration precisa preservar os dados (ALTER com valor padrão, cópia
    para tabela nova e só depois a troca, nunca DROP de tabela com dados) e vem com **teste de migração sobre uma base
    preenchida**: aplica as migrations anteriores, carrega dados, aplica a nova e confere que nada se perdeu.
- **Desde já:** as migrations novas da E2 em diante já são escritas preservando os dados (ex.: as semanas das câmaras entram
  com ALTER TABLE ... ADD COLUMN e valor padrão). O teste de migração sobre base preenchida entra no portão da E7.
- **Implementado na E7 (bloco 1):** `tests/integration/migracao-base-preenchida.test.js`, no `npm run ci`.
  - Uma base de referência com todas as migrations é preenchida pela API com todos os rateios (`tests/helpers/popular-base.js`).
  - Para cada migration, da E4 em diante, um banco novo no estado anterior recebe esses dados e a migration é aplicada.
  - Nenhuma linha nem valor das colunas antigas pode mudar, nem tabela ou coluna sumir.
  - O teste lê a pasta `prisma/migrations`: **uma migration nova entra no teste sozinha**, sem código a mais.
  - Provado que pega perda de dado: uma migration de prova que mudava o nome de um cliente fez o teste falhar.

### DA-51 — Copiar do mês anterior (leituras e manutenção designada)
- **Situação:** DECIDIDA (Bruno, 30/10/2026, na aprovação da E2).
- **Contexto:** num mês novo, o SIGA copia do mês anterior as leituras dos relógios e a manutenção designada (`g3rsGet`).
  No sistema novo, ML fixo, divisões e base do CM % são parâmetros com vigência e já passam de um mês para o outro.
- **Decisão:**
  - **Leituras dos relógios: NÃO copiar.** Continuam digitadas todo mês, com aviso quando faltar (AVISO
    `relogio-sem-leitura` no cálculo).
  - **Manutenção designada:** por enquanto digitada todo mês.
  - **Melhoria opcional para a E6:** botão "Copiar do mês anterior" que só **preenche o campo para conferência**, sem
    gravar sozinho, e mantém o aviso de "mês igual ao anterior".
- **Também aceitas na aprovação da E2:** a manutenção designada como campo do mês (DA-06) e o papel técnico "Conta ENEL"
  das categorias, só para o aviso da DA-04.

### DA-52 — Desempate do maior resto
- **Situação:** DECIDIDA (Bruno, 30/10/2026, na aprovação da E3).
- **Decisão:** quando duas parcelas de um pool empatam na fração de centavo, o centavo vai pela **ordem do cadastro de
  clientes (código do cliente)**, nunca pela ordem em que a lista foi digitada. Vale para o G1+G2 e o G3 (e para os rateios
  seguintes). Teste obrigatório: reordenar a lista de entrada não muda o resultado.
- **Chave usada:** na E4, o nome curto; desde a **DA-53**, o **código próprio do cliente** (`CLI-0001`), que nunca muda.
- **Implementação:** na E4, antes do ABL (plano da E4, seção 1).

### DA-53 — Chave definitiva do desempate: código próprio do cliente
- **Situação:** DECIDIDA (Bruno, 30/10/2026, na aprovação da E4: opção 1). Origem: achado M3 da revisão independente da E4.
- **Contexto:** a DA-52 desempatava pelo nome curto, que pode ser editado e não tem vigência. Renomear um cliente podia mover
  o centavo empatado num recálculo de mês reaberto, sem nenhuma mudança nas entradas daquele mês (contra a DA-47 e a DA-49).
- **Decisão:**
  - O cliente ganha um **código próprio, gerado pelo sistema, que nunca muda** (exibido como `CLI-0001`).
  - Os clientes existentes recebem o código **pela ordem atual do cadastro** (nome curto, a ordem da lista); os novos, o
    próximo da sequência, na aprovação do cadastro.
  - O código é a **chave do desempate em todos os rateios** (G3, G1+G2, ABL e os seguintes) e vai na **foto do fechamento**.
  - O **nome curto pode ser renomeado livremente** sem afetar cálculo.
- **Implementação (E4, antes do merge):**
  - migration `20261030180000_da53_codigo_cliente`: coluna nova preenchida pela ordem do nome (DA-50), índice único e
    trigger que recusa mudar o código, inclusive por SQL direto;
  - o código aparece na lista (coluna "Código") e no detalhe do cliente, só para leitura;
  - a ordem do desempate segue fora do hash: ela sai do código imutável dos clientes que já estão nas entradas.
- **Teste obrigatório:** renomear o cliente e recalcular um mês reaberto não move nenhum centavo (DA53-TC-002 a 004: G1+G2,
  G3 com o empate do VUC e ABL).
- **Também decidido na aprovação da E4:** a ressalva da tela de edição do lançamento ABL fica aceita por agora; **na E6 entra
  a tela de alteração do lançamento ABL** (pela fila, com justificativa), para não precisar excluir e relançar.

### DA-54 — Trava do fechamento: cálculo atual e ABL sem lançamento
- **Situação:** DECIDIDA (Bruno, 30/10/2026, no QA da E4 na tela). Antecipa da E6 a parte do bloqueio do fechamento que
  depende do cálculo (o painel de conferência completo continua na E6).
- **Contexto:** no G1+G2 de 12/2026, um custo mudou depois do cálculo, o fechamento foi pedido e aprovado, e a foto ficou
  com "o cálculo NÃO confere".
- **Decisão:**
  - **Pedir e aprovar o fechamento são recusados (409)** se não houver cálculo ou se o hash das entradas de agora for
    diferente do último cálculo. Vale para o G3, o G1+G2 e o ABL (no ABL: algum lançamento ativo que não confere com o
    cadastro do mês).
  - **ABL sem nenhum lançamento:** só fecha com a confirmação explícita "nenhum lançamento neste mês", que vai no pedido.
  - **O pedido mostra ao gestor:** a versão do cálculo, o total cobrado, cobrado − custo e se o cálculo confere com as
    entradas (no ABL: os lançamentos, o valor deles, o total cobrado e a diferença).
- **Implementação:** cada rateio registra a trava (`registerCloseGuard`), chamada ao pedir e de novo ao aprovar.

### DA-55 — Pesos do lixo: pesagem em kg e fração exata
- **Situação:** DECIDIDA (Bruno, 02/11/2026, na aprovação da E5).
- **Contexto:** no SIGA os pesos do lixo são frações exatas da pesagem (1980/10100, 3720/10100…, 07:16), dízimas periódicas
  em percentual. Guardados como percentual, nunca somam exatamente 100%. Na E5 a proposta foi normalizar pela soma, com uma
  folga de 0,001 p.p. e AVISO.
- **Decisão:** guardar a **pesagem em kg** (ex.: 1980, 3720, 1720 e 2680) e calcular cada peso como a **fração exata** kg ÷
  total da pesagem. Saem a normalização e a folga. Os ajustes de peso continuam em p.p. e precisam somar zero.
- **Implementação:** parâmetros `lixo.pesagem_g12`, `lixo.pesagem_cliente_g2g3`, `lixo.pesagem_cliente_contrato` e
  `lixo.pesagem_via` (kg, com vigência), no lugar dos antigos `lixo.peso_*` em % (chaves novas, para um valor antigo em % nunca
  ser lido como kg). O aceite contra o SIGA e os 500 cenários aleatórios continuam passando.

### DA-56 — Lixo: total negativo de cliente
- **Situação:** DECIDIDA (Bruno, 02/11/2026, na aprovação da E5). Origem: achado M2 da revisão independente da E5.
- **Contexto:** o SIGA aceita em silêncio total negativo de cliente (ex.: ajuste de peso maior que a pesagem; ajuste de ADM
  negativo num cliente com 0%; desconto do contrato fixo).
- **Decisão:** total negativo de cliente no lixo **recusa o cálculo** (erro), com mensagem dizendo **o cliente e o ajuste que
  causou**. Crédito, se um dia for necessário, entra como **ajuste em R$ com justificativa** (ajuste da competência, fora do
  pool).
- **Implementação:** `calculateLixo` recusa e aponta a causa (ajuste de ADM, ajuste de peso maior que a pesagem, desconto do
  contrato); o serviço troca o id pelo nome curto. Peso usado negativo que não chegue a deixar total negativo continua AVISO.

### DA-57 — Quem aprova a alteração do lançamento ABL
- **Situação:** DECIDIDA (Bruno, 02/11/2026, na revisão da E6): o mesmo aprovador do fechamento.
- **Contexto:** a DA-53 decidiu que a alteração do lançamento ABL vai **pela fila, com justificativa**, mas não disse quem
  aprova. O plano da E4 dizia que lançar, alterar e excluir iam sem fila ("a revisão é o fechamento, aprovado"); vale a
  decisão mais nova (DA-53) para a alteração, e lançar e excluir continuam sem fila.
- **Proposta implementada:** a etapa de aprovação é a mesma do **fechamento/reabertura do mês** (`competencia`, módulo
  `approvals-competence`, o gestor da DA-41), por ser quem já revisa os lançamentos do ABL ao fechar. Sem caixa nova no
  catálogo de permissões.
- **Decisão:** aceita a proposta. Garantias pedidas, com teste (DA-57 em `tests/unit/core/e4-abl.test.js`): quem pediu a
  alteração não aprova (K06), e a alteração só é aceita com o ABL do mês **não fechado** — recusada no pedido com o mês fechado
  e recusada na aprovação se o mês fechou depois do pedido (o lançamento não muda). "Em conferência" conta como aberto, como
  para lançar (mesma porta `assertWritable`).
- **Revisão independente da E6:** alteração pendente agora é **ERRO** no painel do ABL e impede pedir o fechamento (B6);
  na tela de alteração, o grupo do lançamento que ficou inativo continua na lista, marcado (M3).

### DA-58 — Um só modelo do comunicado ativo
- **Situação:** DECIDIDA (Bruno, 02/11/2026, na revisão da E6). Origem: ressalva da E4.
- **Decisão:** só **um modelo do comunicado ativo por vez**. Antes, com mais de um vigente, valia o primeiro pela ordem.
- **Implementação:** gravar um modelo ativo com outro ativo no período é recusado (`one-active-model`, "inative o outro
  antes"); um segundo modelo pode ser cadastrado **inativo**. Cancelar uma vigência que faria um modelo antigo voltar a valer
  junto com o ativo também é recusado.

### DA-59 — Cliente com 0% no painel de conferência
- **Situação:** DECIDIDA (Bruno, 02/11/2026, na revisão da E6).
- **Decisão:** cliente com 0% numa divisão (gerador, lixo) é **ALERTA** (amarelo), como o SIGA fazia com "cliente com valor
  zero". **Não bloqueia** o fechamento (só ERRO bloqueia). O cliente com 0% continua sem documento (DA-18c).

### DA-60 — Logo do cabeçalho dos PDFs
- **Situação:** DECIDIDA (Tadeu, 04/11/2026): vale o logo da VSA, a proposta. Antes: decidida provisoriamente pelo Bruno em 02/11/2026.
- **Decisão:** por enquanto, o logo do SIGA (`logo-vsa-anhanguera.png`) no cabeçalho dos PDFs ao cliente, **trocável**.
- **Implementação:** arquivo `src/server/assets/logo-documentos.png` (trocar o arquivo troca o logo) ou outro PNG/JPEG
  apontado por `PULSO_LOGO_DOCUMENTOS` no `.env`; lido na subida (arquivo que não é imagem impede a subida, com a causa).

### DA-61 — Dados do emissor do orçamento ABL (pendência de negócio)
- **Situação:** EM ABERTO — falta só o **CNPJ**. Em 05/11/2026 o Pedro enviou o emissor (razão social, endereço, contato) e o
  **modelo do orçamento** (o orçamento OPS do SIGA). Os valores reais ficam **fora do repositório** (o contato tem e-mail de
  pessoa) e entram pela tela Parâmetros na homologação.
- **Feito na E7.2:** o PDF do orçamento segue o modelo: título com o nº OPS, o emissor, a data de emissão, o destinatário
  (grupo/setor, área ou % fixo, participação), a tabela (descrição, qtde, unid., total), "Total com Imposto" (cliente que emite
  NF; senão "Total"), "Prazo de Pagamento: a combinar", a frase "Valores deste orçamento já contemplam a % de participação
  cadastrada para este cliente." e a linha da assinatura do cliente. O **CNPJ do emissor é opcional**: só sai se estiver
  preenchido, e a falta dele não impede a prévia nem a emissão (Bruno, 05/11/2026). O nº de emissão do sistema (RA-…) fica
  no rodapé. A participação sai no formato pt-BR (20,29%; o SIGA mostra 20.29%). O logo (DA-60) fica, à esquerda do título
  (o modelo do SIGA não tem logo). A "Data de Emissão" é a do dia da emissão, como no SIGA (18-rateios.js:1103).
- **Antes (contexto):** o Pedro enviaria até 05/11/2026 os dados do emissor, com o modelo do orçamento (resposta do Tadeu,
  04/11/2026).
- **Contexto:** o orçamento ABL ao cliente mostra razão social, **CNPJ** (QA da E6, parte 2), endereço e contato do emissor
  (parâmetros `emissor.razao_social`, `emissor.cnpj`, `emissor.endereco` e `emissor.contato`, com vigência). Sem eles, a prévia e a emissão do ABL dizem o que falta.
- **Até lá:** em desenvolvimento, valores **fictícios** a partir de 01/2027 (para o QA). Em homologação, os reais, lançados pela
  tela Parâmetros **antes de fechar** o ABL do mês (a DA-47 não deixa a vigência começar num mês fechado).

### DA-62 — Demonstrativos emitidos e o mês reaberto
- **Situação:** **SUBSTITUÍDA pela DA-69** (Tadeu, 04/11/2026: mês fechado é definitivo, não reabre). Fica o registro.
  Antes: DECIDIDA (Bruno, 02/11/2026, no QA da E6, parte 2). Origem: achado M2 da revisão independente da E6.
- **O que saiu na E7.2:** a reemissão automática do mês reaberto (v2 quando o valor mudou, "Desatualizado", número novo para
  cliente novo). A coluna `demonstrativos.valor_centavos` fica (DA-50) e passa a garantir que a reemissão sai com o mesmo valor.
  A pergunta do cliente que saiu (abaixo) deixa de existir.
- **Contexto:** emitidos os demonstrativos, o mês pode ser reaberto, recalculado (com cliente novo, ou sem um cliente) e fechado
  de novo; antes, os emitidos ficavam VIGENTES com os valores antigos e "Pedir a emissão" era recusado.
- **Decisão:** ao fechar de novo um mês reaberto que já tinha documentos emitidos, o **pedido de emissão passa a valer como
  reemissão**:
  - cada documento vigente cujo **valor mudou** vira "Substituído" e sai a **v2 com o mesmo número**;
  - os documentos **sem mudança continuam vigentes** e não ficam marcados;
  - um **cliente novo** recebe um **número novo**;
  - tudo passa pela **aprovação**, como hoje (quem pede não aprova).
- **Implementação:** cada documento guarda o valor emitido (`demonstrativos.valor_centavos`, migration
  `20261103120000_e6_valor_demonstrativo`, que só acrescenta a coluna; DA-50). O pedido compara cada documento de agora com o
  vigente do mesmo cliente (no ABL, lançamento e cliente) e mostra ao gestor o que é reemitido, o que é novo e quantos ficam.
  A tela marca "Desatualizado" só o documento cujo valor mudou. Os emitidos antes da coluna, sem valor gravado, comparam pelo
  cálculo. Teste: "DA-62 mês reaberto e fechado de novo…".
- **Pergunta ao negócio (em aberto):** e o **cliente que saiu** do mês? Reaberto, recalculado sem ele e fechado de novo, o
  documento dele continua **VIGENTE** e aparece como **"Desatualizado"** (a emissão do mês reaberto não o toca). Opções:
  (a) deixar como está (vigente e marcado, para alguém conferir); (b) marcá-lo como **"Cancelado"** (nova situação, com o motivo
  "o cliente saiu do rateio no mês reaberto") na mesma aprovação da reemissão; (c) emitir uma v2 com valor zero. Até a
  resposta, fica (a).

### DA-63 — PDF do lixo: rótulos e o ajuste do contrato
- **Situação:** DECIDIDO o ponto do cliente do contrato (Tadeu, 04/11/2026, item 11; detalhes pelo Bruno, 04/11/2026,
  confirmar com o Pedro em 06/11): o documento dele mostra **só o valor do contrato**, e isso vale para o **documento inteiro**:
  ficam o contrato, os ajustes manuais dele (sempre em linha própria, mesmo o marcado "não mostrar") e o total; saem (A), (B),
  (C), o ajuste do contrato, os custos do mês, o % e a participação com letras. O saldo (cálculo − contrato) continua rateado
  entre os demais, como hoje. Feito na E7.2 (opção (d)). Os rótulos e o ajuste embutido em ADM dos demais continuam EM ABERTO — decisão do negócio (QA da
  E6, parte 1). Continua a DA-18 (b).
- **Pontos:**
  - **Rótulos:** na "sua parte", a linha "Coleta (parcela da Via)" é a parcela da Via. Mas o caminhão entra no pool ADM
    (linha "Custos ADM e preservação" da sua parte), e nos custos do mês aparece como "Caminhão (coleta)". Quem lê pode achar que
    o caminhão está na linha "Coleta" da sua parte.
    O SIGA usa "Serviço de coleta" nos dois lugares (07:281-285).
  - **Ajuste do contrato embutido em ADM:** para os demais clientes, o ajuste do contrato fixo (desconto ou excedente, DA-15)
    é somado na linha (C) ADM, sem linha própria, como o SIGA faz (07:260).
  - **Cliente do contrato (achado anterior):** as três linhas do documento dele são proporcionais ao valor do contrato
    (R$ 3.500,00), como a visão do cliente do SIGA (`lixoVisaoCliente`), e não os valores calculados de (A), (B) e (C).
    O total confere; a composição é uma proporção.
- **Hoje (E6):** reproduz o SIGA com os rótulos da proposta da DA-18 (b). Nada muda até a decisão.
- **Opções:** (a) manter; (b) linha própria "Ajuste do contrato fixo" para os demais clientes; (c) renomear "Coleta (parcela
  da Via)" para "Parcela da Via" e mostrar o caminhão como "Coleta (caminhão)" dentro de ADM; (d) para o cliente do contrato, uma
  linha só, "Valor do contrato fixo".

### DA-64 — Substituir o SIGA ou conviver com ele (e o histórico)
- **Situação:** DECIDIDA (Tadeu, 04/11/2026): o sistema **substitui** os rateios do SIGA a partir de **jan/2027**, **sem
  convivência**. Continua sem resposta só a parte do **histórico** (importar os meses anteriores ou deixá-los no SIGA): até lá,
  fica no SIGA. **Decide:** Tadeu.
- **Pergunta:** o sistema **substitui** o SIGA a partir de um mês, ou os dois **convivem** por um tempo (os rateios feitos nos
  dois e comparados)? E o **histórico** do SIGA (meses anteriores) é importado ou fica só no SIGA?
- **Por que importa:** os meses abrem em ordem (o primeiro mês aberto e, depois, só o seguinte). O mês em que o sistema começa
  define a partir de quando ele guarda a foto do fechamento e emite os documentos. Importar o histórico é uma entrega a mais:
  não está no plano e precisa dos layouts das planilhas (DA-28).
- **Bloqueia:** o início do uso real e a ordem dos meses no teste com dados reais (`docs/homologacao/roteiro-teste-dados-reais.md`).

### DA-65 — Primeiro mês de uso em produção
- **Situação:** RESPONDIDA (Tadeu, 04/11/2026): **jan/2027**. **Falta confirmar:** o primeiro mês aberto na produção é a
  **competência 01/2027**? (O Bruno confirma com o Tadeu.) **Decide:** Tadeu / negócio.
- **Regra já decidida (Bruno, 04/11/2026):** o banco da homologação **não vira** o de produção. A produção sobe num banco
  **novo**, com o cadastro real conferido, e o primeiro mês aberto lá é o primeiro mês real de uso.
- **Pergunta:** qual é o **primeiro mês de uso em produção**? (Os meses abrem em ordem: o primeiro mês aberto define desde
  quando o sistema guarda a foto do fechamento e emite os documentos.)
- **Bloqueia:** a subida da produção. Não bloqueia a homologação nem o teste com dados reais (pré-requisito N13 em
  `docs/homologacao/roteiro-teste-dados-reais.md`). Ligada à DA-64 (substituir o SIGA ou conviver).

### DA-66 — LGPD: base legal, finalidade e prazo de guarda
- **Situação:** EM ABERTO (Trilha da E7, item C04). **Decide:** Tadeu, com o jurídico ou o encarregado de dados.
- **Contexto:** o sistema guarda poucos dados pessoais (inventário em `docs/auditoria/e7.md`, item C01): nome e e-mail de
  quem usa o sistema, nome e e-mail dos contatos dos clientes, e o login de quem fez cada mudança, na trilha. Nenhum documento
  diz a **base legal**, a **finalidade** e **por quanto tempo** isso fica guardado. Hoje nada se apaga: a trilha não pode ser
  apagada (e guarda o antes e o depois de cada mudança de contato, mostrado mascarado a quem não tem a permissão), e as
  cópias de segurança ficam 14 dias. É também o achado M05 da auditoria do SIGA (exclusão de dado pessoal declarada e não
  aplicada): o sistema novo não tem a exclusão, porque a regra dela ainda não existe.
- **Atualização (E9, 13/11/2026):** desde o item 4 da revisão técnica, o **log do sistema guarda o IP** de quem erra o
  login e de quem cai na espera por excesso de tentativas (nunca o login digitado nem a senha). Serve para conferir se o
  limite por IP funciona e para investigar tentativas de invasão. O IP é dado pessoal. Hoje o log fica no próprio Docker,
  **sem prazo definido**: não há rotação configurada no pacote, e o log some quando o contêiner é recriado (numa atualização
  de versão). O **prazo de guarda dos logs** entra nesta decisão, junto com o da trilha e o das cópias.
- **Perguntas:** qual a base legal (execução de contrato com os clientes? legítimo interesse?); quanto tempo guardar os
  demonstrativos e a trilha (prazo fiscal?); o que fazer com o contato de um cliente que saiu; **por quanto tempo guardar os
  logs** (com o IP das falhas de login).

### DA-67 — Segundo mantenedor do sistema
- **Situação:** EM ABERTO (Trilha da E7, item E05). **Decide:** Bruno / Tadeu.
- **Contexto:** a documentação para outra pessoa manter o sistema existe: `CLAUDE.md`, `docs/fluxo-de-desenvolvimento.md`,
  `docs/estado-da-arquitetura.md`, as ADRs, o plano, as decisões e as Trilhas de cada entrega. Mas não há **uma segunda
  pessoa** que conheça o sistema e saiba subir uma versão.
- **Pergunta:** quem é o segundo mantenedor (TI) e quando ele acompanha uma atualização de versão na homologação?

### DA-68 — Funções longas (achado B06 do SIGA, G03 da Trilha)
- **Situação:** EM ABERTO (rastreabilidade da auditoria do SIGA, `docs/auditoria/siga-41-rastreabilidade.md`). **Decide:**
  Bruno.
- **Contexto:** o SIGA tinha funções de até 266 linhas. No sistema novo nenhuma passa de 266 linhas **próprias** (sem contar
  as funções de dentro), mas cinco passam de 150: `calculateG3` (247), `composeApp` (238), `calculateLixo` (194), a montagem do
  PDF (159) e a tela do mês do G3 (157). As fábricas de serviço (`create…Service`) são longas por juntarem métodos curtos.
- **Proposta:** dividir as cinco em funções menores **na primeira manutenção depois da homologação**, com o oráculo e os
  aceites protegendo o resultado, e então pôr no CI um teto de 150 linhas próprias por função. Mexer agora, antes do teste com
  dados reais, troca código já aceito sem ganho para a homologação.

### DA-69 — Mês FECHADO é definitivo (substitui a DA-62)
- **Situação:** DECIDIDA (Tadeu, 04/11/2026, item 13; repassada pelo Bruno). Feita na E7.2
  (`docs/planos/e7.2-fechado-definitivo.md`, seção 2).
- **Regra:** o mês fechado **não reabre**. O erro descoberto depois do fechamento vira **ajuste no mês seguinte**, com
  justificativa e **referência ao mês original**. A **reemissão** continua, **só com os mesmos valores**, para corrigir o
  documento (endereço, segunda via).
- **No sistema:**
  - saíram o botão "Pedir reabertura", a rota `POST /api/competencias/:mes/:rateio/reabertura` e a aprovação dela. Um pedido de
    reabertura que tenha ficado na fila não executa ("A reabertura do mês foi retirada (DA-69): recuse este pedido");
  - o ajuste (DA-42) ganhou o campo opcional "Corrige o mês" (`ajustes.mes_referencia`, migration que só acrescenta a coluna,
    DA-50): só um mês **anterior** em que o **mesmo rateio** está **fechado**. A trilha guarda a referência; o PDF mostra "Ajuste
    referente a Set/2026" (sem referência, "Ajuste do mês");
  - a emissão sai **uma vez** por mês; depois, só a reemissão com motivo, que é recusada se o valor do documento mudar;
  - as mensagens que diziam "reabra o mês" agora dizem: a mudança vale a partir do mês aberto, e o mês fechado se corrige com o
    ajuste no mês seguinte.
- **Continua:** "Voltar para lançamento" (de "Em conferência" para "Aberto", antes do fechamento) e a foto do fechamento (DA-49).
- **Sem saída pelo sistema (revisão da E7.2, B4):** um mês fechado **sem cálculo gravado** (fechamento de versão antiga, antes
  da trava da DA-54) ou com a **foto que não confere** não pode ser emitido, e não reabre. Só existe em desenvolvimento (a
  homologação começa com banco novo). Se aparecer, o procedimento é com o Bruno: o mês é corrigido no mês seguinte por ajuste
  e os documentos daquele mês não saem pelo sistema.

### DA-70 — Numeração do orçamento ABL (OPS) na virada do SIGA
- **Situação:** EM ABERTO — decisão do Bruno (com o Pedro, se o Financeiro usa o número). Aberta em 05/11/2026, com o modelo do
  orçamento.
- **Contexto:** o SIGA numera o orçamento como `OPS-<número>`, uma sequência sem ano e sem zero à esquerda, que pode repetir
  entre anos (18:295). O sistema numera `OPS-AAAA-NNNN`, sequencial por ano (DA-34), e substitui o SIGA a partir de jan/2027
  sem convivência (DA-64).
- **Opções:**
  - (a) **começar `OPS-AAAA-NNNN` em jan/2027** (como está; recomendada): número que não repete, ano visível, nada a migrar.
    O primeiro orçamento é `OPS-2027-0001`. O comunicado e o Financeiro passam a citar o formato novo;
  - (b) **continuar a sequência do SIGA**: um parâmetro "próximo número OPS", lançado na virada com o último número do SIGA
    mais um, e o formato `OPS-<número>` sem ano. Exige migration (o número hoje é por ano) e o número volta a poder repetir
    se o parâmetro for lançado errado.
- **Até decidir:** fica a (a), que já é o que o sistema faz.

### DA-71 — Mais de um CV por cliente (um por grupo)
- **Situação:** EM ABERTO — proposta, **antes de codificar** (Bruno, 05/11/2026). Confirmar com o Pedro (06/11/2026).
- **Como está:** o cadastro do cliente tem os códigos **por rateio**, com vigência: **UC** (G3 e G1+G2) e **CV** (gerador e
  lixo). Vale **um** código por rateio e tipo em cada período. O cabeçalho do PDF mostra o código do rateio
  ("UC …" no G3 e no G1+G2, "CV …" no gerador e no lixo) e, sem código, "UC —" / "CV —". O orçamento ABL não mostra UC nem CV
  (o modelo do SIGA também não).
- **O que as planilhas de set/2026 mostram:**
  - no lixo, o cliente dividido G2/G3 aparece com **dois CVs** (um na parte G2/Via, outro na parte G3/Via), mas a premissa da
    própria planilha diz que os CVs do G3 "ficam inativos por consolidarmos todos os rateios";
  - os demonstrativos de energia do SIGA trazem UCs com cara de número gerado pela posição (`UC-1000x`, `UC-G3-1000x`; o SIGA
    monta pela posição, 16:258): as UCs reais vêm com o cadastro (N4).
- **Proposta:**
  - (a) **um CV por cliente e rateio** (como está; recomendada se a consolidação vale): nada muda;
  - (b) se o cliente precisa de um CV por grupo: o código ganha um **grupo opcional** (coluna nova que aceita vazio, só
    acrescenta, DA-50), um por rateio, tipo e grupo em cada período; o cabeçalho lista os códigos ("CV 1111 (G2) · CV 2222
    (G3)") e, no lixo, cada parte da divisão G2/G3 do cliente dividido mostra o CV do seu grupo.

### DA-72 — Marca do Tadeu: cor do ícone da aba e o que sobra da paleta antiga
- **Situação:** EM ABERTO — confirmar com o Tadeu (E8.2, 06/11/2026).
- **Contexto:** na E8.2, o logo, o ícone da aba e o spinner passaram a ser os do pacote de marca do Tadeu (`docs/marca/`).
  Três pontos o pacote não define, e o sistema seguiu uma interpretação até a confirmação:
  - **cor do ícone da aba:** o `#logo-favicon` herda `currentColor`, e um arquivo de ícone precisa de uma cor fixa. Foi usada a
    da ação primária, `--pulso-azul-600` (`#1D4E9B`). Na barra de abas escura, o contraste é baixo;
  - **área de proteção no cabeçalho:** o handoff pede uma margem igual à altura do símbolo. No cabeçalho, o logo fica a 12 px
    do botão de menu, mais a margem que já vem no desenho;
  - **o laranja da paleta antiga nos PDFs:** o triângulo da faixa e a marca d'água "PRÉVIA" continuam em `#F28C28`. Não é o
    logo, mas é cor de identidade. A troca seria por uma cor do Tadeu (ex.: `#6CC4CA` do gradiente).
- **Contagem dos ícones:** o cabeçalho do sprite diz "46 símbolos", mas o arquivo e o inventório do handoff têm 48. Vale o
  arquivo.

### DA-73 — Aba "Contas" pedida pelo Pedro
- **Situação:** ABERTA. Pedido do Pedro, repassado pelo Bruno em 09/11/2026. **Sem código** até a resposta do Pedro e a
  aprovação do Bruno.
- **Pedido:** uma aba "Contas" no Pulso, "para fazer as contas de que ele precisa". **Não existe no SIGA**, então não há código
  de referência (a regra geral "vale o SIGA" não se aplica): tudo o que a aba fizer precisa vir dos exemplos do Pedro.
- **Interpretações possíveis e o que cada uma exige do sistema:**

  | # | Interpretação | O que é | Trilha | Aprovação | O resultado pode virar valor cobrado? | Peso no sistema |
  |---|---|---|---|---|---|---|
  | A | **Calculadora / rascunho livre** | Uma folha de contas soltas (números, operações, anotações), como uma calculadora com memória ou um bloco de notas com conta | Não precisa da trilha de negócio (não muda dado oficial); no máximo o registro de que a folha foi criada ou apagada | Não | **Não.** Para virar cobrança, o valor teria de ser digitado de novo na tela do rateio, que tem as próprias travas (painel de conferência, aprovação) | Pequeno: folhas por usuário, sem regra de negócio. Risco: virar uma "planilha paralela" sem conferência, o que o Pulso existe para evitar |
  | B | **Simulação de rateio antes de lançar** | Rodar o cálculo real de um rateio com valores hipotéticos, sem gravar no mês. Ex.: o orçamento ABL por cliente com um valor estimado; "quanto cada cliente pagaria no G3 se a fatura viesse X" | Não grava dado oficial; a simulação pode ser guardada com autor e data (útil para justificar uma decisão), mas não entra na trilha das competências | Não para simular. **Sim** para transformar a simulação em lançamento: ela vira um pedido comum de alteração do mês, aprovado por outra pessoa (K06) | **Só passando pelo lançamento normal**: a simulação nunca emite PDF ao cliente nem fecha mês; no máximo preenche a tela do lançamento, que segue o fluxo (painel, aprovação, fechamento) | Médio: reaproveita o cálculo de `src/server/core` (o mesmo do mês, sem duplicar regra), com uma tela por rateio ou só para os que o Pedro usar. Os PDFs de simulação, se houver, saem com a marca d'água "SIMULAÇÃO" |
  | C | **Registro das contas de consumo / faturas** | Lançar as contas que chegam (ENEL, água, gás, lixo, gerador: valor, vencimento, período, nº da fatura, anexo) e acompanhar o que já foi rateado | **Sim**, trilha append-only como qualquer dado oficial | **Sim**, se a conta registrada alimentar o rateio (vira a fonte do valor do mês); se for só controle de pagamento, a definir | **Sim, indiretamente**: a fatura registrada passa a ser a origem do valor rateado (ex.: o espelho ENEL do G3), então precisa das mesmas travas do lançamento | Grande: tabela nova com vigência, anexos (armazenamento, tamanho, tipo), migration com teste sobre base preenchida (DA-50), e a ligação com as competências. Sobrepõe-se em parte ao que o G3 já recebe (espelho ENEL, DA-04) e pode ser assunto da Fase 2 (Facilities), não dos rateios |

- **Combinações:** as três não se excluem. A e B são isoladas do dado oficial; C é dado oficial. Uma entrega pode começar por
  uma só, conforme os exemplos.
- **Perguntas para o Pedro:**
  1. Mande **2 ou 3 exemplos reais** das contas que você faz hoje fora do SIGA (a planilha, o papel ou a foto da conta), dizendo
     de onde vem cada número e para onde vai o resultado.
  2. Com que frequência você faz essas contas (todo mês, quando chega uma fatura, quando um cliente pergunta, antes de um
     orçamento)?
  3. O resultado da conta **vira valor cobrado** de algum cliente, vira um orçamento enviado, ou é só para você conferir ou
     responder uma pergunta?
  4. Alguém precisa ver ou aprovar essas contas depois (Tadeu, Financeiro), ou elas são só suas?
  5. É conta de um dos 5 rateios (G3, G1+G2, ABL, gerador, lixo) ou de outra coisa (outra conta de consumo, outro serviço)?
  6. Você precisa guardar a conta para consultar depois (e mostrar como chegou ao número), ou ela pode ser descartada?
  7. Hoje você usa calculadora, Excel ou outra ferramenta? O que nela falta ou dá trabalho?
- **Proposta (até a resposta):** nenhuma. A aba não entra em nenhuma entrega até os exemplos. Se os exemplos forem do tipo B,
  a recomendação é começar pela simulação do orçamento ABL, que reaproveita o cálculo existente e não cria dado oficial.

### DA-74 — Como um ajuste deve valer no ABL
- **Situação:** ABERTA, com a **opção 4 como PROVISÓRIA** (Bruno, 13/11/2026). A decisão final fica entre a **opção 1**
  (documento próprio) e a **opção 2** (linha no orçamento) e depende do **fiscal**: o ajuste precisa sair na mesma NF do cliente?
  O Bruno leva a pergunta a Facilities e ao fiscal. (Revisão técnica de 07/11/2026, item 1.2; E9, item 1.)
- **Conflito com a DA-69 (registrado pelo Bruno em 13/11/2026):** a DA-69 diz que o erro de um mês fechado vira ajuste no mês
  seguinte. Sem ajuste no ABL (opção 4), **um cliente cobrado a mais num mês fechado do ABL não tem como receber o crédito**
  pelo sistema. Enquanto a opção 4 valer, esse caso fica sem caminho no Pulso e precisa ser tratado fora dele, com registro.
- **Contexto:** o ajuste manual (DA-42) existe para os rateios cujo cálculo o lê (G3, G1+G2, gerador e lixo). O ABL é diferente:
  o valor de cada cliente sai do **lançamento** (o orçamento com área, % fixo, taxa adm. e NF), e o cálculo e o orçamento do ABL
  nunca leram ajuste. Até a E9, o sistema aceitava o ajuste no ABL, que era aprovado no fechamento e listado no Excel, sem mudar
  nenhum valor.
- **Situação provisória (E9, item 1):** o ABL **não aceita ajuste** (recusa no servidor, sem o formulário na tela). Um ajuste
  lançado antes da correção aparece como "não aplicado" (ALERTA no painel; aba "Ajustes (não aplicados)" no Excel interno).
  Para corrigir um valor do ABL, corrige-se o lançamento (pela fila de aprovação, como hoje).
- **Opções para o negócio:**
  1. **Documento próprio:** o ajuste do ABL vira um documento à parte para o cliente (crédito ou débito), com número próprio.
  2. **Linha no orçamento do cliente:** o ajuste entra como linha do orçamento ABL do cliente no mês (antes ou depois do
     gross-up de imposto e da taxa adm.? — precisa ser dito).
  3. **Outro lançamento:** um lançamento ABL de correção (com descrição própria) no mês, sem ajuste manual.
  4. **Manter como está:** o ABL nunca tem ajuste; correções sempre pelo lançamento.
- **Bloqueia:** só o uso de ajuste no ABL. Nada mais espera esta decisão.

### DA-75 — Como a senha provisória chega à pessoa
- **Situação:** ABERTA, com direção definida (Bruno, 13/11/2026; revisão técnica de 07/11/2026, item 1.1; E9, item 2).
- **Contexto:** a senha provisória (DA-39) aparece uma vez na tela de quem gera, que a entrega à pessoa. Quem gera vê a senha.
  A E9 (item 2) barrou o uso disso contra a dupla aprovação: histórico de emissores, quem gerou não decide os pedidos da pessoa
  por 30 dias (também em cadeia), confirmação da própria senha antes de gerar e avisos à pessoa e aos outros administradores.
- **Até a produção (decidido):** **opção 1** — continua pela tela de quem gera, com as proteções da E9.
- **Alvo (direção):** **opção 3** — nenhum administrador vê a senha:
  - no **servidor definitivo** (N2), a senha vai para um arquivo numa pasta protegida do servidor (como a `primeiro-acesso` da
    instalação), que só a pessoa responsável pela entrega lê;
  - quando houver envio de e-mail (**DA-29**), a senha vai direto para a pessoa.
- **Junto com:** a ida para o servidor oficial (N2 do roteiro de dados reais). Não entra antes.
- **Opção descartada por ora:** 2 (gerar pela fila): quem aprova passaria a ver a senha; não resolve o problema.

### DA-76 — Quem aprova pedidos de acesso (separar de quem administra usuários)
- **Situação:** ABERTA — direção aceita, **não aplicada** (Bruno, 13/11/2026; revisão técnica de 07/11/2026, item 1.1).
- **Direção:** quem tem **Usuários × editar** (gera senha provisória, cria e inativa usuários) **não tem nenhuma permissão de
  aprovação** (`approvals-*`). Hoje o perfil ADMIN tem `approvals-access × aprovar` (as outras `approvals-*` ele já não tem).
- **Por que não aplicar agora:** o sistema exige **dois aprovadores de acesso ativos** (revisão da E0, M1). Tirar a permissão
  do ADMIN sem outras duas pessoas com ela trava a administração de usuários e perfis.
- **Pergunta:** **quem serão os dois aprovadores de acesso**, fora do TI?
- **Sugestão:** um perfil oficial novo, **"Aprovador de acesso"**, só com `approvals-access × aprovar` (e ver usuários e perfis
  para decidir), dado a duas pessoas fora do TI; depois disso, sai `approvals-access` do ADMIN (pela fila, com a trilha).
- **Até lá:** o ADMIN **mantém** `approvals-access × aprovar`.
- **Atualização (E9, item 8, 16/11/2026):** quem está num perfil não decide pedidos que mudam as permissões ou a situação desse
  perfil. Enquanto só os ADMIN aprovarem pedidos de acesso, **mudar a matriz do perfil ADMIN (ou dar uma permissão avulsa a ele)
  é recusado já no pedido**, com a mensagem "Ninguém fora do perfil ADMIN pode aprovar este pedido…". Antes dessa recusa, o
  pedido ficaria preso na fila e travaria o perfil. Incluir ou tirar uma pessoa do ADMIN continua possível, porque o afetado é
  só a pessoa. Os dois aprovadores de acesso fora do TI desta DA resolvem também isso.

### DA-77 — Quem recebe o alerta de cópia de segurança atrasada
- **Situação:** DECIDIDA (Bruno, 16/11/2026; revisão técnica de 07/11/2026, item 2.7; E9, item 5).
- **Decisão:** o destinatário do alerta é o **Bruno (TI)**. O Pulso não manda e-mail (DA-29): o alerta é o
  `pulso-copia-status.txt` (OK, ATRASADA acima de 26 h, SEM_COPIA, FALHA) e o `conferir-copia.ps1`, que roda fora do Docker
  contra a pasta de rede e sai 0/1/2 (roteiro de subida, passo 6.1). Quem olha e age quando sai ATRASADA, SEM_COPIA ou FALHA é
  o Bruno; o meio (monitoramento do TI ou tarefa de hora em hora noutra máquina) é o do passo 6.1.
- **Fica fora do repositório:** o contato do destinatário (nome e e-mail só na configuração do monitoramento, nunca no Git).

### DA-78 — O gestor lança valores ou ajustes no mês?
- **Situação:** ABERTA — pergunta ao negócio (revisão técnica de 07/11/2026, item 2.1; E9, item 8, 16/11/2026).
- **Já imposto pelo código (DA-41):** quem aprova cobrança (cadastro, parâmetros, fechamento, emissão) não administra acesso
  (perfis, usuários, aprovações de acesso), nem somando perfis. As aprovações não se dão a si mesmo, e quem está num perfil não
  decide pedidos sobre ele.
- **Feito como sinal:** o pedido de fechamento mostra "Quem lançou ou ajustou o mês". Quem decide vê se é um deles, mas o
  sistema **não recusa**.
- **Pergunta:** o gestor (APROVADOR) **nunca** lança? Se for isso:
  - a segregação ganha também `approvals-competence × aprovar` contra `competences × editar` e `adjustments × criar`;
  - o fechamento passa a **recusar** quem lançou ou ajustou o mês, em vez de só mostrar.
- **Se o gestor às vezes lança:** fica o sinal, e o pedido daquele mês precisa de outro aprovador.

### DA-79 — Recuperar a senha de um administrador pelo comando do servidor
- **Situação:** DECIDIDA (Bruno, 17/11/2026; E9.0.1).
- **Contexto:** sem "esqueci a senha" (DA-29), um administrador que esquece a senha definitiva depende de outro gerar uma
  provisória pela tela (DA-39). Com só dois administradores, isso cria travas de decisão entre eles (E9, 1.1) que, somadas à
  DA-76, param a administração de acesso.
- **Decisão:** exceção à geração pela tela, só no servidor:
  - `--recuperar <e-mail> --arquivo <arquivo> --confirmar` no serviço `primeiro-acesso`; sem `--confirmar`, só simula;
  - só para administrador ativo;
  - senha provisória de 24 h num arquivo novo, troca obrigatória, sessões derrubadas;
  - trilha com `origin: 'server-recovery'`;
  - aviso único a cada administrador no próximo acesso.
- **Por que não é poder novo:** quem tem acesso ao Docker da máquina já tem o banco inteiro (os segredos estão nos volumes). O
  comando só torna rastreável o que, sem ele, exigiria mexer no banco à mão.
- **Não grava em `password_issuances`:** nenhuma pessoa viu a senha. A guarda do arquivo é a da pasta `primeiro-acesso`
  (roteiro, passo 7), e o arquivo é apagado no mesmo dia.
- **Também em desenvolvimento:** só o `--recuperar`, só num banco `*_dev` e com o arquivo **dentro de `.qa/`** (ignorado pelo
  Git; conferido antes, como no seed), para o QA no localhost (`npm run qa:recuperar`).
  A criação inicial e o `--renovar` continuam só em homologação e produção.
- **Limites aceitos (revisão independente, 17/11/2026):**
  - a tabela de avisos não tem gatilho contra exclusão;
  - o "Entendi" marca o aviso como visto, mas não vai para a trilha. A recuperação em si vai.
  - Se o arquivo não puder ser gravado depois do banco, o comando diz que o banco já foi alterado e pede para repetir com
    outro nome de arquivo.

### DA-80 — Criar usuário pelo comando do servidor na homologação (sem segundo administrador ativo)
- **Situação:** DECIDIDA para a homologação (Bruno, 18/11/2026; E9.1). **Reavaliar antes da produção** (junto com a DA-76).
- **Contexto:** na homologação, o segundo administrador inicial não vai acessar o sistema. Sem ele, ninguém aprova o pedido
  de criação de usuário que o Bruno faz pela tela (quem pede não aprova, K06).
- **Decisão:** na homologação, a criação pelo servidor (TI) **substitui a dupla aprovação**, registrada na trilha:
  - `--criar-usuario <e-mail> --nome "<nome>" --perfis A,B --arquivo /saida/<arquivo> --confirmar` no serviço
    `primeiro-acesso`; sem `--confirmar`, só simula;
  - recusa perfil inexistente ou inativo, a soma de perfis que a segregação barra (DA-41) e **qualquer perfil que
    administre acesso** (o ADMIN ou outro com permissão em usuários, perfis ou aprovações de acesso; revisão da E9.1, M1):
    administrador continua pela tela, com a dupla checagem;
  - um usuário por vez, já ativo, com senha provisória de 24 h num arquivo novo (nunca sobrescreve), troca obrigatória no 1º
    acesso; nada na tela;
  - trilha com `origin: 'server-create'` e o nome (o cadastro de usuários identifica a pessoa pelo e-mail; o nome fica só
    na trilha); nada em `password_issuances` (ninguém viu a senha);
  - aviso único a cada administrador ativo no próximo acesso: "Usuário <login> criado pelo comando do servidor em <data/hora>";
  - se a senha vencer antes do 1º acesso, `--renovar <e-mail> --arquivo <arquivo novo>` vale também para quem foi criado
    por este comando.
- **Onde roda:** homologação e desenvolvimento (no QA do localhost, só num banco `*_dev` e com o arquivo dentro de `.qa/`).
  **Na produção, o comando recusa** até esta DA ser reavaliada.
- **Por que não é poder novo:** o mesmo da DA-79: quem tem acesso ao Docker da máquina já tem o banco inteiro; o comando
  deixa rastreável o que, sem ele, exigiria mexer no banco à mão.

### DA-81 — Regra × dado do mês: o dado do mês é lançamento, sem aprovação
- **Situação:** DECIDIDA (Bruno, 19/11/2026, depois do teste do Pedro na homologação; E9.3). Inclui o C8.
- **Regra:**
  - **dado do mês** (preço do diesel, pesagens, faturas, kWh, ocorrências do gerador) é **lançamento** na competência
    **aberta**, sem aprovação; a trava continua no **fechamento**, que é aprovado e mostra o cálculo;
  - **regra** (parâmetro com vigência: percentuais, fatores, tabelas de divisão, contrato, os clientes de papel especial)
    continua **com aprovação** (DA-31, DA-41).
- **O que já era lançamento:** faturas e custos do mês, leituras e consumos do G3 e do G1+G2, câmaras, ocorrências do gerador,
  valores do lixo (lixo G1/G2, G3 e CADRI), lançamentos do ABL e ajustes (DA-42).
- **O que muda nesta entrega:**
  - **preço do diesel** (`gerador.preco_diesel`, C8): campo do mês no gerador;
  - **pesagens do lixo** em kg (`lixo.pesagem_g12`, `_cliente_g2g3`, `_cliente_contrato`, `_via`; DA-55): campos do mês no
    lixo.
- **Como fica o parâmetro antigo (confirmado pelo Bruno em 19/11/2026):**
  - continua existindo e vale **só quando o mês não tem o lançamento**. Assim, os meses já lançados não mudam de valor nem de
    hash;
  - sem lançamento no mês e sem parâmetro, o cálculo recusa com "… (lance no mês)";
  - quando o Pedro confirmar que o valor vem sempre do mês, o parâmetro pode sair do catálogo numa entrega futura (com a
    migração dos valores vigentes para os meses abertos).
- **Pergunta ao Pedro (Q7 do roteiro de dados reais, 0.3):** caminhão e controle de pragas (`lixo.caminhao`, `lixo.pragas`, "valor mensal") e os fatores do
  gerador (consumo L/h, geração kW, manutenção e depreciação por kW) também mudam todo mês? No SIGA eles ficam no mês (são
  copiados do mês anterior). Se sim, entram nesta mesma regra.
- **Implementação:** `src/server/core/shared/month-values.js`; seções `valores` (gerador) e `pesagens` (lixo); migration
  `20261119120000_e9_3_dados_do_mes` (só `ADD COLUMN NULL`); testes DM-001 a 004.

### DA-82 — Carga inicial do SIGA pelo backup JSON, num pedido só
- **Situação:** DECIDIDA (Bruno, 19/11/2026; E9.4).
- **Fonte:** o **backup JSON** que o SIGA exporta (botão "backup" da Home: `SIGA-backup-AAAA-MM-DD.json`; ou o espelho
  `SIGA-dados.json`). O `SIGA_v39.45.html` não serve: é a página salva com as sementes de fábrica.
- **Como funciona:**
  - a tela **Carga do SIGA** lê o arquivo **no navegador**, e só as chaves dos rateios vão ao servidor;
  - **prévia:** mostra os clientes, cada grafia do SIGA com o cliente do Pulso a que vai, os grupos, as áreas, a regra
    fiscal, os contatos (só em número), os parâmetros, o que não entra e os erros;
  - **confirmar:** gera **um pedido** com as etapas **cadastro** e **parâmetros** (o APROVADOR, DA-41). Nada é gravado antes
    da aprovação;
  - **aprovado:** a carga roda pelos mesmos casos de uso da tela (grupos, clientes, contatos, áreas do ABL, parâmetros e
    tabelas de divisão), numa transação, e cada gravação vai para a trilha com a referência ao pedido.
- **Regras:**
  - o **mês inicial** das vigências é escolhido na carga;
  - grafias iguais sem acento e sem caixa vão para o mesmo cliente, e a prévia permite juntar ou separar;
  - cada grafia vira um "nome na planilha" (alias) da origem em que apareceu;
  - do G3, do gerador e do lixo vale o **mês mais novo** do backup (no SIGA, cada mês copia o anterior);
  - a regra fiscal de cada cliente vem do lançamento do ABL **mais novo**;
  - **cliente que já existe no Pulso não muda**: só entra, pelo id, nas tabelas de parâmetros;
  - a prévia confere as **mesmas regras da tela** e mostra o erro antes do envio: tabela que não soma exatamente 100%,
    percentuais fora de 0 a 100, % fixo e % de imposto fora da faixa, parâmetro fora do mínimo e do máximo, código com mais
    de 40 caracteres, vigência que não cabe e mês inicial antes de um mês fechado. Contato sem nome ou com e-mail inválido
    não entra e aparece na lista do que não entra (revisão da E9.4, A1).
- **O que não entra (a tela de prévia lista):**
  - **CNPJ e razão social** (não existem no SIGA): completar depois, no cadastro;
  - **o cliente dividido G2/G3 e o cliente com contrato fixo** do lixo: no SIGA são campos do código, sem nome, então são
    escolhidos em Parâmetros. Os códigos CV deles estão no backup (`xodoCv`, `swiftCv`) e aparecem na prévia, para cadastrar
    na tela;
  - **as pesagens do lixo** (no SIGA são frações, não kg, e desde a DA-81 são dado do mês);
  - **os relógios, as categorias de custo e o CM % ALVO** do G3;
  - **os lançamentos e as exceções** dos meses passados.
- **Testes:** só com o backup **fictício** `tests/fixtures/siga-backup-ficticio.json` (gerado por
  `scripts/montar-backup-siga-ficticio.mjs`; clientes CLI-xx, e-mails @exemplo.test).

### DA-83 — Autoaprovação na homologação (o Pedro testa sozinho)
- **Situação:** DECIDIDA para a homologação (Bruno, 23/11/2026; E9.4.1).
- **Pendência de produção:**
  - desligar a chave;
  - ter o APROVADOR (o Jhony; decisão do Pedro em 23/11/2026: o Jhony só entra na produção);
  - começar com **base nova**, sem cópia da homologação. Mesmo assim, sem a chave, um pedido com etapa autoaprovada
    **não pode ser aprovado**: ele é reprovado e pedido de novo (revisão da E9.4.1, M1).
- **Contexto:** o Pedro (OPERADOR + DIRETORIA) testa sozinho na homologação, e ninguém aprova os pedidos dele (quem pede não
  aprova, K06).
- **Decisão:** a configuração `PULSO_HOMOLOG_AUTOAPROVACAO=1` (no `.env` da homologação) deixa **quem fez o pedido decidir as
  etapas do próprio pedido**, mesmo sem a permissão de aprovar:
  - cada etapa continua sendo uma decisão (a carga do SIGA continua com cadastro e parâmetros, DA-41): a pessoa aprova uma
    de cada vez;
  - a tela de Aprovações e o pedido mostram o aviso **"Aprovação pelo próprio solicitante (homologação)"**, e o pedido abre em
    "Para eu decidir";
  - **na trilha**, cada decisão assim leva a marca `selfApproval` (no contexto da decisão e na etapa), e o pedido mostra
    "(aprovação pelo próprio solicitante)" na etapa e na decisão;
  - **nada mais muda:** quem não fez o pedido continua precisando da permissão da etapa; a pessoa afetada pelo pedido (ex.:
    incluída num perfil) continua sem decidir; os bloqueios da senha provisória e da segregação de perfis (DA-41) continuam.
- **Onde vale:** homologação e o computador do TI (development e test, para o QA e os testes). **Em produção o servidor recusa
  subir** com a chave em 1 (teste AUTO-001). Vazio ou `0` = desligada (o padrão). O nome do ambiente no sistema é `PULSO_ENV`
  (no pacote, já fixo em `homologacao`).
- **Implementação:** `src/server/config.js` (`selfApproval`), `core/approvals/approval-service.js`, `/api/ambiente`
  (`autoaprovacao`), tela `pages/approvals.js`; testes AUTO-001 a 005 e o E2E `e9-4-1-autoaprovacao` (num segundo servidor
  de teste com a chave ligada).

## NSI-36 — Projetos (GEP), regras do SIGA v39.68 (30/12/2026)

As respostas do SIGA às perguntas GEP-1 a GEP-9 estão em `docs/planos/nsi36-projetos-gep.md`, seção 6. Aqui ficam só as
lacunas e as divergências.

### DA-84 — O GEP substitui o "Cronograma de Implementação"? (GEP-1)
- **Situação:** ABERTA (pergunta ao Pedro).
- **Contexto:** o SIGA v39.68 monta o GEP sobre a planilha `GEP_Controle_Portfolio_Projetos` e o deixa "separado da OPERAÇÃO
  por enquanto" (v39.68:2-11). Não fala do Cronograma de Implementação da v39.30 (`fase2-facilities.md`, seção 9.2).
- **Enquanto isso:** nada do Cronograma entra no módulo. **Não bloqueia** a entrega das regras.

### DA-85 — Trazer os projetos do backup do SIGA (`prj_dados`)? (GEP-7)
- **Situação:** ABERTA (pergunta ao Pedro e ao Bruno).
- **Contexto:** o SIGA guarda os projetos na chave `prj_dados` do backup (v39.68:12, 14). A carga do SIGA (DA-82) só lê as
  chaves dos rateios. O SIGA define a importação da **planilha GEP** (v39.68:507-576), e é ela que esta entrega faz.
- **Enquanto isso:** a entrada dos projetos existentes é pela importação da planilha, com prévia. O `prj_dados` não é lido.
  **Não bloqueia.**

### DA-86 — Anexos no projeto (GEP-8)
- **Situação:** ABERTA (pergunta ao Pedro).
- **Contexto:** o SIGA não guarda anexo no projeto. A Fase 2 tem a base comum de anexos (F1).
- **Enquanto isso:** sem anexos. **Não bloqueia.**

### DA-87 — Assinatura da pauta semanal
- **Situação:** PROPOSTA ADOTADA (provisória).
- **Contexto:** o SIGA fecha o texto da pauta com a assinatura da configuração e, se vazia, com o nome e o cargo de uma pessoa
  escritos no código (v39.68:271). O Pulso não grava nome de pessoa no código.
- **Proposta:** parâmetro de texto `projetos.pauta_assinatura`, com vigência, **vazio por padrão** (sem assinatura). Quem tem a
  permissão de parâmetros preenche pela tela.

### DA-88 — Nada é apagado no GEP; status manual com motivo
- **Situação:** PROPOSTA ADOTADA (provisória).
- **Contexto:** o SIGA exclui o projeto com o diário e o histórico (v39.68:424-427) e apaga registro do diário
  (v39.68:413-417). No Pulso nada é apagado (CLAUDE.md).
- **Proposta:**
  - projeto: **arquivar** e reativar com justificativa, como já faz a base (GEP-B3);
  - registro do diário: **anular** com justificativa de 10 a 500 caracteres; continua na ficha, riscado, e não conta para
    a situação "risco ou pendência em aberto";
  - status manual: o SIGA aceita qualquer situação da lista e só põe o foco no motivo para Bloqueado e Suspenso
    (v39.68:373-378). O Pulso **exige o motivo** (até 500 caracteres) para qualquer status manual.

### DA-37 — Lacunas conhecidas do padrão
- **Situação:** registro.
- **Contexto:** Git sem remoto corporativo (K12) e sem login corporativo (Entra ID). São lacunas do próprio padrão Serbom, listadas na Trilha seção 2.1, e não reprovam o sistema. Ficam registradas na auditoria de cada entrega.
