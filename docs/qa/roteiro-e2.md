# Roteiro de QA — E2 (Energia G3)

Ambiente: desenvolvimento local, http://127.0.0.1:5190. Antes de começar: `npm run db:preparar:dev` (migrations + semente:
matriz completa de permissões e os 6 usuários fictícios). A senha é a de `RA_DEV_USERS_PASSWORD` no `.env` — **não escreva
a senha neste arquivo nem em documento compartilhado**.

| Usuário | Perfil | Usar para |
|---|---|---|
| `operador.ficticio` | OPERADOR | lançar, cadastrar e pedir aprovação |
| `aprovador.ficticio` | APROVADOR | aprovar ou reprovar pedidos |
| `financeiro.ficticio` | FINANCEIRO | só consulta |
| `diretoria.ficticio` | DIRETORIA | só consulta e trilha |
| `admin.ficticio` / `admin2.ficticio` | ADMIN | perfis e usuários |

Use **duas janelas** (uma normal com o operador, outra anônima com o aprovador): quem pede não aprova.

**Preparação:** grupo "G3" e clientes CLI-01 a CLI-06 no grupo, cadastrados pelo operador e aprovados. Abra as competências
em ordem (Competências → mês). Nos passos abaixo, **M** é o primeiro mês aberto do G3 (ex.: 10/2026) e **M+1** o seguinte.

## 1. Cadastros do G3 com vigência (DA-49)
1. Operador → **Cadastros do G3** → nova linha do espelho: "Consumo ponta TUSD", kWh, papel "kWh ponta", vale a partir de
   **M**, com justificativa. **Esperado:** abre o pedido; a linha ainda não aparece.
2. Aprovar como operador → **recusado** (quem pede não aprova). Aprovar como aprovador → a linha aparece, "Vigência: desde M".
3. Segunda linha com o papel "kWh ponta" → erro "só um item ativo pode tê-lo em cada mês".
4. Linha "kWh fora ponta" com unidade kW → erro de unidade.
5. Categoria "Mercado Livre", papel Mercado Livre, sem "Entra em A" → erro pedindo para marcar; marcar → passa.
6. Categoria "Tomada Carro Elétrico (VUC)", papel VUC, com "Entra em A" → erro pedindo para desmarcar.
7. Categoria "ENEL (Conta Eletropaulo)", papel "Conta ENEL", entra em A → passa (usada no aviso da DA-04).
8. Relógios: "Relógio 3" (kWh direto, um cliente: CLI-04) e "Relógio 6" (leitura × fator, tabela de divisão: vestiário).
9. Editar a linha do passo 1: ordem 1, vale a partir de **M+1**. Aprovar. **Esperado:** "Vigências (2)"; a anterior termina
   no mês de antes; a nova mostra "Mudou: ordem" e a anterior "Primeira vigência"; cada vigência mostra nome, ordem,
   situação, unidade e papel.
10. **Cancelar vigência** na de M+1, com justificativa; aprovar. **Esperado:** "Cancelada" com o motivo; a anterior volta a
    "desde M".
11. Financeiro abre a tela → só consulta, sem botões.

## 2. Entradas do mês do G3
1. Competências → mês **M** → **Abrir Energia G3 do mês**.
2. **Campos do mês:** fonte "Planilha", manutenção designada `5.544,33` → gravar. **Esperado:** "Seção gravada"; o valor
   continua depois de recarregar.
3. **Espelho:** quantidade `1.234` → gravar. **Esperado:** a seção continua aberta, o campo fica marcado com a mensagem
   **"Valor ambíguo. Digite 1234 ou 1.234,00."** embaixo e recebe o foco. Corrigir para `1.234,00` → passa.
4. **Ida e volta:** com valores acima de mil no espelho, nos custos e nas leituras (ex.: `48.000,00`, `12.345,00`, `1500`),
   gravar, **recarregar** e gravar de novo **sem mexer**. **Esperado:** "Nenhuma alteração para gravar." (R$ sempre com 2
   casas; inteiro sem ponto de milhar, ex.: `6200`).
5. **Consumos:** cliente com apoio, CM, CM % (`16,171569309944184`) e SEM 1 a 5 → gravar → recarregar: tudo igual, inclusive
   as 15 casas.
6. **Câmaras:** o mesmo código duas vezes para o mesmo cliente → erro na linha repetida; gravar com SEM 1 a 5.
7. Duas abas no mesmo mês: gravar numa e depois na outra sem recarregar → erro de alteração por outra pessoa com
   "Recarregar os dados".
8. Diretoria → campos bloqueados e "Só consulta".

## 3. Cálculo e mês fechado
1. Mês sem kWh ponta/fora ponta ou sem os parâmetros do G3 → **Calcular** → "O cálculo não fecha: …" listando o que falta;
   nada é gravado.
2. Com cadastro, parâmetros (ML fixo e fonte, fator dos relógios, clientes dos dois "D", divisões do vestiário e do VUC) e
   entradas completos → **Calcular**. **Esperado:** versão 1 com tarifa, A, B, C, os dois "D", custo, cobrado e diferença;
   avisos INFO (soma do CM % acima de 100% não normaliza, DA-01; ML fixo × do mês, DA-05; conta ENEL × espelho, DA-04);
   total por cliente com a composição.
3. Mudar uma entrada do mês → o bloco avisa "mudaram depois deste cálculo"; **Calcular de novo** → versão 2.
4. Mandar o G3 de **M** para conferência e pedir o fechamento sem aprovar → entradas bloqueadas (fechamento pendente).
   Aprovar → tela só consulta; o bloco mostra a **foto do fechamento** ("confere com as entradas fotografadas").
5. **409 em mês fechado (DA-49):** com os itens do cadastro **começando em M** e o G3 de **M+1** fechado (abrir M+1,
   conferência, fechamento aprovado), editar um item com **início em M+1**. **Esperado:** erro 409 "A competência M+1 do
   G3 já está fechada…". Com **início em M+2** → passa.
6. Numa vigência que cobre o mês fechado, o "Cancelar vigência" não aparece.

## Fora deste QA
PDF, Excel e painel de conferência com bloqueio (E6). O teste de celular é feito à mão pelo Bruno.

**Registro:** para cada passo que falhar, anote o número do passo, o usuário, o que aconteceu e um print.
