# E5 — Gerador G3 e Lixo orgânico

Base: `main` em `e178741` (E4 aprovada, tag `checkpoint/e4-approved`). Branch `feature/e5-gerador-lixo`.
Plano geral: `docs/plano.md`, seções 2, 3.4, 3.5, 5 e 6. Regra do Bruno: nas divergências prompt × SIGA, vale o SIGA.
**Regras do lixo:** `docs/regras/lixo.md`, escrito antes do código (pedido do Bruno na aprovação da E4).

## O que o SIGA faz
- **Gerador** (06-rateios-gerador.js:50-61): R$/kW = L/h ÷ kW/h × preço do diesel + manutenção/kW + depreciação/kW. Cada
  ocorrência: horas = retorno − queda **só pela hora** (passa da meia-noite somando 24 h; queda = retorno dá 0 h); valor =
  horas × kW/h × R$/kW. Soma **todas** as ocorrências da lista (DA-17). Cada cliente paga o seu % do total (06:165).
- **Lixo** (07-rateios-lixo.js:51-87): `docs/regras/lixo.md`.

## Ordem
1. `docs/regras/lixo.md` e este plano (1º commit).
2. Entradas do mês: ocorrências do gerador; lixo G1/G2, lixo G3 e CADRI; observação do mês.
3. Cálculos puros no núcleo (`core/gerador`, `core/lixo`) com o aceite contra o oráculo.
4. Serviços de cálculo (versão, hash, foto no fechamento, trava da DA-54), rotas, telas e permissões.

## 1. Gerador (plano 3.4; DA-17)
- **Parâmetros** (catálogo da E1, com vigência): `gerador.litros_hora`, `kw_hora`, `preco_diesel`, `manutencao_kw`,
  `depreciacao_kw` e a distribuição `gerador.clientes` (soma 100%, recusada ao gravar).
- **Ocorrências** (tabela `gerador_ocorrencias`): queda e retorno com **data e hora** (AAAA-MM-DDTHH:MM, horário local),
  observação. Entra na competência **pela data da queda** (fora do mês → recusa ao gravar). Retorno antes da queda →
  recusa. Queda = retorno → 0 h, como no SIGA. Duração ≥ 24 h é aceita, com AVISO no cálculo.
- **Cálculo** exato: R$/kW; por ocorrência horas (minutos ÷ 60), litros, kW e valor; total. Cada cliente = total × %;
  **pool único** pelo maior resto, desempate pelo código do cliente (DA-52, DA-53). Litros e kW por cliente são só
  informativos.
- **Recusa:** distribuição que não soma 100% no mês, parâmetro faltando, kW/h zero.
- Mês sem ocorrência: total zero (calcula e fecha; nada a cobrar).

## 2. Lixo (plano 3.5; DA-14, DA-15, DA-16, DA-18)
Tudo em `docs/regras/lixo.md`. Resumo do que o código faz:
- **Entradas do mês** (tabela `lixo_meses`): lixo G1/G2, lixo G3 e CADRI em R$ (vazios = zero).
- **Parâmetros** (catálogo da E1): caminhão, pragas, taxa adm., pesos e ajustes, cliente dividido G2/G3 e a parte dele no
  bloco G1/G2, cliente do contrato, valor e parte do excedente, divisão G2/G3 (informativa) e a distribuição
  `lixo.clientes` (% e ajuste de ADM).
- **Centavos:** um pool com o total de cada pagador; o cliente do contrato paga o valor exato; as colunas (A), (B), (C) e o
  ajuste de cada cliente fecham no total dele (regras, seção 5).
- **Controles que recusam o cálculo:** Σ % + parte do cliente dividido = 100; Σ ajustes de ADM = 0; pesos = 100%; cobrado =
  total. **AVISO:** contrato acima do calculado (DA-15).

