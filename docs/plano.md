# Plano — Pulso: os rateios do Centro Logístico (VSA Anhanguera)

**Situação:** **aprovado pelo Bruno em 28/10/2026**, com as respostas registradas em `decisoes-em-aberto.md`. Nas divergências entre o prompt e o SIGA, vale o código do SIGA, exceto no painel de conferência, onde vale o prompt.
**Base de regras:** SIGA v39.30 (`docs/referencia/SIGA_v39.30_codigo-fonte/`, build de 21/10/2026, SHA-256 `ba995bdd…1145`).
**Base técnica:** PeopleFlow v21 (`C:\Projetos\PeopleFlow-v21`), copiado e adaptado; sem dependência em tempo de execução.
**Dúvidas e divergências:** `decisoes-em-aberto.md` (IDs `DA-xx`). Nenhuma está resolvida aqui; quando o plano precisa de uma, usa a proposta marcada **[PROPOSTA]**, sempre como parâmetro ou bloqueio, nunca como constante.

Citações do SIGA: `15:164` = `src/js/15-energia-g3-rateio-rs.js`, linha 164.

---

## 0. O que a leitura do SIGA confirmou (resumo)

- **G3 set/2026 bate exatamente:** rodei o `g3rsCalc` original em Node, isolado. Resultados:
  - tarifa 0,3687575101;
  - C = 2.236.755,4663 e C − D = 2.222.390,4663;
  - totais por cliente: Seara 366.965,1796 · Friboi 228.612,9621 · Swift 645.284,0919 · Assaí 689.167,1928 · GPA 459.805,6060 · Ediva 2.356,3605.

  Todos ficam dentro de R$ 0,01 dos valores do PMBOK (CT06/CT07). **Condição:** é preciso aplicar os custos do `G3RS_PATCHES` (15:57-66), que o SIGA só carrega pelo botão "Carregar da planilha" (15:247-259). Sem esse passo, set/2026 fica com custos zerados.
- **G1+G2, Gerador e Lixo** já são funções puras ou quase puras, e servem de oráculo sem DOM.
- **ABL** (`lancarRateio`) lê o DOM. O núcleo (18:429-449) e a exceção (18:588-643) serão comparados por meio de um pequeno extrato puro.
- **O SIGA não arredonda nada no cálculo.** Tudo é float, e o arredondamento só existe na tela. Já há resíduos de 1 centavo nos próprios exemplos:
  - G1+G2 set/2026: a soma dos clientes dá 338.322,24 contra o total de 338.322,23;
  - Lixo ago/2026: 25.046,61 contra 25.046,60.

  Esses casos viram testes do arredondamento novo.
- **O texto do pedido diverge do código em vários pontos.** Os principais estão abaixo; todos estão detalhados em `decisoes-em-aberto.md`.

| Tema | O que o código faz | Decisão |
|---|---|---|
| Tarifa G3 | (Σ espelho ENEL em R$ + Mercado Livre) ÷ kWh ponta + fora ponta. O ML vem do fixo (R$ 1.172.958,20) ou do mês | **Siga o SIGA**: parâmetro com vigência (DA-05) |
| Manutenção | Dois valores diferentes: `manutencao_85_g3` (14.365) sai da base da Seara; `manutencao_designada` (5.544,33) é cobrada só do cliente designado | **Siga o SIGA**, com nomes explícitos (DA-06) |
| Lixo | O excedente do Swift vai **52,5% Xodó / 47,5% G1/G2**. Abaixo do contrato, os demais **ganham desconto** | **Siga o código** (DA-14, DA-15) |
| ABL | A exceção é redistribuída pelo **valor após gross-up**, não pela área | **Siga o SIGA**. O % fixo vira parâmetro com vigência (DA-19, DA-21) |
| Conferência | O painel do SIGA não bloqueia nada | **Vale o prompt**: ERRO bloqueia; "soma ≠ 100%" em todos os rateios, exceto o CM % do G3 (INFO) |

---

## 1. Arquitetura (igual ao PeopleFlow)

