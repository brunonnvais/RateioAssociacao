# Roteiro de QA — E6 (Saídas e conferência)

Ambiente: desenvolvimento local, http://127.0.0.1:5190. Antes de começar: `npm run db:preparar:dev` (migrations — a nova
`e6_demonstrativos` e a das chaves estrangeiras do ABL — e a semente com as permissões novas de demonstrativos). A senha é a
de `RA_DEV_USERS_PASSWORD` no `.env` — **não escreva a senha aqui**.

Usuários: `operador.ficticio` (lança, calcula, pede emissão), `aprovador.ficticio` (aprova fechamento, emissão e alteração
do ABL), `financeiro.ficticio` e `diretoria.ficticio` (só consultam e baixam). Duas janelas: quem pede não aprova.

**Meses no banco de desenvolvimento** (conferidos em 02/11/2026):
- **12/2026**: G3, G1+G2, gerador e lixo **fechados**, com prévias prontas (nenhum emitido ainda). O ABL de 12/2026 também está
  fechado, mas **sem** os dados do emissor (que valem a partir de 01/2027): serve para ver a mensagem do que falta.
- **01/2027**: mês **aberto** (todos os rateios), com os dados **fictícios** do emissor já aprovados (DA-61). É onde se testa o
  ABL: lançar, alterar pela fila, fechar e emitir o orçamento.
- 10/2026 e 11/2026 ficam para o painel (rateios abertos e em conferência).

**M** abaixo é 12/2026 (painel: 10/2026 ou 11/2026; ABL: 01/2027). O teste no celular (390×844) é
feito à mão; os prints de referência estão em `docs/qa/e6-celular/`.

## 1. Painel de conferência (Competências → M → "Painel de conferência")
1. Um cartão por rateio, com a luz (verde, amarelo, vermelho) e os sinais. Rateio calculado sem problema → verde.
2. Mude um custo do G1+G2 sem recalcular → o cartão fica vermelho ("cálculo desatualizado"); recalcule → volta.
3. Custos iguais aos do mês anterior → amarelo ("igual ao mês anterior"). Variação acima do parâmetro
   `conferencia.variacao_max` → amarelo, com o percentual.
4. Cliente com 0% (gerador ou lixo) → **ALERTA** (amarelo, DA-59); **não** bloqueia o pedido de fechamento.
5. Com um sinal vermelho, pedir o fechamento → recusado com a lista dos erros. Se o erro surgir depois do pedido, na aprovação
   aparece "Recuse este pedido…".

## 2. Demonstrativos (Competências → M → "Demonstrativos")
1. Rateio aberto → "não está fechado: os demonstrativos saem do mês fechado". Feche o rateio (fluxo de sempre).
2. **ABL:** em 12/2026 a tela diz o que falta (os dados do emissor). Em 01/2027: lance um ABL, feche e veja as prévias com os
   dados fictícios do emissor (os reais virão do Tadeu, DA-61).
3. **Prévias (sem número):** baixe uma de cada rateio. Conferir: uma página A4; marca "PRÉVIA"; o valor do cliente igual ao do
   cálculo; **nenhum outro cliente pelo nome** (no gerador e no lixo, os outros aparecem como letras A, B, C…, sorteadas a
   cada documento); no G3, os relógios de outros clientes agrupados numa linha só. **Logo** do VSA Anhanguera no cabeçalho
   (provisório, DA-60); as colunas de números aparecem inteiras (sem "…").
4. **Pedir a emissão** → vira pedido; o aprovador aprova → cada documento recebe o número `RA-AAAA-NNNNNN`, aparece na lista
   com o SHA-256; baixe e confira que é o mesmo arquivo (o hash no cabeçalho da resposta).
5. **Reemissão:** num documento emitido, "Reemitir" com motivo (5 a 500 caracteres) → pedido; aprovado → versão 2 do mesmo
   número; a v1 fica "Substituído".
6. Pedir a emissão de novo com documentos vigentes → recusado ("use a reemissão").
7. **Reaberto depois de emitir (DA-62, em aberto):** reabra o G1+G2 de M, lance um ajuste, calcule e feche → os documentos
   emitidos aparecem como **"Desatualizado"**.

## 3. Excel interno (mesma tela, mês fechado)
1. "Baixar o Excel interno" em cada rateio → arquivo `RELATORIO-INTERNO_….xlsx`. Abrir no Excel.
2. Conferir: **todos os clientes pelo nome** (uso interno); fórmulas vivas (clique numa célula de tarifa, de kWh × tarifa,
   de total × %, nas somas e na taxa adm. do lixo: aparece a fórmula). Mude um valor de entrada no Excel → os totais mudam.
3. Coluna **"Cobrado (sistema)"** = o valor do demonstrativo de cada cliente; a coluna "Diferença" mostra só o arredondamento e
   os ajustes manuais. G3: CLI-01 (ou o cliente equivalente) com o valor do PMBOK.
4. Linha **CONFERÊNCIA** no fim: cobrado − total do mês = ajustes manuais + arredondamento.

## 4. Pendências da E4 e da E2
1. **Alterar lançamento ABL (DA-53):** no ABL de um mês aberto, "Alterar lançamento" → o formulário vem preenchido. Mude a
   descrição e envie **sem justificativa** → o foco vai à "Justificativa da alteração". Preencha e envie → "enviada para
   aprovação (pedido …)"; o lançamento continua igual até o aprovador aprovar; aprovado → mudou. O próprio operador não
   consegue aprovar (DA-57). Com a alteração **pendente**, o painel mostra ERRO e o pedido de fechamento é recusado.
2. **Foco na justificativa do cliente:** no lançamento novo (ou na alteração), valor negociado num cliente sem justificativa →
   a linha do cliente abre e o foco vai à "Justificativa da exceção" **dele**. Mesmo para NF diferente do cadastro.
3. **Comunicado:** em "Cadastros do ABL → Modelo do comunicado", a dica explica que participação, valor e área vêm sem unidade.
   Um **segundo modelo ativo** é recusado ("inative o outro antes", DA-58); inativo, grava.
4. **Copiar do mês anterior (DA-51):** no G3 do mês, "Copiar do mês anterior" → preenche a manutenção designada com a do mês
   anterior e diz "confira e grave"; nada é gravado até clicar em "Gravar campos do mês".
5. **Grupo inativo:** inative um grupo em Cadastros → ele some da lista do lançamento ABL novo.
6. Texto da trava do fechamento: "As entradas **da** Energia G1+G2 …" (já corrigido; só conferir).

## 5. Permissões
1. Financeiro e diretoria: veem o painel, baixam prévias, documentos e o Excel; não veem "Pedir a emissão".
2. Perfis → a caixa "Aprovações de emissão de demonstrativos" existe; só o APROVADOR a tem na semente.
