# E3 — Energia G1+G2

Base: `main` em `0029fcb` (E2 aprovada, tag `checkpoint/e2-approved`). Branch `feature/e3-energia-g1g2`.
Plano geral: `docs/plano.md`, seções 3.2, 5 e 6. Regra do Bruno: nas divergências prompt × SIGA, vale o SIGA.

## O que o SIGA faz (13-energia-g1g2.js, 16-energia-g1g2-demonstrativos.js)
- **Tarifa** = Σ custos do mês ÷ Σ kWh dos clientes (16:13-23).
- **Cliente** = kWh × tarifa. **%** = kWh ÷ total (16:248).
- **7 categorias**, digitadas no mês (13:6-10): ENEL, Mercado Livre, SPOT, GESTAL, AMBAR, EER, Manutenção 15% G1/G2.
  Quatro têm uma descrição própria para o cliente no demonstrativo (13:12-18).
- **kWh de exibição** por cliente (16:49-73): muda só o kWh mostrado; o R$ e o % seguem o kWh real (16:248-249).
- **Sem ajuste em R$** no G1+G2.
- **Resíduo:** em set/2026 a soma das linhas arredondadas passa 1 centavo do total de custos (338.322,24 × 338.322,23).
  O SIGA não trata.

## Ordem
1. Cadastro das categorias do G1+G2, com vigência e pela fila.
2. Entradas do mês: custos e consumos.
3. Cálculo no núcleo, resultado gravado com versão e hash, foto no fechamento.
4. Telas.
5. Aceite contra o oráculo (jul e set/2026).

## 1. Categorias do G1+G2 (plano 2.4)
- **Mesmo cadastro das categorias do G3:** tabela `categorias_custo`, com `rateio = G1G2`, uma linha por vigência. O serviço
  de cadastro da E2 passa a ser parametrizado por rateio: o G3 continua com linhas, categorias e relógios; o G1+G2 só tem
  categorias.
- **Vigência com a regra da DA-47/DA-49:** alteração vale a partir da próxima competência aberta do G1+G2; vigência que cubra
  mês FECHADO do G1+G2 → 409; cancelamento de vigência não usada em mês fechado.
- **Campo novo `descricao_cliente`** (opcional), o texto do demonstrativo (ex.: "CONSUMO MERCADO LIVRE"). É usado na E6;
  entra agora para o cadastro ficar completo. Migration com `ALTER TABLE … ADD COLUMN` (DA-50).
- **Sem papéis no G1+G2:** todas as categorias vigentes somam no total. "Entra em A" não se aplica.
- Pela fila (K06), aprovação de cadastro (DA-41).

## 2. Entradas do mês (plano 2.4)
- Tabelas: `custos_mes` (já existe, com `rateio = G1G2`), `g1g2_consumos` (cliente, kWh) e `g1g2_meses` (cabeçalho com a
  versão do mês).
- Mesmas regras das entradas do G3: seção inteira por vez, versão do mês, leitor pt-BR único (com a ida e volta garantida),
  só com o G1+G2 do mês ABERTO ou EM CONFERÊNCIA, trilha na mesma transação, campo exato do erro.
- **kWh de exibição:** é o ajuste `KWH_EXIBICAO` da competência (DA-22, já existe desde a E1), com justificativa. Não muda o R$.
- **Manutenção 15% G1/G2:** digitada como as outras categorias (DA-23, aberta).
- **Importação de planilhas:** fora (DA-28).

## 3. Cálculo no núcleo (`core/g1g2/`)
1. **Total de custos** = Σ das categorias **vigentes no mês** (o SIGA soma qualquer chave gravada, 16:14).
2. **kWh total** = Σ kWh dos consumos. Sem kWh → **erro** (o cálculo não fecha), como a falta de tarifa do G3 (DA-08).
3. **Tarifa** = total ÷ kWh, racional exato.
4. **Cliente** = kWh × tarifa. **Pool único** do maior resto sobre o total de custos: a soma dos clientes fecha **exata**
   com o total (trata o resíduo de 1 centavo de set/2026).
5. **Ajustes em R$** (DA-42) somam fora do pool, como no G3.
6. **%** mostrado = kWh real ÷ total (DA-22, como o SIGA). O kWh mostrado é o do ajuste `KWH_EXIBICAO`, quando houver.
7. **Resultado gravado** em `calculos` e `calculo_linhas` (da E2), com versão, hash das entradas e foto no fechamento aprovado
   (DA-49: entradas, vigências e cadastro do cliente).
- **Teste obrigatório (DA-49):** reabrir e recalcular um mês fechado sem mudar as entradas dá o mesmo resultado.

## 4. Telas
1. **Cadastros do G1+G2:** as categorias, com vigência, histórico e "Cancelar vigência" (mesma tela da E2, por rateio).
2. **Energia G1+G2 do mês** (a partir do detalhe da competência): custos, consumos, "Calcular" e o resultado (tarifa, total,
   cada cliente com kWh, % e R$).
- Permissões novas: `g1g2-setup` (ver/editar) e `g1g2` (ver/editar), como as do G3. OPERADOR edita; os demais consultam
  (DA-45).
- Prints em 390×844 em `docs/qa/e3-celular/`. O teste de celular à mão é do Bruno.

## 5. Testes de aceite (plano 5)
- **Fixtures** `tests/aceite/fixtures/g1g2-2026-07.json` e `g1g2-2026-09.json`, geradas das fixtures do oráculo, clientes
  como códigos (DA-35).
- **Oráculo, tolerância R$ 0,01 por cliente:**
  - jul/2026: tarifa 0,4314719398; CLI-07 R$ 94.763,98;
  - set/2026: custos R$ 338.322,23.
- **Resíduo:** em set/2026, Σ clientes = **338.322,23 exato** (o SIGA dá 338.322,24).
- Σ linhas = total do cliente e Σ clientes = total geral, exatos.
- **Ponta a ponta:** fixture carregada num banco de teste pela API, cálculo pela API.

## Fora da E3
- PDF e Excel do G1+G2 (E6); a descrição para o cliente entra no cadastro agora e é usada lá.
- Importação de planilhas (DA-28).
- ABL, gerador e lixo (E4–E5).

## Decisões que tocam a E3
| ID | Situação | Efeito |
|---|---|---|
| DA-22 | proposta adotada | kWh de exibição como ajuste com justificativa; % pelo kWh real (como o SIGA). A pergunta ao gestor ("qual % mostrar?") continua aberta |
| DA-23 | aberta | manutenção 15% digitada como categoria |
| DA-24 | aberta | totais do grupo no PDF: E6 |
| DA-28 | aberta | importação fora |
| DA-47, DA-49, DA-50 | decididas | vigência das categorias, foto no fechamento, migrations preservam dados |

## Pronto quando
- Oráculo jul/set dentro de R$ 0,01 por cliente; resíduo de set fechado exato.
- `npm run ci` verde.
- Revisão independente feita e Trilha A–K em `docs/auditoria/e3.md`.
- **Parada para aprovação do Bruno.**