```
src/server/core/        regra pura (sem banco, rede, relógio ou aleatório; teste de arquitetura)
  money/                aritmética exata (racional em BigInt) + arredondamento + maior resto
  numero-ptbr/          o ÚNICO leitor de números pt-BR (também servido ao front)
  rateios/g3, g1g2, abl, gerador, lixo   cálculos puros: entradas + parâmetros vigentes → resultado
  conferencia/          sinaleiros
  competencia/          máquina de estados do mês
  access, audit, approvals, auth   (copiados do PeopleFlow)
src/server/adapters/    prisma/, pdf/, xlsx/, import/ (planilhas), memory/ (testes rápidos)
src/server/http/        rotas Express, autorização por rota, CSP/Origin
src/web/                JS puro + CSS, el(), tema do PeopleFlow
tests/unit | integration (MySQL real) | e2e (Playwright) | aceite/ (fixtures + oráculo SIGA)
```

- **Dinheiro**
  - Gravado em centavos (`BIGINT`).
  - Quantidades e percentuais como `DECIMAL` exato: kWh `DECIMAL(18,6)`, frações `DECIMAL(24,18)` (o CM % da planilha tem 17 dígitos, 15:69).
  - O cálculo usa **racionais exatos em BigInt**, sem biblioteca de decimal. Arredonda **só na linha final**, a centavos, com meio para cima, como o ARRED do Excel (DA-25).
- **Fechamento por maior resto.** Cada "pool" a distribuir tem as parcelas exatas dos clientes. O total do pool é a soma exata, arredondada. Os centavos que sobram vão para as maiores frações; empate se resolve pela ordem do cadastro de clientes. O resultado:
  - total do cliente = Σ das linhas dele, já arredondadas;
  - total geral = Σ dos pools.
  
  Linhas, cliente e total sempre fecham.
- **Mudança de resultado em relação ao SIGA.** Um cliente com *n* linhas pode variar até *n* × ½ centavo em relação ao float do SIGA. Nos dados de set/2026, a conta prévia fica dentro de R$ 0,01. Se algum caso de aceite passar disso, **paro e mostro**, como pede o prompt.
- **PDF e Excel gerados no servidor.** O documento emitido é guardado, numerado e com hash, então nada é gerado no navegador.
- **Bibliotecas** (versões confirmadas na E0 pela regra das 2 semanas; DA-27):
  - Excel: SheetJS CE 0.20.3, a mesma do PeopleFlow, já auditada, que escreve fórmulas;
  - PDF: pdfkit.
- **Infra própria** (memória: nunca reaproveitar recurso de outro projeto):
  - containers, volumes, chaves de backup, segredos e portas próprias;
  - MySQL 3320, app 5190, E2E 5191, HTTPS 8543, para não colidir com o PeopleFlow (3310/5080/E2E 5180/8443).

## 2. Modelo de dados

Convenções:
- `id` numérico;
- `criado_em` e `criado_por` em tudo;
- vigência = `vigencia_inicio` (competência AAAA-MM, inclusiva) e `vigencia_fim` (nula = em aberto), **sem sobreposição** para a mesma chave (validado no core e por teste de integração);
- nada é apagado: o que muda gera nova vigência ou nova versão.

### 2.1 Base técnica (copiada do PeopleFlow)
`users`, `profiles` (ADMIN, OPERADOR, APROVADOR, FINANCEIRO e DIRETORIA como **seed**, nunca enum), `user_profiles`, `grants` (perfil × módulo × ação), `audit_entries` (append-only por trigger: quem, quando, entidade, antes, depois), `approval_requests` (quem pede, quem decide, motivo, resultado; quem pede não aprova).

