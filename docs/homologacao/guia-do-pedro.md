# Pulso — Guia de homologação do Pedro

Este é o documento completo para você testar o Pulso sozinho. Ele tem cinco partes: o que é o Pulso e o que mudou desde o seu último teste, as telas, o roteiro de testes (a parte principal), as perguntas que dependem de você e como avisar um problema.

**As imagens deste guia são de um ambiente de teste, com dados inventados** (clientes CLI-01, CLI-02 e usuários de exemplo). Na homologação você vai ver os seus clientes e o seu nome.

**Dúvidas ou algo estranho:** veja a Parte 5 (como reportar) ou fale com o Bruno (TI).

# PARTE 1 — O QUE É E O QUE FOI FEITO

## 1. Para que serve o Pulso

O Pulso é o sistema que vai substituir o SIGA nos **5 rateios** do Centro Logístico VSA Anhanguera:

- **Energia G1+G2**;
- **Energia G3**;
- **ABL** (rateio por área);
- **Gerador G3**;
- **Lixo orgânico**.

O trabalho do mês é o mesmo que você faz no SIGA: lançar as contas e as leituras, calcular, conferir, fechar e mandar o demonstrativo a cada cliente. A diferença é que o Pulso fica na rede (não num arquivo no seu computador), guarda quem fez cada coisa e não deixa um mês fechado ser mexido.

**Quando entra:** o primeiro mês real no Pulso é **janeiro de 2027**. Até lá, você testa na homologação, e o principal teste é calcular **outubro de 2026** no Pulso e comparar, centavo a centavo, com o que o SIGA calculou (teste T13).

## 2. O que foi feito desde o seu teste de 18/11

Cada item abaixo responde a algo do seu parecer. A última coluna diz onde ver.

| O que mudou | Onde ver |
|---|---|
| A tela de **Aprovações** não fica mais parada em "Carregando…". Se a lista não carregar, aparece **Tentar novamente** | Aprovações |
| **Dado do mês sem aprovação:** preço do diesel, pesagens do lixo, faturas e custos, kWh, leituras e ocorrências do gerador valem na hora, no mês aberto. A trava é o fechamento | As telas de cada rateio no mês (Competências) |
| **Nome do cliente ao lado do papel:** onde aparece "cliente dividido G2/G3" ou "cliente com contrato fixo", agora aparece também o cliente do cadastro | Parâmetros e Lixo orgânico do mês |
| **Repetir semanal no gerador:** uma ocorrência que se repete toda semana é copiada para as semanas seguintes do mês | Gerador do mês › Ocorrências › **+ Repetir semanal** |
| **kWh de exibição no G3:** o cliente pode ver no demonstrativo um kWh diferente do real, sem mudar o valor em R$ | Competências › o mês › **Lançar ajuste (exceção do mês) em Energia G3** |
| **Botão "Abrir no e-mail" no ABL:** abre o seu e-mail com os contatos do cliente, o assunto e o comunicado | ABL do mês › Comunicados |
| **Carga inicial do SIGA num pedido só:** clientes, grupos, áreas do ABL, regra fiscal, contatos e parâmetros vêm do backup do SIGA | Carga do SIGA |
| **Parâmetros em tabela, com edição em lote:** uma tabela por rateio, com filtro e busca, e vários valores mudados num pedido só | Parâmetros › **Editar em lote** |
| **Autoaprovação na homologação:** você mesmo aprova os seus pedidos (só na homologação) | Aprovações › **Para eu decidir** |
| **Onde fica a exceção do mês** (G3 e G1+G2) | Competências › o mês › **Lançar ajuste (exceção do mês)** no rateio |
| **Onde fica o CADRI** | Lixo orgânico do mês › **CADRI — taxa anual da prefeitura (R$)** |
| **Onde fica o % de imposto e a NF** (ABL) | Clientes › o cliente › **Editar** › **Fiscal (com vigência)**. No lançamento do ABL, a exceção fica em **Exceção de pagamento ou NF diferente** |

## 2.1 O que mudou depois do seu teste de 12/12

| O que mudou | Onde ver |
|---|---|
| **Vacância e "Outros"** vêm desmarcados na carga e no lançamento (basta uma área do cliente desmarcada) | ABL do mês › Novo lançamento |
| **De-para na carga:** os nomes repetidos do SIGA (ex.: o nome antigo e o renomeado) aparecem como sugestão, e você decide se junta ou não | Carga do SIGA › Ver a prévia |
| **Unir clientes que já ficaram duplicados:** prévia, pedido de aprovação, e o duplicado fica inativo | Carga do SIGA › **Unir clientes duplicados** |
| **A carga traz** as categorias do G1+G2, o espelho, as categorias e os relógios do G3, o restaurante, os parâmetros, o modelo do comunicado e as pesagens do lixo em kg | Carga do SIGA |
| **Aviso no G1+G2** quando falta o parâmetro da manutenção | Energia G1+G2 do mês |
| **Comunicado "Serviço programado"** (aviso prévio, assunto "COMUNICADO PRÉVIO") além do "Serviço realizado"; o campo {{mesAno}} sai como "dezembro/2026" | ABL do mês › Novo lançamento › **Comunicado**; Cadastros do ABL › Modelo do comunicado › **Tipo** |
| **Alterar o lançamento:** "Aplicar TX_ADM padrão", "Recalcular m² (ABL atual)" com a prévia, "a cobrar", "m² desatualizado" e o histórico de alterações | ABL do mês › o lançamento |
| **Setor Geral automático** (soma dos grupos, só leitura), ligado por dois parâmetros | Parâmetros › ABL |
| **Marca da versão** ("P" + a versão) no canto dos PDFs e nas propriedades e no rodapé de impressão do Excel | Demonstrativos e Excel interno |
| **CV do gerador e do lixo** com até 4 dígitos, só números | Clientes › o cliente › Códigos |
| **Relatório de Conferência do ABL** com a coluna "TX_ADM + Imposto embutidos" e os subtotais | Excel interno do ABL |
| Telas: cancelar vigência à vista, exemplos nas justificativas, grupos pelo nome e em ordem, "Abrindo o mês…", NF sugere o imposto padrão | Várias telas |

**Diferença de centavos é esperada.** Os custos e as tarifas guardam no máximo 2 casas, como as faturas. Por isso, em alguns
clientes, o Pulso e o SIGA podem diferir em R$ 0,01: o Pulso arredonda cada linha e fecha o total pelo maior resto, e o total
do rateio é sempre o mesmo. Diferença maior que R$ 0,01 é problema: avise (Parte 5).

