# Roteiro de QA — E3 (Energia G1+G2)

Ambiente: desenvolvimento local, http://127.0.0.1:5190. Antes de começar: `npm run db:preparar:dev` (migrations + semente:
matriz completa com as permissões novas do G1+G2 e os 6 usuários fictícios). A senha é a de `RA_DEV_USERS_PASSWORD` no
`.env` — **não escreva a senha neste arquivo nem em documento compartilhado**.

Usuários: `operador.ficticio` (lança e cadastra), `aprovador.ficticio` (aprova), `financeiro.ficticio` e
`diretoria.ficticio` (só consultam). Use duas janelas: quem pede não aprova.

**Preparação:** clientes do G1+G2 cadastrados (ex.: CLI-07 a CLI-21) e aprovados. **M** é o primeiro mês aberto do G1+G2;
**M+1** o seguinte.

## 1. Cadastros do G1+G2 (categorias com vigência)
1. Operador → **Cadastros do G1+G2** → nova categoria "ENEL", descrição para o cliente "ENEL TUSD", vale a partir de **M**,
   com justificativa → abre o pedido; aprovar como aprovador → a categoria aparece com "Descrição para o cliente: ENEL TUSD".
2. Cadastre também Mercado Livre, SPOT, GESTAL, AMBAR, EER e "Manutenção Preventiva Subestação (15% G1/G2)" (DA-23: digitada).
3. Uma categoria "ENEL" também no **G3** → aceita (os cadastros são separados por rateio).
4. Outra "ENEL" no G1+G2 → erro de nome repetido.
5. Editar a ordem de uma categoria a partir de **M+1** → "Vigências (2)" com "Mudou: ordem"; cancelar a de M+1 → a anterior
   volta a valer.
6. Financeiro → só consulta.

## 2. Entradas do mês
1. Competências → mês **M** → **Abrir Energia G1+G2 do mês**.
2. **Custos:** um valor `1.234` → a seção continua aberta, o campo fica marcado com "Valor ambíguo. Digite 1234 ou
   1.234,00." e recebe o foco. Corrigir e gravar.
3. **Consumos:** clientes com o kWh do mês (ex.: `263.831,03`). O mesmo cliente duas vezes → erro na linha repetida.
4. Recarregar e gravar de novo **sem mexer** → "Nenhuma alteração para gravar."
5. **kWh de exibição:** no detalhe da competência, lance um ajuste "kWh de exibição" para um cliente (com justificativa).
   **Esperado:** depois de calcular, o cliente mostra "mostrado ao cliente: … kWh", e o R$ e o % continuam pelo kWh real
   (DA-22).

## 3. Cálculo e mês fechado
1. Sem kWh → **Calcular** → "O cálculo não fecha: lance o kWh dos clientes do mês".
2. Com custos e consumos → **Calcular**. **Esperado:** tarifa = total de custos ÷ kWh total; cada cliente = kWh × tarifa; a
   soma dos clientes = o total de custos, **exata** (o SIGA passava 1 centavo em set/2026). Categoria sem valor aparece
   como INFO.
3. Ajuste em R$ (DA-42) no G1+G2 → soma ao cliente, fora do total de custos; "Cobrado − custos" mostra a diferença.
4. Mudar um custo → o bloco avisa que o cálculo ficou desatualizado; "Calcular de novo" → versão 2.
5. Conferência e fechamento aprovado → tela só consulta; a **foto do fechamento** confere com o cálculo.
6. Com o G1+G2 de **M+1** fechado, editar uma categoria com início em **M+1** → 409 "…do G1+G2 já está fechada…". O
   fechamento do **G3** não trava o G1+G2.

## Fora deste QA
PDF e Excel do G1+G2 (E6). O teste de celular é feito à mão pelo Bruno.

**Registro:** para cada passo que falhar, anote o número do passo, o usuário, o que aconteceu e um print.