### 2.2 Cadastros
| Tabela | Campos principais | Observação |
|---|---|---|
| `clientes` | nome_curto, razao_social, cnpj, ativo | Chave = `id`. Nunca vínculo por texto |
| `cliente_aliases` | cliente_id, origem (planilha G3, ABL, G1G2, gerador, lixo), texto | Faz "JBS - Seara", "Seara", "FM" e "FM Logistic" apontarem para o mesmo cliente na importação (DA-30) |
| `grupos` | codigo (G1, G2, G2 ADM, G3, G3 Fria, G3 Outras, Diversos), nome | Dado, não enum |
| `cliente_grupos` | cliente_id, grupo_id, vigência | Um cliente pode estar em vários grupos (Swift em G1 e G3; Yusen em G2 e G2 ADM) |
| `cliente_fiscal` | cliente_id, emite_nf, pct_imposto, vigência | Substitui a regex `/sendas\|seara\|swift/i` (18:161) |
| `cliente_codigos` | cliente_id, rateio, tipo (CV, UC), codigo, vigência | CV do gerador/lixo (06:17-20, 07:21-26), UC estável (hoje depende da posição, 16:258) |
| `cliente_contatos` | cliente_id, nome, email | **Dado pessoal**: acesso restrito e mascarado na trilha |
| `relogios` | codigo, nome, unidade_leitura (leitura × fator ou kWh direto), cobrado (s/n), destino (cliente ou tabela de divisão), vigência | Relógios 1, 2, 3, 6 e Ediva (15:37, 15:123-128) |
| `categorias_custo` | rateio, codigo, nome, descricao_cliente, entra_em (A, fallback, só aviso), ordem, vigência | 9 do G3 (14:10-14), 7 do G1+G2 (13:6-18) |
| `linhas_espelho_enel` | codigo, rotulo, tem_quantidade, unidade, ordem, vigência | As 16 linhas de 15:18-26 |

### 2.3 Parâmetros com vigência (zero constante de negócio no código)
| Tabela | Uso |
|---|---|
| `parametro_definicoes` | catálogo: chave, rateio, tipo (fração, R$, kWh, texto, cliente), unidade, faixa válida, descrição |
| `parametro_valores` | chave, cliente_id (opcional), valor, vigência, justificativa |
| `distribuicoes` + `distribuicao_itens` | tabelas de divisão versionadas **como conjunto**. A vigência é do conjunto inteiro, e a soma = 100% é validada antes de gravar |

Exemplos de chaves (o catálogo completo entra na E1):
- **G3**
  - `g3.cm_pct_alvo[cliente]`;
  - `g3.cm_fonte_padrao` (planilha, regra ou simples) e `g3.base_modo` (como planilha ou normalizado);
  - `g3.ajuste_ac` (cliente que cede, cliente que recebe, prefixo `AC1_PV`);
  - `g3.fator_relogio[relógio]` (40);
  - `g3.ml_tarifa_fonte` (fixo ou do mês) e `g3.ml_tarifa_fixo` (1.172.958,20);
  - `g3.cliente_manutencao_designada` (quem paga a `manutencao_designada`) e `g3.cliente_base_menos_manutencao_85` (Seara);
  - `g3.relogios_outros_clientes_no_pdf` (agrupados ou nominais);
  - distribuições `g3.vestiario` (Swift 16,57 / Assaí 33,05 / GPA 50,38) e `g3.vuc` (Seara 50 / Friboi 50).
- **ABL:** `abl.tx_adm_padrao` (15%), `abl.percentual_fixo[cliente, grupo]`.
- **Gerador:** `gerador.litros_hora`, `kw_hora`, `preco_diesel`, `manut_kw`, `deprec_kw` e a distribuição `gerador.clientes`.
- **Lixo:**
  - `lixo.adm_pct` (13,5);
  - `lixo.pesos` (G1/G2, Xodó, Swift, Via) e `lixo.ajuste_pesos`;
  - `lixo.xodo_pct_g12`;
  - `lixo.swift_contrato` (3.500) e `lixo.swift_part_g12`;
  - `lixo.xodo_split_g2`;
  - a distribuição `lixo.clientes` (pct e ajuste de ADM);
  - `lixo.caminhao`, `lixo.pragas`.
- **Conferência:** `conferencia.variacao_max` (20%) e as tolerâncias.

**Como valer:**
- O cálculo de uma competência lê **os parâmetros vigentes naquele mês**.
- Mudar um parâmetro gera nova vigência.
- [PROPOSTA DA-31] a mudança entra pela fila de aprovação, como no PeopleFlow (bloco K06).