## 3. O que ainda NÃO existe e quando vem

| O que falta | Quando vem |
|---|---|
| **Importar as planilhas do G3** ("Relat. Rateio Financeiro" e "Análise Energia Elétrica") e o **arquivo de kWh do G1+G2**. Hoje os valores são digitados nas telas do mês | Na próxima etapa, depois que você mandar **um exemplo de cada arquivo** (pergunta 5 da Parte 4). Sem o exemplo, a importação não começa |
| **Tela guiada de fechamento** (um passo a passo do mês, do lançamento ao demonstrativo, numa tela só) | Na próxima etapa. O desenho já existe e será mostrado a você antes de ser feito |
| **Aba Contas** (as contas que você faz hoje fora do SIGA) | Depende dos seus exemplos (pergunta 7 da Parte 4) |

## 4. Primeiro acesso

1. Abra o **Microsoft Edge** ou o **Google Chrome** e digite o endereço: **https://pulso.gruposerbom.com.br**
2. Confira a faixa laranja no alto: **HOMOLOGAÇÃO — ambiente de teste**.
3. Em **Usuário**, digite o seu e-mail corporativo. Em **Senha**, a senha provisória que o Bruno passou.
4. Clique em **Acessar**.
5. O sistema pede para **trocar a senha** antes de qualquer outra coisa. A senha nova precisa ter pelo menos 12 caracteres, com letra maiúscula, letra minúscula, número e símbolo (por exemplo: ! # -).
6. Pronto: você entra na tela inicial.

**A senha provisória vale 24 horas.** Se passar do prazo, peça uma nova ao Bruno. O endereço abre de dentro e de fora da empresa, com o cadeado normal do navegador (sem aviso de segurança). Se não abrir, avise o Bruno.

![Tela de entrada, com a faixa da homologação](guia-do-pedro/01-login.png)

![Trocar a senha](guia-do-pedro/03-trocar-senha.png)

## 5. Aprovações na homologação

**A regra do Pulso:** quase tudo o que muda um cadastro, um parâmetro ou o estado de um mês vira um **pedido**, e a mudança só vale depois de aprovada. Na produção, quem pede não aprova o próprio pedido: quem aprova é o **Jhony** (perfil Aprovador).

**Na homologação é diferente**, porque você testa sozinho. A **autoaprovação da homologação** está ligada:

- você abre **Aprovações** e vê duas abas: **Para eu decidir** e **Minhas solicitações**;
- no alto aparece o aviso **"Aprovação pelo próprio solicitante (homologação)"**;
- os seus pedidos aparecem em **Para eu decidir**, e você mesmo clica em **Aprovar** (ou em **Reprovar**, com o motivo);
- cada decisão sua fica marcada no pedido e na trilha como "aprovação pelo próprio solicitante";
- a exceção são os pedidos que mexem no seu próprio acesso (usuários e perfis): esses você não aprova.

**E o aviso "Você não aprova pedidos"?** Ele aparece só para quem não aprova nada e está fora da homologação, ou seja, é o que você verá **na produção**: lá, Aprovações abre direto em **Minhas solicitações**, com esse aviso, e quem decide é o Jhony. Na homologação, com a autoaprovação ligada, esse aviso não aparece, e no lugar dele está o aviso da autoaprovação.

![Aprovações na homologação: o aviso da autoaprovação e as duas abas](guia-do-pedro/26-aprovacoes-autoaprovacao.png)

## 6. O que pede aprovação e o que é só lançar

| Só lançar (vale na hora, no mês aberto) | Pede aprovação |
|---|---|
| Contas e faturas do mês, leituras, kWh, câmaras | Clientes, grupos, regra fiscal (NF e % de imposto) |
| Ocorrências do gerador e **preço do diesel do mês** | **Parâmetros** (valores com vigência: %, fatores, tabelas de divisão, contrato) |
| Valores do lixo (lixo G1/G2, G3, CADRI) e **pesagens do mês** | Cadastros do G3, do G1+G2 e do ABL (relógios, categorias, áreas) |
| Lançamentos do ABL (lançar e excluir) | **Fechar** cada rateio do mês |
| Ajustes do mês (exceção do mês), com justificativa | Emitir os demonstrativos |
| Calcular e conferir no painel | Alterar um lançamento do ABL já gravado |

## 7. O que mudou em relação ao SIGA

| No SIGA | No Pulso |
|---|---|
| Uma pessoa mudava cadastro, valor e fechava o mês sozinha | **Dupla aprovação:** a mudança vira pedido e outra pessoa aprova (na homologação, você mesmo). Tudo fica na trilha (quem, o quê, quando), que não se apaga |
| O mês podia ser reaberto e mexido | **Fechamento definitivo:** o mês fechado guarda uma "foto" (entradas, cadastro e cálculo) e **não reabre**. Correção é ajuste no mês seguinte, com a referência ao mês do erro |
| No demonstrativo, os outros clientes apareciam com letras fixas pela posição | **Letras sorteadas:** cada demonstrativo mostra o próprio cliente pelo nome e os outros como A, B, C…, numa ordem sorteada a cada emissão |
| Um arquivo só, no computador | Um sistema na rede, com login próprio, senha forte e cópia de segurança cifrada toda noite |

# PARTE 2 — AS TELAS

O menu à esquerda mostra só o que o seu perfil pode usar. Você tem dois perfis: **Operador** (lança, calcula e pede mudanças) e **Diretoria** (vê a trilha).

![Tela inicial e o menu](guia-do-pedro/02-inicio.png)

**Como escrever números:** como no Brasil, com vírgula nos centavos: 1.234,56. Um número como 12.504 é ambíguo (doze mil quinhentos e quatro, ou doze vírgula quinhentos e quatro?). O sistema recusa e avisa "Valor ambíguo". Escreva 12504, ou 12.504,00 para o milhar, ou 12,504 para o decimal.

## 8. Início

A porta de entrada, com os atalhos para as telas.

## 9. Aprovações

- **Para que serve:** acompanhar e decidir os pedidos.
- **Abas:** **Para eu decidir** (os pedidos que você pode aprovar; na homologação, os seus) e **Minhas solicitações** (tudo o que você pediu e a situação: pendente, aprovado ou reprovado, com o motivo).
- **Passo a passo para decidir um pedido:**
  1. Abra **Aprovações › Para eu decidir** e clique em **Abrir** no pedido.
  2. Leia **O que muda** (o "de → para" de cada campo).
  3. Clique em **Aprovar** e confirme. Se o pedido tiver mais de uma etapa (a carga do SIGA tem duas), aprove uma etapa de cada vez.
  4. Para recusar, clique em **Reprovar** e escreva o motivo. Nada é alterado.
- **Depois de aprovado:** a mudança vale na hora e fica na trilha com o seu nome.

## 10. Clientes

- **Para que serve:** o cadastro de cada cliente.
- **O que fica lá:**
  - nome curto, razão social e CNPJ;
  - os grupos (G1, G2, G3 e os grupos do ABL), com vigência;
  - a regra fiscal: se emite NF e o % de imposto, com vigência;
  - os códigos de cada rateio (UC, CV);
  - os contatos, com nome e e-mail (usados no comunicado do ABL);
  - os nomes que aparecem nas planilhas e no SIGA;
  - o **Histórico de alterações** (quem mudou o quê e quando).
- **Passo a passo:**
  1. Cliente novo: **Novo cliente**, preencha e clique em **Enviar para aprovação**.
  2. Mudar um cliente: abra o cliente, clique em **Editar**, mude e envie.
  3. Cada mudança vale **a partir de um mês** (vigência).
- **Precisa de aprovação:** sim, toda mudança.

![Clientes](guia-do-pedro/17-clientes.png)

## 11. Grupos

- **Para que serve:** os grupos de clientes (G1, G2, G3 e os do ABL).
- **Passo a passo:** **Novo grupo** (código e nome) e **Enviar para aprovação**.
- **Precisa de aprovação:** sim.

![Grupos](guia-do-pedro/18-grupos.png)

## 12. Parâmetros

- **Para que serve:** os valores de cada rateio que mudam de tempos em tempos, sempre com o mês em que passam a valer (vigência). Exemplos:
  - tarifas, fatores e a taxa de administração;
  - o preço do diesel de referência;
  - as tabelas de divisão entre clientes (quem divide e com que %);
  - quem é o cliente dividido G2/G3 e o cliente com contrato fixo do lixo, e o valor do contrato;
  - a variação máxima da conferência.
- **Como achar:** uma **tabela por rateio**, com o valor vigente no mês e o mês de início. Use o filtro **Rateio** e a **busca**.
- **Um parâmetro de cada vez** (e as tabelas de divisão e os valores por cliente, que só se mudam assim):
  1. Clique no nome do parâmetro.
  2. Em **Nova vigência**, escolha o mês em que o valor passa a valer, o valor e a justificativa.
  3. Clique em **Enviar para aprovação**. O valor antigo continua valendo nos meses anteriores.
- **Vários valores de uma vez (edição em lote):**
  1. Clique em **Editar em lote**. Aparece a coluna **Novo valor**, já com o valor atual.
  2. Escolha o mês em **A partir de** e escreva a **justificativa** (vale para todas as mudanças).
  3. Mude os valores que quiser. Filtrar e buscar não apaga o que você digitou.
  4. Clique em **Revisar e enviar (um pedido)**. A janela mostra o "de → para" de cada mudança.
  5. Clique em **Enviar para aprovação**. Vira um pedido só: "Parâmetros em lote: N alterações".
- **Bom saber:**
  - uma vigência não pode começar num mês já fechado;
  - se um valor estiver fora do formato ou da faixa, a linha fica marcada com o motivo e nada é enviado;
  - enquanto você edita em lote, o mês da lista fica travado; para trocar, envie ou clique em **Cancelar a edição**;
  - só um lote pendente por vez; um parâmetro que está num lote pendente não recebe outro pedido até a decisão;
  - o mesmo número escrito de outro jeito (12,50 no lugar de 12,5) conta como mudança: confira o "de → para".
- **Precisa de aprovação:** sim.

![Parâmetros: uma tabela por rateio, com o valor vigente e o início](guia-do-pedro/19-parametros.png)

![Edição em lote: o mês, a justificativa e a coluna Novo valor](guia-do-pedro/24-parametros-lote.png)

![A revisão do "de → para" antes de enviar](guia-do-pedro/25-parametros-lote-revisao.png)

## 13. Carga do SIGA

- **Para que serve:** trazer do SIGA, de uma vez, os clientes, os grupos, as áreas do ABL, a regra fiscal (NF e % de imposto), os contatos e os parâmetros, num **pedido de aprovação só**. É feita uma vez.
- **O que não entra** (e se completa nas telas): CNPJ e razão social, o cliente dividido e o cliente do contrato fixo do lixo, as pesagens, os relógios e as categorias do G3.
- **Do seu computador**, só saem os dados dos rateios. Fotos e o resto do backup ficam com você.
- **Passo a passo:** veja o teste T02.

![Carga do SIGA: o arquivo, o mês inicial e a prévia dos clientes](guia-do-pedro/28-carga-siga-previa.png)

## 14. Competências

- **Para que serve:** o mês do rateio. É a tela principal do trabalho do mês.
- **O que se faz nela:** abrir o mês, entrar em cada rateio, lançar ajustes (exceção do mês), abrir o **Painel de conferência**, enviar para conferência, pedir o fechamento e abrir os **Demonstrativos**.
- **Estados de cada rateio:** cada um anda sozinho: **Aberto → Em conferência → Fechado**.
- **Precisa de aprovação:** o fechamento, sim. Lançar, calcular e ajustar, não: a revisão é o próprio fechamento.

![Lista das competências](guia-do-pedro/04-competencias.png)

![Um mês aberto: os 5 rateios, cada um com o seu estado](guia-do-pedro/05-competencia-aberta.png)

## 15. As telas de cada rateio no mês

Abertas a partir da competência (**Abrir … do mês**):

- **Energia G1+G2 do mês:** custos do mês por categoria, kWh de cada cliente, **Calcular**.
- **Energia G3 do mês:** passo 1 (leituras dos relógios, consumos e CM % da planilha, câmaras) e passo 2 (campos do mês, espelho da fatura ENEL, custos do mês), **Calcular**.
- **ABL do mês:** lançamentos (OPS, valor, grupos, participantes, taxa adm.), comunicados e **Abrir no e-mail**.
- **Gerador do mês:** preço do diesel do mês, ocorrências (queda e retorno), **+ Repetir semanal**, **Calcular**.
- **Lixo orgânico do mês:** valores do mês (lixo G1/G2, lixo G3, CADRI), pesagens, **Calcular**.

![Lançamentos do G1+G2](guia-do-pedro/07-g1g2-mes.png)

![Lançamentos do G3](guia-do-pedro/08-g3-mes.png)

![Cálculo do G3](guia-do-pedro/09-g3-calculo.png)

![Lançamentos e comunicados do ABL](guia-do-pedro/10-abl-mes.png)

![Novo lançamento do ABL](guia-do-pedro/11-abl-novo-lancamento.png)

![Gerador do mês](guia-do-pedro/12-gerador-mes.png)

![Lixo do mês](guia-do-pedro/13-lixo-mes.png)

## 16. Painel de conferência

Na competência, clique em **Painel de conferência**. Cada rateio tem uma luz:

| Luz | Quer dizer |
|---|---|
| **Verde** (Tudo certo) | Pode seguir |
| **Amarela** (Alerta: confira) | Algo para olhar (igual ao mês anterior, variação grande, cliente com 0%). Não impede o fechamento |
| **Vermelha** (Erro) | Impede o fechamento (por exemplo: cálculo desatualizado, divisão que não soma 100%). Corrija e calcule de novo |
| **Fechado** | O mês já foi fechado e vale como ficou |

![Painel de conferência](guia-do-pedro/14-painel-conferencia.png)

## 17. Demonstrativos

- **Prévias (sem número):** o PDF de cada cliente para conferir. Não tem número e não fica guardado.
- **Pedir a emissão:** depois do fechamento aprovado. Aprovada, cada cliente recebe o PDF com número no formato RA-AAAA-NNNNNN (por exemplo, RA-2026-000001).
- **Documentos emitidos:** baixe o PDF de cada cliente.
- **Baixar o Excel interno:** o rateio inteiro, com todos os clientes. É só para uso interno: não envie a cliente.
- **Reemitir:** erro de texto no documento. Sai a versão nova com o mesmo número e o mesmo valor (por exemplo, RA-2026-000012/v2).

![Demonstrativos do mês](guia-do-pedro/15-demonstrativos.png)

![Um mês fechado](guia-do-pedro/06-competencia-fechada.png)

## 18. Cadastros do G3, do G1+G2 e do ABL

- **Cadastros do G3:** as linhas do espelho da fatura ENEL, as categorias de custo do G3 e os relógios internos (com o destino de cada relógio: um cliente, uma tabela de divisão etc.).
- **Cadastros do G1+G2:** as categorias de custo (ENEL, SPOT, encargos etc.).
- **Cadastros do ABL:** a área (m²) de cada cliente em cada grupo, ou o % fixo no lugar da área, e o **modelo do comunicado** (o texto do e-mail aos clientes).
- **Precisa de aprovação:** sim, em todos.

![Cadastros do G3](guia-do-pedro/20-cadastros-g3.png)

![Cadastros do G1+G2](guia-do-pedro/21-cadastros-g1g2.png)

![Cadastros do ABL](guia-do-pedro/22-cadastros-abl.png)

## 19. Trocar senha

Troque a sua senha quando quiser. O sistema também pede a troca a cada 90 dias.

# PARTE 3 — ROTEIRO DE TESTES

Faça os testes **na ordem**: cada um usa o que o anterior deixou pronto. Em cada teste, marque **OK** ou **Problema** e escreva na observação o que achar importante. Um problema não impede de seguir para o próximo teste, a não ser que o próximo dependa dele.

**Mês do teste:** outubro de 2026, o último mês que você fechou no SIGA. Tenha à mão o SIGA de outubro (os lançamentos e os demonstrativos) para digitar os mesmos valores e comparar.

## T01 — Primeiro acesso e troca de senha

**Objetivo:** entrar no Pulso e trocar a senha provisória.

**Antes:** a senha provisória que o Bruno passou (vale 24 horas).

**Passos:**

1. Abra https://pulso.gruposerbom.com.br no Edge ou no Chrome.
2. Digite o seu e-mail corporativo e a senha provisória e clique em **Acessar**.
3. Troque a senha (12 caracteres ou mais, com maiúscula, minúscula, número e símbolo).
4. Clique em **Sair** e entre de novo com a senha nova.

**Resultado esperado:**

- a faixa laranja **HOMOLOGAÇÃO — ambiente de teste** aparece no alto;
- o Pulso pede a troca de senha antes de qualquer outra tela;
- com a senha nova, você entra na tela inicial, e o menu mostra Aprovações, Clientes, Grupos, Parâmetros, Carga do SIGA, Competências, os Cadastros e Trocar senha.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T02 — Carga do SIGA e conferência do que foi carregado

**Objetivo:** trazer do SIGA os clientes, grupos, áreas, regra fiscal, contatos e parâmetros, aprovar, e conferir que chegaram certos.

**Antes:** acesso ao SIGA. Se a carga já foi feita (por exemplo, na reunião com o Bruno), **não carregue de novo**: faça só a conferência, a partir do passo 9.

**Passos:**

1. No SIGA, clique em **backup** na Home. O arquivo SIGA-backup-….json fica no seu computador.
2. No Pulso, abra **Carga do SIGA** e escolha o arquivo em **Backup do SIGA (.json)**.
3. Em **Mês inicial das vigências**, escolha **outubro de 2026** (o mês do teste paralelo).
4. Clique em **Ver a prévia**. Cada nome do SIGA aparece com o cliente do Pulso a que vai.
5. **Juntar grafias:** se o mesmo cliente aparece com dois nomes (por exemplo, um nome antigo), escreva o mesmo cliente nos dois campos **Cliente no Pulso** e clique em **Ver a prévia** de novo. Nomes iguais sem acento e sem maiúscula já vão juntos.
6. Confira as seções **Cadastro**, **Parâmetros** e **Não entra na carga (fazer na tela)**. Se aparecer **Corrija antes de enviar**, faça o que ela pede.
7. Escreva a justificativa e clique em **Enviar para aprovação (um pedido)**.
8. Em **Aprovações › Para eu decidir**, abra o pedido da carga e clique em **Aprovar**. O pedido tem **duas etapas** (cadastro e parâmetros): aprove a primeira e depois a segunda.
9. Em **Clientes**, confira a lista: todos os clientes do SIGA, sem repetido. Abra dois ou três e confira grupos, regra fiscal (NF e %) e contatos.
10. Em **Grupos**, confira os grupos do ABL e G1, G2, G3.
11. Em **Cadastros do ABL**, confira as áreas (m²) de dois ou três clientes contra o SIGA.
12. Em **Parâmetros**, com o mês outubro de 2026, confira cinco valores contra o SIGA (por exemplo: taxa de administração do ABL, preço do diesel, tarifas do G3).

**Resultado esperado:**

- a prévia mostra os clientes, o que entra e o que não entra (CNPJ, razão social, cliente dividido, contrato fixo, pesagens, relógios e categorias do G3);
- depois das duas aprovações, o pedido fica **aprovado** e os dados aparecem nas telas;
- clientes, grupos, áreas e parâmetros batem com o SIGA.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T03 — Completar o cadastro

**Objetivo:** completar o que a carga não traz.

**Antes:** T02 aprovado.

**Passos:**

1. **CNPJ e razão social:** em **Clientes**, abra um cliente, clique em **Editar**, preencha **Razão social** e **CNPJ** e envie para aprovação. Faça o mesmo nos demais clientes (pode ser aos poucos).
2. **Regra fiscal:** no mesmo cliente, confira em **Fiscal (com vigência)** se emite NF e o % de imposto. Se estiver diferente do SIGA, corrija e envie.
3. **Cliente dividido G2/G3:** em **Parâmetros**, filtro **Lixo**, abra **Cliente dividido entre G2 e G3**, crie a vigência a partir de outubro de 2026 com o cliente certo e envie.
4. **Contrato fixo:** no mesmo filtro, faça o mesmo em **Cliente com contrato fixo** e em **Valor do contrato fixo**.
5. **Relógios do G3:** em **Cadastros do G3 › Relógios internos**, cadastre cada relógio com o destino (um cliente, uma tabela de divisão) e envie.
6. **Categorias do G3:** em **Cadastros do G3 › Categorias de custo do G3** e **Linhas do espelho da fatura ENEL**, confira ou cadastre e envie.
7. Aprove cada pedido em **Aprovações › Para eu decidir**.

**Resultado esperado:**

- cada mudança vira um pedido, com o "de → para";
- aprovado, o cliente mostra razão social, CNPJ e a regra fiscal; em Parâmetros, ao lado de "cliente dividido G2/G3" e "cliente com contrato fixo", aparece o nome do cliente;
- os relógios e as categorias aparecem nos cadastros do G3.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T04 — Parâmetros: um sozinho e em lote

**Objetivo:** mudar um parâmetro pela tela dele e vários de uma vez, num pedido só.

**Antes:** T02 aprovado. Use um mês **depois de outubro de 2026** (por exemplo, dezembro de 2026) para não mudar os valores do teste paralelo.

**Passos:**

1. Em **Parâmetros**, clique no nome de um parâmetro (por exemplo, a taxa de administração do lixo).
2. Em **Nova vigência**, mês dezembro de 2026, um valor novo e a justificativa "Teste da homologação". Clique em **Enviar para aprovação**.
3. Volte a **Parâmetros** e clique em **Editar em lote**.
4. Em **A partir de**, escolha **dezembro de 2026** e escreva a justificativa "Teste da homologação (lote)".
5. Mude dois valores de rateios diferentes, que não sejam o do passo 2 (use o filtro **Rateio** para achar).
6. Clique em **Revisar e enviar (um pedido)** e confira o "de → para".
7. Clique em **Enviar para aprovação**.
8. Em **Aprovações › Para eu decidir**, aprove os dois pedidos.
9. Em **Parâmetros**, escolha o mês dezembro de 2026 e clique em **Mostrar**. Depois, outubro de 2026.

**Resultado esperado:**

- o pedido de um parâmetro e o pedido do lote ("Parâmetros em lote: 2 alterações") aparecem em Minhas solicitações;
- aprovados, a tabela de dezembro de 2026 mostra os três valores novos; outubro de 2026 continua com os valores antigos.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T05 — Abrir a competência de outubro de 2026

**Objetivo:** abrir o mês do teste.

**Antes:** T02 e T03 aprovados.

**Passos:**

1. Em **Competências**, escolha outubro de 2026 e clique em **Abrir mês**.
2. Abra o mês.

**Resultado esperado:**

- o mês aparece com os 5 rateios em **Aberto**;
- se o Pulso disser "Abra os meses em ordem: o próximo é …", anote o mês que ele mostrou e avise o Bruno antes de seguir.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T06 — Energia G1+G2 de outubro de 2026

**Objetivo:** lançar e calcular o G1+G2 com os valores de outubro do SIGA.

**Antes:** T05.

**Passos:**

1. Na competência, clique em **Abrir Energia G1+G2 do mês**.
2. Em **Custos do mês**, digite o valor de cada categoria (ENEL, SPOT etc.) como no SIGA e clique em **Gravar**. Na manutenção, lance o valor total do serviço e confira a **Manutenção G1/G2 (%)** (vem 15%; outro valor pede justificativa).
3. Em **Consumos (kWh)**, digite o kWh de cada cliente e clique em **Gravar**.
4. Clique em **Calcular** e confira quanto cada cliente paga e os avisos.
5. **kWh de exibição:** se em outubro algum cliente viu no demonstrativo um kWh diferente do real, volte à competência, abra **Lançar ajuste (exceção do mês) em Energia G1+G2**, tipo **kWh de exibição**, o cliente, o kWh e a justificativa. Calcule de novo.

**Resultado esperado:**

- os valores ficam gravados na hora, sem pedido de aprovação;
- o cálculo mostra o valor de cada cliente; anote-os na tabela do T13;
- com o kWh de exibição, o R$ do cliente não muda.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T07 — Energia G3 de outubro de 2026

**Objetivo:** lançar os dois passos do G3 e calcular.

**Antes:** T03 (relógios e categorias do G3) e T05.

**Passos:**

1. Na competência, clique em **Abrir Energia G3 do mês**.
2. **Passo 1 (consumo):** lance e grave **Leituras dos relógios**, **Consumos e CM % da planilha** e **Câmaras** (kWh por câmara).
3. **Passo 2 (valores):** lance e grave **Campos do mês** (Mercado Livre, VUC, manutenção designada), **Espelho da fatura ENEL** e **Custos do mês**. Na manutenção designada, o botão **Copiar do mês anterior** só preenche: confira e grave.
4. Clique em **Calcular**.
5. Na seção de cálculo, confira os **Relógios** e o **Resumo**: o total da fatura (A), o que vai aos relógios e divisões (B) e o que sobra para o rateio (C = A − B).
6. Confira que a manutenção designada foi somada ao total do cliente que paga a manutenção.
7. **Exceção do mês:** se em outubro houve ajuste no G3, volte à competência, abra **Lançar ajuste (exceção do mês) em Energia G3**, tipo **Valor (R$)** ou **kWh de exibição**, com a justificativa, e calcule de novo.

**Resultado esperado:**

- o cálculo mostra a tarifa, o custo total, o valor de cada cliente e os avisos (por exemplo, soma do CM % diferente de 100%);
- C = A − B fecha;
- o ajuste aparece em **Ajustes** da competência, com a justificativa.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T08 — ABL de outubro de 2026

**Objetivo:** lançar os serviços do ABL, ver os comunicados e abrir o e-mail.

**Antes:** T02 (áreas e contatos) e T05.

**Passos:**

1. Na competência, clique em **Abrir ABL do mês** e em **Novo lançamento**.
2. Preencha o número OPS, a descrição, a data e o valor do serviço, como no SIGA.
3. Confira a **Taxa adm. (%)** (vem do parâmetro e pode mudar a cada lançamento).
4. Escolha os **grupos** que participam e confira os **participantes** (vacância e "Outros" vêm desmarcados). Desmarque quem fica fora.
5. Se um cliente paga um valor combinado ou tem NF diferente, use **Exceção de pagamento ou NF diferente**, com a justificativa.
6. Clique em **Lançar** e confira a participação e o valor de cada cliente.
7. Repita para os outros serviços de outubro.
8. Abra **Comunicados** e confira o texto de um cliente.
9. Clique em **Abrir no e-mail**: o seu programa de e-mail abre com os contatos no "Para", o assunto e o comunicado. **Não envie**: feche sem enviar. Se o comunicado for longo, o e-mail abre só com o assunto: use **Copiar comunicado** e cole no corpo.

**Resultado esperado:**

- cada lançamento mostra o valor de cada cliente, com a taxa de administração e o imposto;
- o e-mail abre com os contatos certos;
- os valores batem com o SIGA (anote no T13).

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T09 — Gerador G3 de outubro de 2026

**Objetivo:** lançar o diesel e as ocorrências e calcular.

**Antes:** T05.

**Passos:**

1. Na competência, clique em **Abrir Gerador do mês**.
2. Em **Preço do diesel do mês**, digite o preço médio (R$/L) de outubro e clique em **Gravar preço do diesel**.
3. Em **Ocorrências**, clique em **Adicionar ocorrência** e lance a data e hora da **queda** e do **retorno**. Mais de 72 horas pede a marca **Confirmo a duração**.
4. Numa ocorrência que se repete toda semana (por exemplo, o teste do gerador), clique em **+ Repetir semanal**. Confira as semanas criadas e tire as que não aconteceram.
5. Clique em **Gravar ocorrências** e em **Calcular**.

**Resultado esperado:**

- o diesel e as ocorrências valem na hora, sem pedido;
- o repetir semanal cria as semanas seguintes só dentro de outubro, com a mesma hora e duração;
- o cálculo mostra o valor de cada cliente (anote no T13).

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T10 — Lixo orgânico de outubro de 2026

**Objetivo:** lançar os valores e as pesagens do lixo e calcular.

**Antes:** T03 (cliente dividido e contrato fixo) e T05.

**Passos:**

1. Na competência, clique em **Abrir Lixo orgânico do mês**.
2. Lance os valores do mês: lixo G1/G2, lixo G3 e, se foi pago em outubro, o **CADRI — taxa anual da prefeitura (R$)**. Grave.
3. Em **Pesagens do mês (kg)**, digite a pesagem de cada parte e clique em **Gravar pesagens**. Confira que ao lado de "cliente dividido G2/G3" e "cliente com contrato fixo" aparece o cliente certo.
4. Clique em **Calcular**.

**Resultado esperado:**

- os valores e as pesagens valem na hora, sem pedido;
- o cliente do contrato fixo paga o valor do contrato; o cálculo mostra o valor de cada cliente (anote no T13).

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T11 — Conferir no painel e fechar

**Objetivo:** conferir os 5 rateios e fechar outubro.

**Antes:** T06 a T10 calculados.

**Passos:**

1. Na competência, clique em **Painel de conferência** e veja a luz de cada rateio.
2. Se houver luz **vermelha**, leia o motivo, corrija no rateio e calcule de novo.
3. Leia os alertas **amarelos** (não impedem o fechamento).
4. **Antes de fechar, faça o T13** (a comparação com o SIGA): depois do fechamento, o mês não muda mais.
5. Em cada rateio, clique em **Enviar para conferência**. Para corrigir algo, **Voltar para lançamento**.
6. Clique em **Pedir fechamento**.
7. Em **Aprovações › Para eu decidir**, abra o pedido, confira o resumo e clique em **Aprovar**.

**Resultado esperado:**

- sem luz vermelha, o pedido de fechamento é aceito;
- se alguma entrada mudou depois do cálculo, o Pulso pede para calcular de novo antes de fechar;
- aprovado, cada rateio fica **Fechado**, e o painel mostra "Fechado".

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T12 — Emitir os demonstrativos e o Excel interno

**Objetivo:** emitir o PDF de cada cliente e baixar o Excel.

**Antes:** T11 aprovado.

**Passos:**

1. Na competência, clique em **Demonstrativos**.
2. Em **Prévias (sem número)**, abra o PDF de dois ou três clientes e confira.
3. Clique em **Pedir a emissão** e aprove o pedido em **Aprovações › Para eu decidir**.
4. Em **Documentos emitidos**, baixe o PDF de dois clientes do mesmo rateio.
5. Compare os dois PDFs: cada um mostra o próprio cliente pelo nome e os outros como A, B, C…
6. Clique em **Baixar o Excel interno** e abra a planilha.

**Resultado esperado:**

- cada PDF tem número no formato RA-AAAA-NNNNNN (por exemplo, RA-2026-000001), sem repetir;
- as letras dos outros clientes não seguem a ordem do cadastro (são sorteadas a cada emissão);
- o Excel interno tem todos os clientes do rateio (é só para uso interno).

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T13 — Teste paralelo: outubro de 2026, Pulso × SIGA

**Objetivo:** provar que o Pulso calcula igual ao SIGA, cliente a cliente, centavo a centavo. **É o teste mais importante.**

**Antes:** T06 a T10 calculados. Faça este teste **antes de fechar** (T11), para poder corrigir um lançamento se precisar.

**Passos:**

1. Para cada rateio, abra o cálculo de outubro no Pulso e o demonstrativo (ou o cálculo) de outubro no SIGA.
2. Preencha a tabela do rateio: o cliente, o valor do SIGA, o valor do Pulso e a diferença (Pulso menos SIGA).
3. Marque **OK?** quando a diferença for zero.
4. Se houver diferença, confira primeiro se o lançamento foi digitado igual ao SIGA. Se foi, anote o cliente e a diferença e avise (Parte 5).

**Resultado esperado:** diferença **zero** em todos os clientes dos 5 rateios. Uma diferença de 1 centavo também deve ser avisada.

**Energia G1+G2**

| Rateio | Cliente | Valor SIGA (R$) | Valor Pulso (R$) | Diferença (R$) | OK? |
|---|---|---|---|---|---|
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 |  |  |  |  | ☐ |
| G1+G2 | Total |  |  |  | ☐ |

**Energia G3**

| Rateio | Cliente | Valor SIGA (R$) | Valor Pulso (R$) | Diferença (R$) | OK? |
|---|---|---|---|---|---|
| G3 |  |  |  |  | ☐ |
| G3 |  |  |  |  | ☐ |
| G3 |  |  |  |  | ☐ |
| G3 |  |  |  |  | ☐ |
| G3 |  |  |  |  | ☐ |
| G3 |  |  |  |  | ☐ |
| G3 |  |  |  |  | ☐ |
| G3 |  |  |  |  | ☐ |
| G3 | Total |  |  |  | ☐ |

**ABL (some os lançamentos do mês de cada cliente)**

| Rateio | Cliente | Valor SIGA (R$) | Valor Pulso (R$) | Diferença (R$) | OK? |
|---|---|---|---|---|---|
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL |  |  |  |  | ☐ |
| ABL | Total |  |  |  | ☐ |

**Gerador G3**

| Rateio | Cliente | Valor SIGA (R$) | Valor Pulso (R$) | Diferença (R$) | OK? |
|---|---|---|---|---|---|
| Gerador |  |  |  |  | ☐ |
| Gerador |  |  |  |  | ☐ |
| Gerador |  |  |  |  | ☐ |
| Gerador |  |  |  |  | ☐ |
| Gerador |  |  |  |  | ☐ |
| Gerador |  |  |  |  | ☐ |
| Gerador | Total |  |  |  | ☐ |

**Lixo orgânico**

| Rateio | Cliente | Valor SIGA (R$) | Valor Pulso (R$) | Diferença (R$) | OK? |
|---|---|---|---|---|---|
| Lixo |  |  |  |  | ☐ |
| Lixo |  |  |  |  | ☐ |
| Lixo |  |  |  |  | ☐ |
| Lixo |  |  |  |  | ☐ |
| Lixo |  |  |  |  | ☐ |
| Lixo |  |  |  |  | ☐ |
| Lixo | Total |  |  |  | ☐ |

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T14 — Errou depois de fechar: ajuste no mês seguinte

**Objetivo:** corrigir um valor de um mês fechado sem reabrir o mês.

**Antes:** T11 (outubro fechado).

**Passos:**

1. Em **Competências**, abra **novembro de 2026** (**Abrir mês**).
2. No novembro, abra **Lançar ajuste (exceção do mês)** num rateio (por exemplo, Lixo orgânico).
3. Escolha o tipo **Valor (R$)**, um cliente, o valor (negativo é crédito) e a justificativa "Teste: correção de outubro".
4. Em **Corrige o mês (fechado)**, escolha outubro de 2026 e clique em **Lançar ajuste**.
5. Volte a outubro e confira que nada mudou nele.

**Resultado esperado:**

- o ajuste aparece em **Ajustes** do novembro, com o mês que ele corrige (outubro de 2026) e a justificativa;
- outubro continua fechado, com os mesmos valores e demonstrativos;
- o ajuste entra no cálculo do cliente em novembro.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T15 — Trilha de auditoria: quem fez o quê

**Objetivo:** achar quem fez uma mudança e quando.

**Antes:** T03 (uma mudança de cliente aprovada).

**Passos:**

1. Em **Clientes**, abra o cliente que você mudou no T03.
2. Desça até **Histórico de alterações**.
3. Em **Aprovações › Minhas solicitações**, abra o pedido dessa mudança e veja **Decisões**.
4. Em **Parâmetros**, abra o parâmetro que você mudou no T04 e veja **Vigências**.

**Resultado esperado:**

- o histórico mostra quem mudou, quando e o "de → para" de cada campo;
- o pedido mostra quem pediu, quem aprovou e quando, com a marca "aprovação pelo próprio solicitante";
- o parâmetro mostra cada vigência com o mês de início.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T16 — Aprovações: Minhas solicitações e reprovar um pedido

**Objetivo:** acompanhar os pedidos e reprovar um pedido de teste.

**Antes:** nenhum.

**Passos:**

1. Em **Grupos**, clique em **Novo grupo**, código TESTE e nome "Grupo de teste (reprovar)", e envie para aprovação.
2. Em **Aprovações › Minhas solicitações**, confira que o pedido aparece como pendente.
3. Em **Para eu decidir**, abra o pedido e clique em **Reprovar**.
4. Tente reprovar sem motivo; depois escreva o motivo "Teste de reprovação" e confirme.
5. Volte a **Minhas solicitações** e abra o pedido.
6. Em **Grupos**, confira que o grupo TESTE não foi criado.

**Resultado esperado:**

- sem motivo, o Pulso não deixa reprovar;
- o pedido aparece como **reprovado**, com o motivo;
- nada foi alterado: o grupo não existe.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T17 — Comunicado "Serviço programado"

**Objetivo:** mandar o aviso prévio de um serviço que ainda vai acontecer.

**Antes:** ABL de outubro aberto e um modelo do tipo **Serviço programado** cadastrado (Cadastros do ABL › Modelo do comunicado › Novo modelo › Tipo).

**Passos:**

1. No ABL do mês, abra **Novo lançamento**, preencha e escolha **Comunicado: Serviço programado**.
2. Lance e abra **Comunicados** do lançamento.
3. Clique em **Abrir no e-mail**.

**Resultado esperado:**

- o texto é o do modelo do aviso prévio, com o mês por extenso no lugar de {{mesAno}} (ex.: outubro/2026);
- o assunto do e-mail começa com **COMUNICADO PRÉVIO**.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T18 — Alterar um lançamento do ABL com a prévia

**Objetivo:** mudar o valor de um lançamento e ver o recálculo antes de enviar.

**Antes:** um lançamento do T08 ou do T17.

**Passos:**

1. No lançamento, abra **Alterar lançamento**.
2. Mude o valor total e clique em **Recalcular m² (ABL atual)**.
3. Clique em **Aplicar TX_ADM padrão** e recalcule.
4. Escreva a justificativa e envie para aprovação; aprove em **Aprovações**.
5. Volte ao ABL do mês e abra **Histórico de alterações** do lançamento.

**Resultado esperado:**

- a prévia mostra o % e o valor de cada cliente, a diferença para o cobrado hoje e o "a cobrar desde o lançamento original", e nada é gravado antes do envio;
- depois da aprovação, o cartão mostra **Alterado após o lançamento** e o valor **a cobrar**;
- o histórico mostra quem pediu, quem aprovou e o "de → para".

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T19 — Setor Geral automático

**Objetivo:** ver o Setor Geral como soma dos grupos.

**Antes:** os parâmetros **Setor Geral automático: código do grupo calculado** e **códigos dos grupos somados** com vigência em outubro (Parâmetros › ABL).

**Passos:**

1. No ABL do mês, abra **Novo lançamento** e marque o grupo do Setor Geral.
2. Confira a área de cada cliente e o aviso no alto da lista.
3. Em Cadastros do ABL, tente cadastrar uma área em m² no grupo do Setor Geral.

**Resultado esperado:**

- a área de cada cliente é a soma das áreas dele nos grupos somados, marcada como "soma, só leitura";
- se havia área digitada no Setor Geral que não bate com a soma, aparece o aviso (e o ALERTA no painel de conferência);
- o cadastro recusa m² digitado no Setor Geral.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T20 — Unir um cliente duplicado

**Objetivo:** juntar dois cadastros do mesmo cliente que a carga deixou separados.

**Antes:** um cliente que aparece duas vezes em Clientes (ex.: o nome antigo e o renomeado).

**Passos:**

1. Em **Carga do SIGA**, abra **Unir clientes duplicados**.
2. Escolha o cliente que fica e o duplicado, e clique em **Ver a prévia**.
3. Envie para aprovação e aprove.
4. Em **Clientes**, abra os dois.

**Resultado esperado:**

- a prévia diz o que muda de dono (nomes das planilhas, códigos, áreas do ABL…) e o que impede, se houver;
- depois de aprovado, o duplicado fica **inativo** e o que era dele está no cliente que fica;
- pedir de novo diz "Já unido".

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

## T21 — Marca da versão e Relatório de Conferência

**Objetivo:** conferir a marca da versão e a coluna nova do Excel do ABL.

**Antes:** o T12 feito.

**Passos:**

1. Abra um PDF de demonstrativo e olhe o canto inferior direito; veja as propriedades do arquivo.
2. Abra o Excel interno do ABL.

**Resultado esperado:**

- no PDF, uma marca pequena e cinza-clara com "P" e a versão, também nas palavras-chave das propriedades;
- no Excel, a marca nas propriedades e no rodapé de impressão;
- no Relatório de Conferência do ABL, as colunas Valor inicial, Valor final e **TX_ADM + Imposto embutidos** (final − inicial), com SUBTOTAL de cada OPS e TOTAL GERAL.

| Resultado | Observação |
|---|---|
| ☐ OK   ☐ Problema |  |

# PARTE 4 — PERGUNTAS PARA VOCÊ

Nenhuma impede os testes. Escreva a resposta embaixo de cada uma.

**1. Variação máxima da conferência.** Que valor usar em "variação máxima por cliente antes do alerta" (o plano prevê 20%)?

Resposta:

**2. CADRI.** A taxa anual é lançada no mês em que é paga (como o Pulso faz hoje) ou dividida todo mês?

Resposta:

**3. Excedente do contrato do lixo.** O "50% / 50%" do seu desenho já inclui os 5% do bloco G1/G2 (o que dá 47,5% ao bloco e 52,5% ao cliente dividido, como no SIGA)?

Resposta:

**4. CM % pela "regra".** É a mesma do Pulso (ALVO %, ajuste entre o cliente que cede e o que recebe, câmaras pelo prefixo)?

Resposta:

**5. Arquivos de exemplo para a importação.** Mande um exemplo de cada: G3 "Relat. Rateio Financeiro" e "Análise Energia Elétrica", e o arquivo de kWh do G1+G2. Pode ser com dados reais: o exemplo fica só com a TI.

Resposta:

**6. Caminhão, controle de pragas e gerador.** O caminhão e o controle de pragas (lixo) e os fatores do gerador (consumo L/h, geração kW, manutenção e depreciação por kW) mudam todo mês? Se sim, viram lançamento do mês, como o diesel e as pesagens.

Resposta:

**Perguntas do teste de 12/12 e das versões do SIGA:** estão na lista separada (Yusen nos dois grupos, Xodó, Yusen Extra, Setor Geral, pesagens em kg, NF por lançamento, ajuste do mês, texto do aviso prévio, arquivos das versões novas e CV). O Bruno manda a lista.

**7. Aba Contas.** Para fazer a aba que você pediu, mande 2 ou 3 exemplos das contas que você faz hoje fora do SIGA (a planilha, o papel ou a foto da conta). Diga também de onde vem cada número e para onde vai o resultado (vira cobrança ou fica só de controle?).

Resposta:

# PARTE 5 — COMO REPORTAR UM PROBLEMA

**Onde:** no canal do Teams **PULSO - SISTEMA FACILITIES E RATEIO**.

**O que mandar:**

- o **número do teste** (por exemplo, T07) e o passo;
- a **tela** em que estava (o título no alto da página);
- **o que você fez** (o botão, o valor digitado);
- **o que você esperava** e **o que aconteceu**;
- um **print da tela**, sem senha à mostra.

**Exemplo:** "T13, Energia G3: o cliente X deu R$ 1.234,56 no SIGA e R$ 1.234,57 no Pulso. Lancei os mesmos valores do SIGA. Print em anexo."

**Nunca mande a sua senha**, nem no Teams nem por e-mail. Se esquecer a senha, peça uma nova ao Bruno.

# Nota sobre a versão

Este guia descreve a versão com as correções do seu teste de 12/12 e as versões v39.46 a v39.51 do SIGA (dezembro de 2026). Antes dela, a homologação tinha a checkpoint-e9.5-approved, instalada em 23/11/2026. Em 08/12/2026, a homologação foi para um servidor próprio, no endereço https://pulso.gruposerbom.com.br, com os mesmos dados e a mesma versão. A faixa laranja no alto da tela mostra a versão instalada.
