# Roteiro de QA — E4 (Rateio por área ABL)

Ambiente: desenvolvimento local, http://127.0.0.1:5190. Antes de começar: `npm run db:preparar:dev` (migrations + semente
com as permissões novas do ABL). A senha é a de `RA_DEV_USERS_PASSWORD` no `.env` — **não escreva a senha aqui**.

Usuários: `operador.ficticio` (lança e cadastra), `aprovador.ficticio` (aprova), `financeiro.ficticio` e
`diretoria.ficticio` (só consultam). Duas janelas: quem pede não aprova.

**Preparação:** grupos (ex.: G3, Diversos, G3 Fria) e clientes cadastrados; dois clientes com NF e 14,25% de imposto no
cadastro fiscal. Um cliente "Vacância Mezanino (G3)" (sem NF). Parâmetro **Taxa de administração padrão** = 15% vigente no
mês. **M** é o primeiro mês aberto do ABL.

## 1. Cadastros do ABL (áreas, % fixo, comunicado)
1. **Cadastros do ABL** → nova área: cliente, grupo G3, área `27.758,38`, vale a partir de **M** → aprovar → aparece
   "1. CLI-xx · G3" com "Área: 27.758,38 m²". Área inteira (ex.: `15000`) aparece "15.000 m²" na lista e
   continua `15000` no campo de edição.
2. A **vacância** com "Entra marcado no lançamento" **desmarcado** → aparece "Não entra marcado".
3. Mesmo cliente no mesmo grupo de novo → erro "Este cliente já tem área neste grupo no período".
4. Área **e** % fixo juntos → erro "um dos dois"; % fixo `100` → erro de faixa.
5. Um cliente com % fixo (ex.: 10%) num grupo → aparece "% fixo: 10%".
6. **Modelo do comunicado** com os campos `{{cliente}}`, `{{area}}`, `{{participacao}}`, `{{valor}}`, `{{numOps}}`,
   `{{data}}`, `{{descricao}}` → aprovar.
7. Editar uma área a partir de **M+1** → "Vigências (2)" com "Mudou: área"; cancelar → a anterior volta.

## 2. Lançamento
1. Competências → mês **M** → **Abrir ABL do mês** → **Novo lançamento**: descrição, data, valor total `19.470,00`; a tx
   adm. vem **15** (do parâmetro).
2. Marcar **G3** e **Diversos** → os participantes aparecem; a **vacância** e "Outros" vêm **desmarcados** (DA-21).
3. Marcar também **G3 Fria**: um cliente que está nos dois mostra "Grupo de origem"; escolher G3 Fria muda a área usada.
4. **Lançar** → "Lançamento OPS-AAAA-0001 gravado". Conferir em cada participante: % de participação (no total), base,
   valor final com tx adm. e, para quem tem NF, o imposto (gross-up em cascata).
5. **Comunicados** → o texto de cada cliente, com os campos trocados, pronto para copiar.
6. **Exceção de pagamento:** novo lançamento com valor negociado para um cliente **sem** justificativa → erro; com
   justificativa → o cliente paga o negociado e a diferença vai aos demais pelo valor após gross-up.
7. NF diferente do cadastro sem justificativa → erro.
8. Recusas: valor negociado que deixaria alguém negativo; todos com exceção; tx adm. `100`.
9. **Excluir lançamento** com motivo → fica "Excluído" com o motivo; o próximo lançamento recebe o número seguinte (o
   número não volta).

## 3. Mês fechado
1. Conferência e fechamento aprovado do ABL do mês → a tela fica só consulta; lançar → recusado.
2. Com o ABL de **M+1** fechado, uma área com início em **M+1** → 409 "…do ABL já está fechada…".

## 4. Código do cliente (DA-53)
1. **Clientes** → a lista tem a coluna **Código** (`CLI-0001`…). Os clientes que já existiam receberam o código pela ordem
   do nome curto; um cliente novo, depois de aprovado, recebe o próximo número.
2. Abrir um cliente → o detalhe mostra o **Código**; em **Editar**, o código aparece só para leitura ("não muda").
3. **Renomear** um cliente que participa de um cálculo já gravado (pela fila) → o código continua o mesmo; o cálculo do mês
   não fica "desatualizado" e, se recalculado, dá os mesmos centavos.

## Fora deste QA
PDF de orçamento e Excel do ABL (E6); envio do comunicado por e-mail. O teste de celular é feito à mão pelo Bruno.

**Registro:** para cada passo que falhar, anote o número do passo, o usuário, o que aconteceu e um print.