### 2.4 Competência e entradas do mês
| Tabela | Campos |
|---|---|
| `competencias` | mes (AAAA-MM), unique |
| `competencia_rateios` | competencia_id, rateio (G3, G1G2, ABL, GERADOR, LIXO), estado (ABERTO, EM_CONFERENCIA, FECHADO), versão. [PROPOSTA DA-32] estado **por rateio**, porque a fatura ENEL e o lixo chegam em datas diferentes |
| `reaberturas` | competencia_rateio_id, justificativa, approval_request_id — **substituída pela DA-69** (E7.2): o mês fechado não reabre |
| `g3_espelho_enel` | competencia, linha, quantidade, valor_centavos |
| `custos_mes` | competencia, categoria_id, valor_centavos (G3 e G1+G2) |
| `leituras_relogio` | competencia, relogio_id, leitura ou kWh |
| `g3_consumos` | competencia, cliente_id, apoio_kwh, cm_kwh, cm_pct_planilha (col. L) |
| `g3_camaras` | competencia, cliente_id, codigo, kwh, sem1..sem5 (o mesmo código pode existir em dois clientes, 14:82) |
| `g3_regra_cm_mes` | competencia, base_kwh (AJ9, digitada; DA-09), cm_fonte do mês |
| `g1g2_consumos` | competencia, cliente_id, kwh |
| `abl_areas` | cliente_id, grupo_id, area_m2, vigência (fonte `ABL_Julho_2026.xlsx`, 18:8-36) |
| `abl_lancamentos` | numero, competencia, descricao, valor_centavos, data, tx_adm, grupos |
| `abl_participantes` | lancamento_id, cliente_id, grupo_origem, area_usada, pct_fixo, emite_nf, pct_imposto (cópia do vigente) |
| `gerador_ocorrencias` | competencia, queda (data e hora), retorno (data e hora), obs |
| `lixo_mes` | competencia, lixo_g12, lixo_g3, cadri (centavos) |
| `ajustes` | competencia_rateio_id, cliente_id, tipo (VALOR ou KWH_EXIBICAO), valor, **justificativa obrigatória**, mostrar_no_demonstrativo, autor, data. ABL: `valor_a_pagar` da exceção de pagamento |
| `importacoes` | tipo, arquivo (nome, tamanho, SHA-256), estado (PREVIA, CONFIRMADA, DESCARTADA), erros, autor. A prévia fica em staging e só grava na confirmação |

### 2.5 Resultados, documentos e conferência
| Tabela | Campos |
|---|---|
| `calculos` | competencia_rateio_id, versão, hash das entradas e dos parâmetros, criado_por. Recalcular gera nova versão |
| `calculo_linhas` | calculo_id, cliente_id, componente (consumo, VUC, manutenção, relógio, ajuste…), valor_exato (texto racional), valor_centavos |
| `sinais_conferencia` | calculo_id, codigo, nivel (INFO, ALERTA, ERRO), mensagem, dados |
| `demonstrativos` | numero (sequencial; DA-34), competencia_rateio_id, calculo_id, cliente_id, versão, tipo (PDF cliente, Excel interno, comunicado), sha256, arquivo, mapa_letras (interno), emitido_por, aprovado_por, substitui_id |

## 3. Regras de cada rateio (linguagem de negócio, com origem no SIGA)

### 3.1 Energia G3 (15:111-203 `g3rsCalc`; 14:117-143 CM %)
1. **Tarifa unitária** (15:114-121): tarifa = (Σ R$ das 16 linhas do espelho ENEL + Mercado Livre) ÷ (kWh ponta + kWh fora ponta).
   - O Mercado Livre é o **valor fixo vigente** (1.172.958,20) ou o **custo de ML do mês**, conforme `g3.ml_tarifa_fonte` (DA-05).
   - A tarifa sem ultrapassagem é só informativa.
2. **Relógios internos (B)** (15:123-139):
   - kWh = leitura × fator (Relógio 6, 1 e 2) ou kWh direto (Relógio 3, Ediva);
   - R$ = kWh × tarifa.
   - Relógio 3 → 100% do Assaí. Relógio 6 → tabela do vestiário. Ediva → linha própria. Relógios 1 e 2 são lidos e não cobrados (DA-07).
   - Sem tarifa, Ediva e Relógio 6 usam o custo digitado como reserva. **[PROPOSTA]** no sistema novo, sem tarifa é **erro** e o cálculo não fecha.
