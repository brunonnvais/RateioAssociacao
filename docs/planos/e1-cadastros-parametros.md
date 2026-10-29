# E1 — Cadastros, parâmetros com vigência e mês de competência

Base: `main` em `4434284` (E0 aprovada, tag `checkpoint/e0-approved`). Branch `feature/e1-cadastros-parametros`.
Plano geral: `docs/plano.md` (seções 2.2 a 2.4, 3.6 e 6).

## O que entra

### 1. Motor de dinheiro e leitor de números (sem banco; base de todos os cálculos)
- **`src/server/core/money/`**
  - Racional exato em BigInt (numerador/denominador): soma, subtração, multiplicação e divisão sem perda.
  - Leitura de decimal em texto (o que vem do banco, `DECIMAL`) e conversão para centavos (BigInt).
  - **Arredondamento meio para cima** (afastando do zero), igual ao ARRED do Excel (DA-25).
  - **Maior resto:** recebe as parcelas exatas de um pool e devolve centavos que somam exatamente o total arredondado. Empate pela ordem dada (a do cadastro).
- **`src/shared/numero-ptbr.js`** — o ÚNICO leitor de números pt-BR (plano 3.6). Usado pelo servidor e pelo front (servido em `/js/compartilhado/numero-ptbr.js`).
  - Por tipo de campo: `reais` (até 2 casas), `kwh` (até 6), `percentual` (até 15), `decimal` (casas da definição), `inteiro`.
  - Aceita `1.234,56`, `1234,56`, `1234`, `R$ 1.234,56`, `-1.234,56`, `(1.234,56)`.
  - **Recusa com mensagem:**
    - `1.234` (milhar ou decimal?);
    - `1234.56` e `1.23` (ponto como decimal);
    - casas a mais para o tipo;
    - texto e mistura.
  - Devolve o decimal canônico em texto (`"1234.56"`), nunca `Number`.

### 2. Cadastros (clientes por ID — plano 2.2; DA-30)
| Cadastro | Campos e regras |
|---|---|
| **Grupos** | código e nome (G1, G2…), ativo. Dado, não enum |
| **Clientes** | nome curto (único, sem diferenciar maiúsculas), razão social, CNPJ (dígitos verificadores; aceita o alfanumérico de 2026, como no PeopleFlow A15; único), ativo |
| **Grupos do cliente** | cliente × grupo com vigência (um cliente pode estar em vários grupos) |
| **Fiscal do cliente** | emite NF? e % de imposto, com vigência (substitui a regex do SIGA, 18:161) |
| **Códigos do cliente** | por rateio: CV ou UC, com vigência (substitui a UC por posição, 16:258) |
| **Aliases** | origem (planilha G3, G1+G2, ABL, gerador, lixo) + texto exatamente como vem na planilha; único por origem; para a importação (E2+) |
| **Contatos** | nome e e-mail — **dado pessoal**: permissão própria ("Contatos de clientes"), e-mail mascarado no log |

- Toda gravação passa pela fila (K06), e quem pede não aprova.
- Vigência em competências (AAAA-MM, início incluso, fim opcional), **sem sobreposição** para a mesma chave (validado no núcleo e no teste de integração).

### 3. Parâmetros com vigência (zero constante de negócio no código — plano 2.3)
- **Catálogo de definições em código** (`core/parameters/definitions.js`): só metadados, nunca valores.
  - Chave, rateio, rótulo, tipo (`percentual`, `reais`, `decimal`, `inteiro`, `texto`, `opcao`, `cliente`), unidade, escopo (`global` ou `por-cliente`), faixa válida, origem no SIGA.
  - As chaves vêm da seção 2.3 do plano (G3, ABL, gerador, lixo, conferência).
- **Valores** (`parametro_valores`): definição + cliente (se por cliente) + valor decimal canônico + vigência + justificativa.
  - Nova vigência fecha a anterior no mês anterior (sem buraco nem sobreposição).
  - Valor de competência já FECHADA não muda: a vigência nova só pode começar em competência aberta ou futura.
- **Distribuições** (tabelas de divisão; ex.: vestiário, VUC, clientes do gerador e do lixo).
  - Versionadas como conjunto: a vigência é da tabela inteira.
  - Itens: cliente + fração + campos extras da definição (ex.: ajuste de ADM do lixo).
  - Regra de soma da definição (`soma-100` ou `livre`, validada no rateio). Soma ≠ 100% numa tabela `soma-100` é recusada ao gravar.
- **Consulta para os cálculos:** `vigenteEm(chave, competência[, cliente])` — o que E2–E5 usam.
- **Aprovação:** toda nova vigência vai para a fila (DA-31), aprovada por quem tem "Aprovações de parâmetros".
- **Valores iniciais:** nenhum no código. Desenvolvimento e testes usam valores fictícios ou os das fixtures do oráculo (com códigos). Os valores reais entram em homologação pela tela, com aprovação (DA-43).

### 4. Mês de competência (plano 2.4; DA-32: estado por rateio)
- **Abrir o mês:** cria a competência (AAAA-MM) e os 5 rateios (G3, G1+G2, ABL, GERADOR, LIXO) em **ABERTO**. Um mês só abre se o anterior já existir ou se for o primeiro.
- **Estados de cada rateio:**

