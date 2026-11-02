# Roteiro de QA — E5 (Gerador G3 e Lixo orgânico)

Ambiente: desenvolvimento local, http://127.0.0.1:5190. Antes de começar: `npm run db:preparar:dev` (migrations + semente
com as permissões novas do gerador e do lixo). A senha é a de `RA_DEV_USERS_PASSWORD` no `.env` — **não escreva a senha
aqui**.

Usuários: `operador.ficticio` (lança e calcula), `aprovador.ficticio` (aprova parâmetros e fechamento),
`financeiro.ficticio` e `diretoria.ficticio` (só consultam). Duas janelas: quem pede não aprova.

**M** é um mês aberto na competência. Regras do lixo: `docs/regras/lixo.md` (o exemplo da seção 4 é ago/2026).

## 1. Parâmetros (tela Parâmetros, pela fila, vigência a partir de M)
1. **Gerador:** consumo 93,2 L/h; geração 400 kW/h; diesel 6,9534; manutenção 0,5; depreciação 0,222325293922249; divisão
   entre os clientes (ex.: 13%, 58%, 9%, 20%). Divisão que não soma 100% → recusada ao gravar.
2. **Lixo:** taxa adm. 13,5%; caminhão 5.250,00; pragas 907,85; **pesagem em kg** (DA-55): bloco G1/G2 1980, cliente
   dividido 3720, cliente do contrato 1720, Via 2680; ajustes de peso +10 e −10 (precisam somar zero); parte do cliente dividido no bloco 5%; divisão G2 do
   cliente dividido 52,67642024016139; contrato 3.500,00 e parte do excedente 50%; o **cliente dividido G2/G3** e o
   **cliente do contrato fixo**; o bloco G1/G2 (ex.: 3%, 12% +10, 8% +10, 49% −45, 23% +25, 0%).

## 2. Gerador do mês (Competências → M → "Abrir Gerador do mês")
1. **Adicionar ocorrência:** queda e retorno com data e hora. Queda de **outro mês** → erro "a queda é de outro mês", o foco
   vai ao campo.
2. Retorno antes da queda → erro no retorno.
3. Uma ocorrência que passa da meia-noite (ex.: 23:00 → 01:30 do dia seguinte) → 2:30 h no cálculo.
4. Uma ocorrência de 24 h ou mais → aceita; o cálculo mostra o AVISO. **Mais de 72 h** → o lançamento pede "Confirmo a
   duração" (o foco vai à caixa); marcada, grava (DA-17).
5. **Calcular** → valor do kW R$ 2,3424674939; cada cliente com o seu %; a soma dos clientes = total do gerador.
6. Gravar de novo as ocorrências sem mudar nada → "Nenhuma alteração para gravar"; o cálculo continua atual.

## 3. Lixo do mês (Competências → M → "Abrir Lixo orgânico do mês")
1. Valores: lixo G1/G2 `3.405,12`, lixo G3 `12.504,52`. `12.504` (ambíguo) → erro com o foco no campo; `5.742.718` é aceito.
2. **Calcular** → total R$ 25.046,60; o cliente do contrato paga R$ 3.500,00; cada cliente com (A), (B), (C) e o ajuste do
   contrato; o cliente dividido mostra a divisão G2 · G3 (informativa).
3. CADRI `100,00` → o total sobe exatamente R$ 100,00 (fica fora da taxa adm., DA-18a); o cálculo fica "desatualizado".
4. Lixo baixo (ex.: 1.000,00 e 1.000,00) → o contrato fixo continua R$ 3.500,00, os demais têm desconto e aparece o AVISO.
5. Um parâmetro faltando no mês → "O cálculo não fecha" com a lista do que falta.
6. **Total negativo (DA-56):** ajuste de ADM −30 num cliente com 0% (compensado em outro) → "O cálculo não fecha: O total do mês
   de <cliente> ficaria negativo (…), por causa do ajuste de ADM (−30 p.p.)".

## 4. Fechamento (Competências → M)
1. Pedir o fechamento do gerador ou do lixo **sem calcular** → 409 "Calcule o Gerador…" / "Calcule o Lixo orgânico…".
2. Mudar uma entrada depois do cálculo → 409 "As entradas do … mudaram depois do último cálculo".
3. Calculado e atual → o pedido mostra versão, total cobrado, cobrado − custo e "Cálculo confere: Sim"; aprovado, a tela fica
   só consulta e mostra a foto do fechamento.
4. FINANCEIRO e DIRETORIA abrem as telas do mês só para consulta (sem "Calcular" e sem gravar).

## Fora deste QA
Extratos em PDF e Excel do gerador e do lixo (E6). O teste de celular é feito à mão pelo Bruno.

**Registro:** para cada passo que falhar, anote o número do passo, o usuário, o que aconteceu e um print.