3. **A** = ENEL + Mercado Livre + Encargo de Reserva + Gestão M.L. + Manutenção 85% G3, conforme as categorias marcadas "entra em A" (15:15, 15:146).
4. **C = A − B.** A base do cliente `g3.cliente_base_menos_manutencao_85` (Seara) é **`base_seara` = C − `manutencao_85_g3`**, onde `manutencao_85_g3` é o custo "Manutenção Preventiva Subestação (85% G3)" do mês: R$ 14.365,00 em set/2026 (15:150-151). No SIGA essa variável se chama `D85`.
5. **CM % de cada cliente** (14:138-143), pela fonte do mês:
   - **planilha:** coluna L;
   - **regra:** ALVO ± ajuste AC, com ajuste = Σ kWh das câmaras `AC1_PV*` da Friboi ÷ base AJ9; a Seara cede e a Friboi recebe (14:122-133);
   - **simples:** CM kWh do cliente ÷ Σ CM kWh.
   
   Cliente sem ALVO no modo regra cai no simples (14:142, DA-10). **A soma pode passar de 100%** (regra de negócio, DA-01). O modo "normalizado" é um parâmetro, desligado por padrão.
6. **Cliente** = base × CM % + VUC × participação + **`manutencao_designada`** + Relógio 6 × participação + Relógio 3 (se destino) + ajustes. **Ediva** = relógio dela + ajustes (15:183-187).
   - A `manutencao_designada` vale só para o cliente de `g3.cliente_manutencao_designada`. É digitada no mês (R$ 5.544,33 em set/2026; 15:144/170) e **não tem relação calculada** com a `manutencao_85_g3`.
   - Nenhum campo se chama só "D". No SIGA, a variável `D` = VUC + manutenção designada (15:152), e o "D" da base da Seara é o `D85`.
7. **VUC** (15:140-143): kWh do VUC × tarifa, quando houver kWh; senão, o custo "Tomada Carro Elétrico (VUC)" do mês.
8. **Pools para o maior resto:** consumo (CM %), VUC, Relógio 6 e cada item 100% de um cliente.
9. **Controles** (15:189-202):
   - custo total = A + VUC + `manutencao_designada`;
   - total cobrado e diferença;
   - excedente do CM % = C × (Σ − 1), como **INFO** no painel e no relatório interno;
   - avisos de Restaurante > 0, divisões ≠ 100% e ML fixo ≠ ML do mês.
10. **Demonstrativo** (15:451-746, layout v39.26+, 1 página A4):
    - cabeçalho;
    - valor do mês e % câmara/apoio;
    - quadros de kWh;
    - composição;
    - resumo [A]/[B]/[C] ("C − manutenção 85% G3" só para o cliente de `g3.cliente_base_menos_manutencao_85`, **decidido pelo parâmetro e não pelo nome**, corrigindo 15:493-508);
    - câmaras com semanas.
    
    Os relógios de outros clientes vão **agrupados** em "relógios internos de outros clientes" por padrão (DA-03). Ajuste com `mostrar` vira linha própria; sem `mostrar`, soma no consumo. Na geração em lote, cliente com total zero é pulado.

### 3.2 Energia G1+G2 (16:13-23, 247)
- tarifa = Σ custos do mês ÷ Σ kWh dos clientes;
- cliente = kWh × tarifa;
- % = kWh ÷ total.

No sistema novo:
- **só as categorias vigentes** entram no total (o SIGA soma qualquer chave gravada, 16:14);
- o kWh de exibição é um ajuste `KWH_EXIBICAO` com justificativa e não muda R$ (16:49-73), e o % mostrado segue o kWh real (DA-22);
- a manutenção 15% G1/G2 é digitada (DA-23);
- PDF por cliente com os totais do grupo (16:333-480);
- Excel interno com a fórmula da tarifa;
- pool único (maior resto) sobre o total de custos.

### 3.3 Rateio por área ABL (18:418-464, 588-643)
1. Participantes = união dos grupos marcados. Quando um cliente aparece em mais de um grupo, vale o grupo escolhido explicitamente no lançamento, e não "a primeira ocorrência" (18:328, DA-21). Vacância e "Outros" **não** entram marcados por padrão (DA-21).
2. Clientes com % fixo vigente: valor = total × % fixo. Soma dos fixos ≥ 100% → recusado.
3. Demais clientes: restante × área ÷ Σ áreas.
4. Gross-up em cascata: ÷ (1 − tx adm.) para todos e, se o cliente emite NF, ÷ (1 − imposto) (18:588-610). Taxa fora de [0, 100) → **erro** (o SIGA ignora em silêncio).
5. Exceção de pagamento (**siga o SIGA**, DA-19): o cliente com valor negociado paga esse valor (com justificativa). A diferença (Σ calculado − Σ negociado) é redistribuída entre os demais **proporcionalmente ao valor após gross-up** (18:622-643).
   - Recusado: todos com exceção, ou valor final negativo.