| Transição | Como | Quem |
|---|---|---|
| ABERTO → EM CONFERÊNCIA | direta, com trilha | OPERADOR |
| EM CONFERÊNCIA → ABERTO | "voltar para lançamento", com motivo e trilha | OPERADOR |
| EM CONFERÊNCIA → FECHADO | **pedido na fila**; recusado se a conferência tiver ERRO | APROVADOR aprova |
| FECHADO → ABERTO (reabertura) | pedido com **justificativa obrigatória** | APROVADOR aprova |

- Na E1, a conferência entra como **porta injetada**, ainda sem sinais (os sinais entram na E6). A porta existe para o fechamento já respeitar "erro bloqueia" quando eles chegarem.
- **Mês fechado não muda:** toda gravação de lançamento ou ajuste confere o estado no servidor (409 com mensagem).

### 5. Ajustes e exceções manuais (prompt, item 5)
- **Escopo:** por rateio da competência e por cliente.
- **Tipo:** `VALOR` (R$, positivo ou negativo) ou `KWH_EXIBICAO` (só exibição, DA-22).
- **Campos:** **justificativa obrigatória** (até 500 caracteres) e "mostrar no demonstrativo" (sim/não).
- **Regras:**
  - Só com o rateio ABERTO ou EM CONFERÊNCIA.
  - Excluir um ajuste = registro de exclusão com motivo; nada se apaga da trilha.
- **[PROPOSTA DA-42]** Ajuste não passa pela fila um a um. A revisão é o fechamento do mês, que é aprovado e lista todos os ajustes com autor e justificativa.

### 6. Permissões (seed; DA-33 continua aberta para os nomes reais)
| Módulo | OPERADOR | APROVADOR | FINANCEIRO | DIRETORIA | ADMIN |
|---|---|---|---|---|---|
| Clientes e grupos | ver, criar, editar | ver | ver | ver | ver |
| Contatos de clientes | ver, editar | — | ver | — | — |
| Parâmetros | ver, editar (pedir) | ver | ver | ver | ver |
| Competências | ver, editar (abrir, conferência, pedir fechamento/reabertura) | ver | ver | ver | ver |
| Ajustes | ver, criar | ver | ver | ver | — |
| Aprovações de cadastro, parâmetros e competência | — | aprovar | — | — | — |

- **[PROPOSTA DA-41]** O APROVADOR (gestor) decide cadastro, parâmetros e fechamento/reabertura. O ADMIN decide só acesso (usuários e perfis).
- Os tipos de etapa da fila ganham `cadastro`, `parametros` e `competencia` (ADR 0003).

### 7. Telas
1. **Clientes:** lista (grid, com filtro por grupo), novo, detalhe (dados, grupos, fiscal, códigos, aliases, contatos, histórico), editar.
2. **Grupos:** lista e cadastro.
3. **Parâmetros:** lista por rateio, com o valor vigente na competência escolhida; detalhe da chave com todas as vigências e "Nova vigência"; distribuições com os itens e a soma.
4. **Competências:** lista dos meses; "Abrir mês"; detalhe do mês com o estado de cada rateio, as ações e os ajustes de cada rateio (lançar e excluir com motivo).

Todas em 390×844 sem rolagem horizontal (E2E, como na E0).

### 8. Banco
Uma migration nova com:
- `grupos`, `clientes`, `cliente_grupos`, `cliente_fiscal`, `cliente_codigos`, `cliente_aliases`, `cliente_contatos`;
- `parametro_valores`, `distribuicoes`, `distribuicao_itens`;
- `competencias`, `competencia_rateios`, `ajustes`.

Valores numéricos em `DECIMAL` (frações `DECIMAL(24,18)`; reais em centavos `BIGINT`). Comparação exata de texto, como na E0.

## Fora da E1
- Relógios, categorias de custo e linhas do espelho ENEL: são do G3 e entram na E2 com ele.
- Importação de planilhas (E2+, DA-28).
- Cálculos (E2–E5) e sinais da conferência, PDF e Excel (E6).

## Decisões novas (propostas, em `decisoes-em-aberto.md`)
| ID | Proposta |
|---|---|
| DA-41 | APROVADOR decide cadastro, parâmetros e competência; ADMIN só acesso |
| DA-42 | Ajuste com justificativa e trilha, sem fila individual; revisado no fechamento aprovado |
| DA-43 | Nenhum valor de parâmetro no código; valores reais entram em homologação pela tela, com aprovação |
| DA-44 | Vigência por competência (mês), não por data |

## Testes
- **Unitário:**
  - motor de dinheiro (racional, arredondamento, maior resto com os resíduos reais do SIGA: G1+G2 set/2026 e lixo ago/2026, que agora fecham);
  - leitor pt-BR (aceitos e recusados);
  - vigência sem sobreposição;
  - distribuição soma-100;
  - máquina de estados da competência (inclusive mês fechado recusando ajuste);
  - permissões e fila (quem pede não aprova).
- **Integração (MySQL real):** cadastros com aliases únicos e CNPJ único, vigências, fechamento e reabertura pela fila, trilha.
- **E2E:** cadastro de cliente → aprovação; nova vigência de parâmetro → aprovação; abrir mês → conferência → fechamento aprovado → ajuste recusado → reabertura com justificativa. Celular 390×844 nas telas novas.

## Pronto quando
- `npm run ci` verde.
- Revisão independente feita e Trilha A–K em `docs/auditoria/e1.md`.
- **Parada para aprovação do Bruno.**