## 3. Comum aos dois
- **Observação do mês** (texto livre), como no SIGA (`observacao` do gerador, `premissas` do lixo); não entra no cálculo.
- **Entradas** sem fila (a revisão é o fechamento, aprovado), só com o rateio do mês ABERTO ou EM CONFERÊNCIA, com a
  versão do mês, leitor pt-BR único e trilha na mesma transação (igual ao G1+G2).
- **Ajustes manuais** da competência (E1, tipo valor) entram fora do pool, como no G1+G2.
- **Cálculo gravado** na tabela `calculos` (versão, hash das entradas, resultado exato e em centavos), com a **trava do
  fechamento** (DA-54: sem cálculo ou com entradas mudadas → 409; o pedido mostra versão, total e se confere) e a **foto**
  no fechamento aprovado (entradas, parâmetros vigentes, cadastro do cliente com o código).
- Um **serviço de cálculo do mês comum** (`core/shared/month-calc-service.js`) para os dois rateios: juntar entradas,
  calcular, gravar, trava e foto. G3 e G1+G2 continuam com os serviços deles (sem regressão nesta entrega).
- **Permissões novas:** `gerador` e `lixo` (ver/editar), como os outros rateios (DA-45).
- **Telas:** "Gerador do mês" e "Lixo do mês", abertas pelo detalhe da competência; parâmetros continuam na tela de
  parâmetros. Prints em 390×844 em `docs/qa/e5-celular/`; teste de celular à mão pelo Bruno.

## 4. Testes de aceite (plano 5)
- **Fixtures** `tests/aceite/fixtures/gerador-2026-08.json` e `lixo-2026-08.json`, geradas das fixtures do oráculo,
  clientes como códigos (DA-35).
- **Oráculo:** cada cliente do sistema novo × SIGA, ± R$ 0,01; Σ clientes = total arredondado, exato.
  - Gerador ago/2026: R$/kW 2,3424674939; total R$ 1.561,64; CLI-26 (13%) R$ 203,01.
  - Lixo ago/2026: total R$ 25.046,60 (o SIGA soma 25.046,61 arredondando cada linha); contrato R$ 3.500,00; excedente
    52,5% / 47,5%.
- **Bordas:** contrato abaixo do calculado (desconto dos demais); virada de dia e queda ≥ 24 h; ocorrência de outro mês
  recusada; controles do lixo recusando; reordenar a entrada não muda centavo (DA-52).
- **Ponta a ponta:** parâmetros, entradas e cálculo pela API num banco de teste, comparando com o oráculo; fechamento com a
  foto e a trava.

## Fora da E5
- Extratos em PDF e Excel do gerador e do lixo (E6), inclusive a "visão do cliente" do lixo (regras, seção 7).
- Importação de planilhas (DA-28).

## Decisões que tocam a E5
| ID | Situação | Efeito |
|---|---|---|
| DA-14, DA-15 | decididas | excedente 52,5/47,5; desconto abaixo do contrato |
| DA-16 | aberta (proposta) | divisão G2/G3 do cliente dividido, só informativa |
| DA-17 | proposta adotada; complemento decidido (02/11) | ocorrências com data e hora; competência pela data da queda; ≥ 24 h com AVISO; acima de 72 h, confirmação explícita no lançamento |
| DA-18 | aberta (propostas) | CADRI fora da taxa adm. e ajuste sobre o AB14 (reproduzir); rótulos e cliente com 0% na E6 |
| DA-25, DA-52, DA-53 | decididas | maior resto, desempate pelo código do cliente |
| DA-55 | decidida (02/11) | pesagem do lixo em kg; pesos como fração exata kg ÷ total |
| DA-56 | decidida (02/11) | total negativo de cliente no lixo recusa o cálculo, com o cliente e o ajuste |
| DA-50, DA-54 | decididas | migrations preservam dados; trava do fechamento |

## Pronto quando
- Gerador e lixo de ago/2026 batem com o oráculo (± R$ 0,01), com as bordas cobertas.
- `npm run ci` verde.
- Revisão independente feita e Trilha A–K em `docs/auditoria/e5.md`.
- **Parada para aprovação do Bruno.**