6. Saídas:
   - % de participação = parte do total do lançamento (o SIGA imprime a parte dentro do grupo por área, 18:446, DA-20);
   - comunicado por cliente a partir de um modelo (18:58-77);
   - PDF de orçamento;
   - Excel interno com fórmulas (18:735-1000).
   
   Número do lançamento sequencial e sem ambiguidade (DA-34).

### 3.4 Gerador G3 (06:50-61, 165)
- R$/kW = L/h ÷ kW/h × preço do diesel + manutenção/kW + depreciação/kW.
- Por ocorrência: horas = retorno − queda, com **data e hora**. A virada de dia sai das datas, e a duração ≥ 24 h passa a ser possível (o SIGA só usa hora, 06:51-56, DA-17).
  - valor = horas × kW/h × R$/kW;
  - só entram as ocorrências **da competência**, contadas pela data da queda (o SIGA soma a lista inteira, DA-17).
- Cliente = total × % (distribuição vigente, soma = 100% validada). Pool único.

### 3.5 Lixo orgânico (07:51-87 `lixoCalc`)
**Siga o código** (DA-14, DA-15). O passo a passo completo e o exemplo resolvido entram em `docs/regras/lixo.md` **no primeiro commit da E5, antes do código**, incluindo o excedente do Swift (52,5% Xodó / 47,5% G1/G2) e o desconto quando o Swift fica abaixo de R$ 3.500.

Resumo:
1. lixo = G1/G2 + G3.
2. tx adm. = (lixo + caminhão + pragas) × 13,5%, **sem o CADRI**.
3. pool ADM = caminhão + pragas + tx adm. + CADRI.
4. Pesos (G1/G2, Xodó, Swift, Via) com ajustes. A Via é redistribuída pelas fatias G1/G2, Xodó e Swift, e as mesmas fatias dividem o ADM.
5. O Xodó recebe 5% do bloco G1/G2 (lixo, Via e ADM).
6. Cada cliente G1/G2: (A) lixo × % + (B) Via × % + (C) ADM × (% ÷ Σ% + ajuste de ADM).
7. **Swift:** paga o contrato (3.500). O excedente vai 50% × % para G1/G2 e o resto + 5% disso para o Xodó (= 52,5%, DA-14). Abaixo do contrato, a diferença vira desconto dos demais (DA-15).
8. Divisão G2/G3 do Xodó: só informativa (DA-16).
9. Controles: Σ% + Xodó = 100; Σ ajustes ADM = 0; pesos = 1; cobrado = total. **[PROPOSTA]** no sistema novo esses controles são **erros que bloqueiam** o fechamento.

### 3.6 Leitor de números pt-BR (um só, em `core/numero-ptbr`)
- Aceita: `1.234,56`, `1234,56`, `1234`, `R$ 1.234,56`, `-1.234,56`, `(1.234,56)`.
- **Recusa** com mensagem:
  - `1.234` (milhar ou decimal?);
  - `1,234` (três casas após a vírgula num campo de R$);
  - `1.23`, `1234.56`;
  - misturas e texto.
- As regras por tipo de campo (R$ 2 casas, kWh até 6, % até 17) são parâmetros do campo. O front recebe o mesmo módulo, servido pelo servidor. Origem do problema: `sigaLerNumero` (04:9-36), `g3rsN` (15:107) e `parseFloat` (16:37, 18:301), três leitores diferentes (achado M09).

### 3.7 Importação de planilhas
Fluxo:
1. upload (limite de tamanho; só .xlsx);
2. leitura com SheetJS em **adapter**;
3. validação de esquema no core (abas e colunas obrigatórias, tipos, mês, clientes resolvidos pelos aliases);
4. **prévia** com o que muda em relação ao que já está gravado;
5. confirmação por quem tem permissão;
6. gravação na mesma transação da trilha.

Arquivo recusado não grava nada. **Os layouts dependem das planilhas reais** ("Informações Gerais", consumos, câmaras), que ainda não chegaram (DA-28). Até lá, a E2 trabalha com digitação e com a carga das fixtures.

### 3.8 Painel de conferência (base: 04:126-183, ampliado; **aqui vale o prompt**)
ERRO bloqueia o fechamento; ALERTA e INFO não. "Soma ≠ 100%" vale para todos os rateios, exceto o CM % do G3, que é só INFO (excedente propositado, DA-01).

| Sinal | Nível | Bloqueia fechar? |
|---|---|---|
| Fatura/espelho vazio ou tarifa ≤ 0 | ERRO | sim |
| Categoria de custo obrigatória zerada | ALERTA | não |
| Mês igual ao anterior (custos, kWh ou fatura) — mês anterior **pelo calendário**, não pela posição (04:162) | ALERTA | não |
| Variação > 20% (parâmetro) no total do cliente | ALERTA | não |
| Cliente com total ≤ 0 | ERRO | sim |
| Soma de % ≠ 100% em tabelas de divisão (vestiário, VUC, gerador, lixo, ABL fixos) | ERRO | sim |
| Soma do CM % G3 ≠ 100% (excedente propositado, DA-01) | INFO com o valor em R$ | não |
| Ajustes no mês | INFO (lista com justificativa) | não |
| Controles do lixo (seção 3.5, passo 9) | ERRO | sim |
| Sem mês anterior | INFO | não |

## 4. Telas
1. Login (e troca de senha).
2. Início: competência atual, estado de cada rateio, sinais de erro e pendências de aprovação.
3. Clientes: lista, detalhe (grupos, fiscal, códigos, aliases, contatos).
4. Parâmetros: por rateio, valor vigente, histórico de vigências, nova vigência (pela fila).
5. Competências: abrir mês, estados por rateio, enviar para conferência, pedir fechamento (a reabertura saiu na E7.2, DA-69).
6. Importações: enviar arquivo, prévia, confirmar ou descartar, histórico.
7. Energia G3: espelho ENEL, custos, relógios, consumos e câmaras, CM % (fonte e prévia dos três modos), resultado, ajustes.
8. Energia G1+G2: custos, consumos, resultado, ajustes.
9. ABL: áreas e % fixos (cadastro com vigência), lançamentos (novo, participantes, exceções), comunicado.
10. Gerador: ocorrências, resultado.
11. Lixo: valores do mês, resultado com controles.
12. Conferência: painel por competência e rateio.
13. Aprovações: "para eu decidir" e "minhas solicitações" (do PeopleFlow).
14. Demonstrativos: emitir lote (pede aprovação), versões, baixar PDF, Excel interno, comunicado.
15. Trilha de auditoria: consulta com filtros (ADMIN, DIRETORIA).
16. Usuários e perfis (ADMIN).

Perfis × ações [PROPOSTA DA-33]:

| Perfil | Pode |
|---|---|
| OPERADOR | lança, importa, calcula, pede fechamento ou emissão |
| APROVADOR | aprova o que outra pessoa pediu |
| FINANCEIRO | consulta e exporta mês fechado (PDF e Excel) |
| DIRETORIA | consulta tudo, inclusive a trilha |
| ADMIN | usuários, perfis, parâmetros (pela fila) |

## 5. Testes de aceite (no `npm run ci`)
- **Fixtures** em `tests/aceite/fixtures/`, extraídas dos patches do SIGA e das sementes, **com os clientes como códigos** (`CLI-01`…; DA-35):
  - `ENERGIA_G3_PATCHES` (14:82) + `G3RS_PATCHES` (15:47-67) + `G3RS_CMPCT_PRECISO` (15:69) para ago e set/2026;
  - G1+G2 jul e set/2026 (13:38-86);
  - ABL OPS-3641 (18:207-230);
  - gerador ago/2026 (06:29-30);
  - lixo ago/2026 (07:34).
  
  Esses dados são valores reais de clientes (DA-35).
- **Valores do PMBOK** (CT06/CT07), tolerância R$ 0,01: tarifa 0,368758; C 2.236.755,47; C − D 2.222.390,47; os 6 totais.
- **Oráculo:** os arquivos originais do SIGA rodam num `vm` do Node em teste isolado.
  - O roteiro de carga já foi provado nesta análise. Os scripts vão para `tests/oraculo/` na E0, com as cópias dos arquivos de cálculo do SIGA sem seeds, sem dados pessoais e com os nomes trocados por códigos (DA-36).
  - Para cada rateio: SIGA (float) × sistema novo (centavos) por cliente, com diferença ≤ R$ 0,01. Mais: Σ linhas = total do cliente e Σ clientes = total geral, sempre exatos.
- **Casos de borda** extraídos da análise:
  - resíduo de 1 centavo do G1+G2 set e do lixo ago;
  - Swift abaixo do contrato;
  - virada de dia e queda ≥ 24 h no gerador;
  - ABL com todos em exceção (recusa);
  - leitor pt-BR com `1.234` e `1,234` (recusa).

## 6. Entregas
Cada entrega segue o fluxo do PeopleFlow:
- branch `feature/eN-…`;
- plano da entrega no 1º commit;
- `npm run ci` verde;
- revisão independente (outro agente);
- Trilha A–K com resultado em `docs/auditoria/eN.md`;
- **aprovação explícita do Bruno**, merge e tag `checkpoint/eN-approved`.

Commits com o autor `tilicencas.serbom@gmail.com`.

| Entrega | Conteúdo | Pronto quando |
|---|---|---|
| **E0** Base técnica | Oráculo do SIGA em `tests/oraculo/` (fixtures com códigos, CT06/CT07 reproduzidos pelo próprio SIGA). Cópia adaptada do PeopleFlow: Express 5, Prisma 6, MySQL 8.4 em Docker (portas próprias), login, acesso, trilha, aprovações, logger, db-guard, headers, CSP, Origin, secret-scan, eslint, prettier, testes, Docker por digest sem root, backup cifrado com teste de restauração, pacote de homologação. Tela vazia com tema. Teste de arquitetura do core. CLAUDE.md, ADRs, decisões | CI verde; login, perfis e trilha funcionando; restauração de backup testada |
| **E1** Cadastros e mês | Clientes, aliases, grupos, fiscal, códigos, contatos; catálogo de parâmetros e distribuições com vigência; competências e estados por rateio; ajustes; leitor pt-BR; motor de dinheiro (racional, arredondamento, maior resto) | CRUD com aprovação e trilha; parâmetros sem sobreposição; testes do leitor e do maior resto |
| **E2** Energia G3 + aceite | Entradas G3, cálculo, CM % (3 modos e normalizado), ajustes, resultado em tela, oráculo SIGA, fixtures ago/set. Importação só se as planilhas chegarem (DA-28) | CT06/CT07 dentro de R$ 0,01; ago/2026 também; diferença com o oráculo ≤ R$ 0,01 por cliente |
| **E3** Energia G1+G2 | Entradas, cálculo, ajustes kWh de exibição, oráculo | Fixtures jul/set batem; resíduo tratado |
| **E4** ABL | Áreas e fixos com vigência, lançamentos, gross-up, exceção, comunicado | OPS-3641 bate com o oráculo; casos de recusa |
| **E5** Gerador e Lixo | `docs/regras/lixo.md` primeiro; depois cálculo e telas | Sementes batem com o oráculo; bordas cobertas |
| **E6** Saídas e conferência | Painel com bloqueio; dupla aprovação para fechar e emitir; PDF G3 de 1 página A4; PDFs G1+G2, gerador, lixo, orçamento ABL; letras sorteadas a cada emissão; Excel interno com fórmulas e conferência; versões e numeração | CT08–CT10, CT12 equivalentes; PDF sem nome de outro cliente (teste automático de texto do PDF) |
| **E7** Homologação TI | Pacote de instalação, roteiro de subida, roteiro de teste com dados reais (só em homologação), Trilha A–K completa, guia do operador | Pacote sobe numa máquina limpa e os roteiros passam |

## 7. Pendências de fora
- As planilhas de ago e set/2026 do Pedro (para os layouts de importação e o aceite contra a planilha, não só contra o SIGA).
- As perguntas de negócio ainda abertas em `decisoes-em-aberto.md`.
