# Pulso — Guia do Pedro

Guia para testar o Pulso na homologação, versão `checkpoint-e9.3-approved` (instalada na homologação em 19/11/2026). O Pulso substitui o SIGA nos rateios do Centro Logístico VSA Anhanguera: energia G1+G2, energia G3, área (ABL), gerador G3 e lixo orgânico.

**Os prints deste guia são de um ambiente de teste, com dados inventados** (clientes CLI-01, CLI-02…, usuários de exemplo). Na
homologação você vai ver os seus clientes e o seu nome.

Dúvidas ou algo estranho: fale com o Bruno (TI).

## 1. Primeiro acesso

1. Abra o **Microsoft Edge** ou o **Google Chrome** e digite o endereço: **https://10.100.2.52:8543**
2. Vai aparecer um aviso de que a conexão não é particular (ou "não é segura"). É esperado: o certificado ainda é provisório,
   até a TI fornecer o da empresa. Clique em **Avançado** e depois em **Continuar para 10.100.2.52 (não seguro)**.
3. Confira a faixa laranja no alto: **HOMOLOGAÇÃO — ambiente de teste**, com a versão.
4. Em **Usuário**, digite o seu e-mail corporativo. Em **Senha**, a senha provisória que o Bruno passou.
5. Clique em **Acessar**.

![Tela de entrada, com a faixa da homologação](guia-do-pedro/01-login.png)

6. O sistema pede para **trocar a senha** antes de qualquer outra coisa. A senha nova precisa ter pelo menos 12 caracteres,
   com letra maiúscula, letra minúscula, número e símbolo (ex.: `!`, `#`, `-`).
7. Pronto: você entra na tela inicial.

**A senha provisória vale 24 horas.** Se passar do prazo, peça uma nova ao Bruno.

Se o endereço não abrir: confira se você está na rede da empresa (não na VPN de casa) e avise o Bruno.

![Trocar a senha](guia-do-pedro/03-trocar-senha.png)

## 2. O que você pode fazer

Você tem dois perfis: **Operador** e **Diretoria**.

| Você pode | Você não pode |
|---|---|
| Lançar as contas e leituras de cada rateio, calcular e conferir | Aprovar pedidos de outras pessoas. **Na produção**, nem os seus: quem aprova é o **Aprovador** (o Jhony) |
| Pedir mudanças de cadastro (clientes, grupos, valores) | Criar usuários ou mudar perfis |
| Pedir o fechamento do mês e a emissão dos demonstrativos | Reabrir um mês fechado (não existe reabertura) |
| Lançar ajustes do mês, com justificativa | |
| Baixar os PDFs e o Excel interno; ver a trilha (quem fez o quê) | |

**Regra de ouro:** quase tudo o que muda um cadastro, um valor ou o estado de um mês vira um **pedido**. A mudança só vale
depois que **outra pessoa aprova**. Quem pede nunca aprova o próprio pedido.

> **Na homologação, a partir da E9.4.1 (23/11/2026):** você testa **sozinho**, e o Jhony só entra na produção. Por isso a
> **autoaprovação da homologação** está ligada: **você aprova os seus próprios pedidos**, em **Aprovações › Para eu
> decidir**. A tela avisa **"Aprovação pelo próprio solicitante (homologação)"**, e cada decisão sua fica marcada na trilha.
> Na produção isso não existe.

O menu à esquerda mostra só o que o seu perfil pode usar.

![Tela inicial e o menu](guia-do-pedro/02-inicio.png)

## 3. As telas do menu

### 3.1 Início

- **Para que serve:** a porta de entrada, com o atalho para as telas.
- **Quem pode:** todos.

### 3.2 Aprovações

- **Para que serve:** acompanhar os pedidos.
- **O que se faz nela:**
  - em **Minhas solicitações**, você vê cada pedido que fez e a situação: esperando, aprovado ou reprovado (com o motivo);
  - em **Para eu decidir**, o aprovador vê os pedidos que pode aprovar. **Na homologação** (E9.4.1), você também vê ali os
    seus próprios pedidos e decide cada etapa: abra o pedido, clique em **Aprovar** (ou **Reprovar**, com o motivo), uma
    etapa por vez. Com a autoaprovação ligada, o aviso "Você não aprova pedidos" (abaixo) dá lugar ao aviso da autoaprovação.
  - **A partir da E9.2:** quem não aprova (o seu caso) abre **Aprovações** e cai direto em **Minhas solicitações**, com o
    aviso "Você não aprova pedidos". Se a lista não carregar, aparece uma mensagem com **Tentar novamente** (antes, ficava em
    "Carregando…").
- **Passo a passo:**
  1. Abra **Aprovações › Minhas solicitações**.
  2. Clique num pedido para ver o "de → para" (o que muda).
  3. Se foi reprovado, leia o motivo, corrija e peça de novo.
- **Precisa de aprovação:** é aqui que as aprovações acontecem.

![Minhas solicitações](guia-do-pedro/16-minhas-solicitacoes.png)

Do lado do aprovador, o mesmo pedido aparece em **Para eu decidir**, com **Aprovar** e **Reprovar**:

![A tela do aprovador](guia-do-pedro/23-aprovacoes-aprovador.png)

### 3.3 Clientes

- **Para que serve:** o cadastro de cada cliente.
- **O que fica lá:**
  - o grupo (G1, G2, G3, grupos do ABL);
  - se emite NF e o % de imposto;
  - os códigos (UC, CV);
  - os contatos, com nome e e-mail (usados no comunicado do ABL);
  - os nomes que aparecem nas planilhas.
- **Passo a passo:**
  1. Para um cliente novo: **Novo cliente**, preencha e clique em **Enviar para aprovação**.
  2. Para mudar um cliente: abra o cliente, **Editar**, mude e envie.
  3. Cada mudança vale **a partir de um mês** (vigência).
- **Quem pode:** você pede; o aprovador aprova.
- **Precisa de aprovação:** sim, toda mudança.

![Clientes](guia-do-pedro/17-clientes.png)

### 3.4 Grupos

- **Para que serve:** os grupos de clientes (G1, G2, G3 e os do ABL).
- **Passo a passo:** **Novo grupo** (código e nome) e **Enviar para aprovação**.
- **Precisa de aprovação:** sim.

![Grupos](guia-do-pedro/18-grupos.png)

### 3.5 Parâmetros

- **Para que serve:** os valores de cada rateio que mudam de tempos em tempos. Exemplos:
  - tarifas e fatores;
  - taxa de administração;
  - preço do diesel;
  - as divisões entre clientes (ex.: quem divide o gerador e com que %);
  - a variação máxima da conferência.
- **A partir da E9.5:** os parâmetros aparecem numa **tabela por rateio**, com o valor vigente no mês e o mês de início.
  Para achar um parâmetro, use o filtro **Rateio** e a **busca**.
- **Vários valores de uma vez:** use a **edição em lote** (seção 3.5.1).
- **Passo a passo (um parâmetro, uma tabela de divisão ou um valor por cliente):**
  1. Abra o parâmetro (clique no nome).
  2. **Nova vigência:** o mês em que o valor passa a valer, o valor e a justificativa.
  3. **Enviar para aprovação.** O valor antigo continua valendo para os meses anteriores.
- **Precisa de aprovação:** sim. Uma vigência não pode começar num mês já fechado.

![Parâmetros: uma tabela por rateio, com o valor vigente e o início](guia-do-pedro/19-parametros.png)

#### 3.5.1 Editar vários valores de uma vez (edição em lote, a partir da E9.5)

- **Para que serve:** mudar vários parâmetros num **pedido só**, por exemplo no reajuste anual. Antes, cada um era um pedido.
- **Passo a passo:**
  1. Em **Parâmetros**, clique em **Editar em lote**. Aparece a coluna **Novo valor**, já preenchida com o valor atual.
  2. Escolha o mês em **A partir de**: o primeiro mês em que os valores novos valem.
  3. Escreva a **justificativa**. Ela vale para todas as mudanças.
  4. Mude os valores que quiser na coluna **Novo valor**. Use o filtro **Rateio** e a **busca** para achar cada um; filtrar
     não apaga o que você digitou.
  5. Clique em **Revisar e enviar (um pedido)**. A janela mostra o **"de → para"** de cada mudança. O "de" é a última
     vigência do parâmetro, a mesma que o aprovador vai ver.
  6. Clique em **Enviar para aprovação**. Você vai para **Aprovações › Minhas solicitações**, com o pedido "Parâmetros em
     lote: N alterações".
  7. **Na homologação, você mesmo aprova:** **Aprovações › Para eu decidir** › abra o pedido › **Aprovar**. Na produção,
     quem aprova é o Jhony.
- **Se algo estiver errado:**
  - **valor fora do formato ou da faixa:** a linha fica marcada com o motivo, e nada é enviado;
  - **mês que não cabe** (por exemplo, antes de um mês fechado): o campo **A partir de** fica marcado.
- **Bom saber:**
  - **Ficam fora do lote** e são feitos na tela de cada parâmetro: as **tabelas de divisão** (são um conjunto) e os
    **valores por cliente**. Na coluna desses aparece **Na tela do parâmetro**.
  - **Mês da lista travado:** enquanto você edita, não dá para trocar o mês, para não perder o que foi digitado. Para
    trocar, envie ou clique em **Cancelar a edição**.
  - **Um lote pendente por vez.** Um parâmetro que está num lote pendente não recebe outro pedido até a decisão, e
    vice-versa.
  - **Mesmo número escrito de outro jeito** (ex.: "12,50" no lugar de "12,5") conta como mudança. Confira o "de → para"
    antes de enviar.
  - **Depois de aprovado,** cada valor vale a partir do mês escolhido, e a trilha de cada parâmetro mostra o pedido.

![Edição em lote: o mês, a justificativa e a coluna Novo valor](guia-do-pedro/24-parametros-lote.png)

![A revisão do "de → para" antes de enviar](guia-do-pedro/25-parametros-lote-revisao.png)

### 3.6 Competências

- **Para que serve:** o mês do rateio. É a tela principal do trabalho do mês.
- **O que se faz nela:**
  - abrir o mês;
  - entrar em cada rateio;
  - lançar ajustes;
  - enviar para conferência;
  - pedir o fechamento.
- **Estados de cada rateio:** cada um anda sozinho: **Aberto → Em conferência → Fechado**.
- **Passo a passo:** veja a seção 4, "Como fechar um mês".
- **Precisa de aprovação:** o fechamento, sim. O resto (lançar, calcular, ajustar), não: a revisão é o próprio fechamento.

![Lista das competências](guia-do-pedro/04-competencias.png)

![Um mês aberto: os 5 rateios, cada um com o seu estado](guia-do-pedro/05-competencia-aberta.png)

### 3.7 Cadastros do G3

- **Para que serve:** a estrutura do G3, que muda pouco:
  - as linhas do espelho da fatura ENEL;
  - as categorias de custo;
  - os relógios internos.
- **Precisa de aprovação:** sim.

![Cadastros do G3](guia-do-pedro/20-cadastros-g3.png)

### 3.8 Cadastros do G1+G2

- **Para que serve:** as categorias de custo do G1+G2 (ENEL, SPOT, encargos etc.).
- **Precisa de aprovação:** sim.

![Cadastros do G1+G2](guia-do-pedro/21-cadastros-g1g2.png)

### 3.9 Cadastros do ABL

- **Para que serve:**
  - a área (m² ABL) de cada cliente em cada grupo, ou o % fixo no lugar da área;
  - o **modelo do comunicado**, o texto do e-mail aos clientes, com os campos trocados pelos valores de cada um.
- **Precisa de aprovação:** sim.

![Cadastros do ABL](guia-do-pedro/22-cadastros-abl.png)

### 3.10 Trocar senha

- **Para que serve:** trocar a sua senha quando quiser. O sistema também pede a troca a cada 90 dias.

### 3.11 Carga do SIGA (a partir da E9.4; uma vez, no dia 24)

- **Para que serve:** trazer do SIGA, de uma vez, os clientes, os grupos, as áreas do ABL, a regra fiscal (NF e % de imposto),
  os contatos e os parâmetros, num **pedido de aprovação só**.
- **Passo a passo:**
  1. No SIGA, clique em **backup** na Home. O arquivo `SIGA-backup-….json` fica no seu computador.
  2. No Pulso, abra **Carga do SIGA**, escolha o arquivo e o **mês inicial** (o primeiro mês que o Pulso vai calcular).
  3. Clique em **Ver a prévia**. Cada nome do SIGA aparece com o cliente do Pulso a que vai.
     - Nomes iguais sem acento e sem maiúscula já vão para o mesmo cliente.
     - Para juntar dois nomes diferentes do mesmo cliente (ex.: um nome antigo), escreva o mesmo cliente nos dois e clique em
       **Ver a prévia** de novo.
  4. Confira o que entra e o que **não entra** (a lista aparece no fim).
     - **Não entram:** CNPJ e razão social, o cliente dividido e o do contrato fixo do lixo, as pesagens, os relógios e as
       categorias do G3.
     - Se aparecer um erro, ele diz o que corrigir.
  5. Clique em **Enviar para aprovação (um pedido)**.
  6. **Na homologação, você mesmo aprova:** **Aprovações › Para eu decidir** › abra o pedido › **Aprovar** duas vezes (uma
     para o cadastro e outra para os parâmetros). Na produção, quem aprova é o Jhony.
- **Do seu computador**, só saem os dados dos rateios. Fotos e o resto do backup ficam com você.

## 4. Como fechar um mês

A ordem segue o seu fluxo de processo (G1+G2, G3 passos 1 e 2, ABL, gerador, lixo).

### 4.1 Antes de tudo: abrir o mês

1. Em **Competências**, clique em **Abrir mês**. Os meses abrem em ordem.
2. O mês aparece com os 5 rateios em **Aberto**.

**Números:** escreva como no Brasil, com vírgula nos centavos: `1.234,56`. Um número como `12.504` é ambíguo (doze mil e
quinhentos e quatro, ou doze vírgula quinhentos e quatro?). O sistema **recusa** e avisa "Valor ambíguo". Escreva `12504`, ou
`12.504,00` para o milhar, ou `12,504` para o decimal.

### 4.2 Energia G1+G2

1. No mês, clique em **Abrir Energia G1+G2 do mês**.
2. **Custos do mês:** o valor de cada categoria (ENEL, SPOT etc.) e clique em **Gravar**.
   - Na **manutenção**, lance o **valor total do serviço** e confira a **Manutenção G1/G2 (%)**: já vem 15%, vai de 0 a 25%, e
     um % diferente de 15% pede justificativa.
3. **Consumos (kWh):** o kWh de cada cliente e **Gravar**.
4. Clique em **Calcular**. Confira quanto cada cliente paga e os avisos.
5. **kWh só de exibição** (quando o cliente deve ver no demonstrativo um kWh diferente do real): na competência, em **Lançar
   ajuste (exceção do mês) em Energia G1+G2**, escolha o tipo **kWh de exibição**, o valor e a justificativa. O R$ e o % continuam pelo kWh
   real. Calcule de novo.

![Lançamentos do G1+G2](guia-do-pedro/07-g1g2-mes.png)

### 4.3 Energia G3, passo 1: consumo (kWh)

1. No mês, clique em **Abrir Energia G3 do mês**.
2. Lance e grave cada parte:
   - **Leituras dos relógios**;
   - **Consumos e CM % da planilha**;
   - **Câmaras** (kWh por câmara, SEM 1 a 5).
3. **kWh só de exibição no G3 (novo nesta versão):** como no G1+G2, pelo **Lançar ajuste (exceção do mês) em Energia G3**, tipo **kWh de
   exibição**. Muda só o "Consumo total (kWh)" que o cliente vê no demonstrativo; o R$ e o % seguem o real. Se houver mais de
   um para o mesmo cliente no mês, vale o primeiro lançado (como no SIGA).

![Lançamentos do G3](guia-do-pedro/08-g3-mes.png)

### 4.4 Energia G3, passo 2: valores (R$)

1. Na mesma tela do G3, lance e grave:
   - **Campos do mês** (Mercado Livre, VUC, manutenção designada);
   - **Espelho da fatura ENEL**;
   - **Custos do mês**.
2. A manutenção designada tem **Copiar do mês anterior**. Esse botão só preenche: você confere e grava.
3. Clique em **Calcular**. O resultado mostra a tarifa, o custo total, o valor de cada cliente e os avisos (ex.: soma do CM %
   diferente de 100%).

![Cálculo do G3](guia-do-pedro/09-g3-calculo.png)

### 4.5 ABL (rateio por área)

1. No mês, clique em **Abrir ABL do mês** e em **Novo lançamento**.
2. Preencha:
   - número OPS, descrição, data e valor do serviço;
   - os **grupos** que participam;
   - os **participantes**: vacância e "Outros" vêm desmarcados.
3. **Exceção de pagamento** (um cliente paga um valor combinado) e **NF diferente** pedem justificativa.
4. Clique em **Lançar**. O sistema calcula a participação e o valor de cada cliente, com a taxa de administração e o imposto.
5. Abra **Comunicados**: o texto de cada cliente, pronto.
6. **Abrir no e-mail (novo nesta versão):** abre o seu programa de e-mail com os contatos do cliente no "Para", o assunto e o
   comunicado.
   - Anexe o PDF à mão e envie. O Pulso não envia e-mail sozinho.
   - Comunicado longo: o e-mail abre só com o assunto. Clique em **Copiar comunicado** e cole no corpo (Ctrl+V).
7. **Alterar** um lançamento vai para aprovação, com justificativa. **Excluir** pede o motivo.

![Lançamentos e comunicados do ABL](guia-do-pedro/10-abl-mes.png)

![Novo lançamento do ABL](guia-do-pedro/11-abl-novo-lancamento.png)

### 4.6 Gerador G3

1. No mês, clique em **Abrir Gerador do mês**.
2. **Preço do diesel do mês (E9.3):** em **Preço do diesel do mês**, digite o preço médio (R$/L) e clique em **Gravar preço
   do diesel**. Vale na hora, **sem aprovação**. Vazio = o valor do parâmetro (Parâmetros), como antes.
3. Em **Ocorrências**, clique em **Adicionar ocorrência**: data e hora da **queda** e do **retorno**. Mais de 72 horas pede a
   marca **Confirmo a duração**.
4. **+ Repetir semanal:** numa ocorrência que se repete toda semana (ex.: teste do gerador), clique em
   **+ Repetir semanal**. O sistema acrescenta as próximas semanas, com a mesma hora e duração, **só dentro do mês**. Confira,
   tire o que não aconteceu e clique em **Gravar ocorrências**.
5. Clique em **Calcular**.

![Gerador do mês](guia-do-pedro/12-gerador-mes.png)

### 4.7 Lixo orgânico

1. No mês, clique em **Abrir Lixo orgânico do mês**.
2. Lance os **valores do mês** (lixo G1/G2, lixo G3, CADRI) e grave.
3. **Pesagens do mês (E9.3):** em **Pesagens do mês (kg)**, digite a pesagem de cada parte e clique em **Gravar pesagens**.
   Vale na hora, **sem aprovação**. Ao lado de "cliente dividido G2/G3" e "cliente com contrato fixo" aparece o cliente
   do cadastro que ocupa o papel. Vazio = o valor do parâmetro, como antes.
4. Clique em **Calcular**.

![Lixo do mês](guia-do-pedro/13-lixo-mes.png)

### 4.8 Conferir no painel

Na competência, clique em **Painel de conferência**. Cada rateio tem uma luz:

| Luz | Quer dizer |
|---|---|
| **Verde** (Tudo certo) | Pode seguir |
| **Amarela** (Alerta: confira) | Algo para olhar (igual ao mês anterior, variação grande, cliente com 0%). **Não impede** o fechamento |
| **Vermelha** (Erro) | Impede o fechamento (ex.: cálculo desatualizado, divisão que não soma 100%). Corrija e calcule de novo |
| **Fechado** | O mês já foi fechado e vale como ficou |

![Painel de conferência](guia-do-pedro/14-painel-conferencia.png)

### 4.9 Fechar

1. Na competência, em cada rateio, clique em **Enviar para conferência**. Para corrigir algo, **Voltar para lançamento**.
2. Clique em **Pedir fechamento**. O aprovador vê o resumo e aprova.
3. Mudou alguma entrada depois do cálculo? O sistema pede para **calcular de novo** antes de fechar.
4. No ABL sem lançamento no mês, o fechamento pede a confirmação "nenhum lançamento neste mês".

![Um mês fechado](guia-do-pedro/06-competencia-fechada.png)

### 4.10 Emitir os demonstrativos

1. Na competência, clique em **Demonstrativos**.
2. Em **Prévias (sem número)**, abra o PDF de alguns clientes e confira. A prévia não tem número e não fica guardada.
3. Clique em **Pedir a emissão**. Aprovado, cada cliente recebe o PDF com número (`RA-2026-000001`, …).
4. Baixe o PDF de cada cliente em **Documentos emitidos**.
5. **Baixar o Excel interno:** o rateio inteiro, com todos os clientes. **É só para uso interno:** não envie a cliente.
6. Erro de **texto** no documento (ex.: segunda via): **Reemitir**, com o motivo. Sai a versão nova com o **mesmo número e o
   mesmo valor** (ex.: `RA-2026-000012/v2`).

![Demonstrativos do mês](guia-do-pedro/15-demonstrativos.png)

### 4.11 Errou depois de fechar?

O mês fechado **não reabre**. O erro vira **ajuste no mês seguinte**:

1. Na competência seguinte, lance o ajuste no mesmo rateio: o cliente, o valor (negativo é crédito) e a justificativa.
2. Em **Corrige o mês (fechado)**, escolha o mês do erro.
3. Calcule, feche e emita o mês seguinte normalmente.

## 5. O que pede aprovação e o que é só lançar (E9.3, DA-81)

**Lançar o mês não passa por aprovação.** Na competência aberta, você lança e calcula na hora. A trava é o **fechamento**, que o
aprovador aprova vendo o cálculo.

| Só lançar (vale na hora, no mês aberto) | Pede aprovação (outra pessoa aprova) |
|---|---|
| Contas e faturas do mês, leituras, kWh, câmaras | Clientes, grupos, regra fiscal (NF e % de imposto) |
| Ocorrências do gerador e **preço do diesel do mês** | **Parâmetros** (regras com vigência: %, fatores, tabelas de divisão, contrato) |
| Valores do lixo (lixo G1/G2, G3, CADRI) e **pesagens do mês** | Cadastros do G3, do G1+G2 e do ABL (relógios, categorias, áreas) |
| Lançamentos do ABL (lançar e excluir) | **Fechar** cada rateio do mês |
| Ajustes do mês (exceção do mês), com justificativa | Emitir os demonstrativos |
| Calcular e conferir no painel | Alterar um lançamento do ABL já gravado |

**Na homologação**, você aprova os próprios pedidos (autoaprovação da E9.4.1). **Na produção**, quem aprova é o Jhony.

Em **Parâmetros**, ao lado de "cliente dividido G2/G3" e "cliente com contrato fixo", aparece o cliente do cadastro que
ocupa o papel naquele mês.

## 6. Onde fica (o que você perguntou em 18/11)

| No SIGA | No Pulso |
|---|---|
| **Exceção do mês no G3** (ajuste em R$ ou kWh só de exibição) | **Competências** › o mês › **Lançar ajuste (exceção do mês) em Energia G3**. Tipo **Valor (R$)** soma ou desconta no total do cliente; tipo **kWh de exibição** muda só o kWh que o cliente vê. Justificativa obrigatória; o aprovador vê todos os ajustes no fechamento. A partir da E9.2, a tela do G3 do mês tem o atalho para lá |
| **Exceção do mês no G1+G2** (kWh de exibição) | Mesmo lugar: **Lançar ajuste (exceção do mês) em Energia G1+G2**, tipo **kWh de exibição** (o R$ não muda) |
| **CADRI** (lixo) | **Competências** › o mês › **Abrir Lixo orgânico do mês** › campo **CADRI — taxa anual da prefeitura (R$)**, no mês em que é paga. Entra no pool ADM (caminhão + pragas + taxa adm. + CADRI) e fica fora da base da taxa adm., como no SIGA |
| **% de imposto / emite NF** (ABL) | No **cadastro do cliente**: **Clientes** › o cliente › **Editar** › **Fiscal (com vigência)** (emite NF e % de imposto). No ABL do mês, cada lançamento pode usar outra regra em **Exceção de pagamento ou NF diferente**, com justificativa. A partir da E9.2, o ABL do mês tem o atalho |
| **Relógio 6** (vestiário) | **Cadastros do G3** › **Relógios** › Relógio 6, com o destino **Tabela de divisão**; a tabela (cliente → %) fica em **Parâmetros** › **Energia G3** › tabela do vestiário. No SIGA, essa tabela divide o Relógio 6 entre **3** clientes; a tabela de **2** clientes é a das tomadas **VUC**, também em Parâmetros. Se você pensava numa terceira tabela, só para 2 clientes do Relógio 6, me mostre onde ela está (planilha ou SIGA) |
| **Importar planilha** (G3: "Relat. Rateio Financeiro" e "Análise Energia Elétrica"; G1+G2: JSON) | **Ainda não existe no Pulso.** Hoje os valores são digitados nas telas do mês. A importação está planejada para a próxima entrega e precisa de um **exemplo de cada planilha** (pergunta 5 abaixo) |

## 7. O que mudou em relação ao SIGA

| No SIGA | No Pulso |
|---|---|
| Uma pessoa mudava cadastro, valor e fechava o mês sozinha | **Dupla aprovação:** a mudança vira pedido e **outra pessoa aprova**. Quem pede nunca aprova. Tudo fica na trilha (quem, o quê, quando), que não se apaga |
| O mês podia ser reaberto e mexido | **Fechamento definitivo:** o mês fechado guarda uma "foto" (entradas, cadastro e cálculo) e **não reabre**. Correção é ajuste no mês seguinte, com a referência ao mês do erro |
| No demonstrativo, os outros clientes apareciam com letras fixas pela posição (dava para adivinhar quem era quem) | **Letras sorteadas:** cada demonstrativo mostra o próprio cliente pelo nome ("você") e os outros como A, B, C…, numa ordem **sorteada a cada emissão**. Só o registro interno guarda quem é cada letra |
| Um arquivo só, no computador | Um sistema na rede, com login próprio, senha forte e cópia de segurança cifrada toda noite |

## 8. Perguntas para você

Nenhuma impede o teste. A primeira libera um ajuste que está esperando a sua resposta.

1. **Variação máxima da conferência:** que valor usar em "variação máxima" (o plano prevê 20%)? E os outros valores de
   Parâmetros: na homologação, a tabela de parâmetros ainda está vazia.
2. **CADRI:** a taxa anual é lançada no mês em que é paga (como o Pulso faz hoje) ou dividida todo mês?
3. **Excedente do contrato do lixo:** o "50% / 50%" do seu desenho já inclui os 5% do bloco G1/G2 (o que dá 47,5% ao bloco e
   52,5% ao cliente dividido, como no SIGA)?
4. **CM % pela "regra":** é a mesma do Pulso (ALVO %, ajuste entre o cliente que cede e o que recebe, câmaras pelo prefixo)?
5. **Planilhas para importar:** mande um exemplo de cada (G3: "Relat. Rateio Financeiro" e "Análise Energia Elétrica";
   G1+G2: o JSON do kWh). Pode ser com dados reais: o exemplo fica só com o TI, fora do repositório.
6. **Outros valores do mês:** caminhão e controle de pragas (lixo) e os fatores do gerador (consumo L/h, geração kW,
   manutenção e depreciação por kW) também mudam todo mês? Se sim, viram lançamento do mês, como o diesel e as pesagens.

**A aba "Contas":** para fazer a aba que você pediu, mande **2 ou 3 exemplos** das contas que você faz hoje fora do SIGA. Pode
ser a planilha, o papel ou a foto da conta. Diga também de onde vem cada número e para onde vai o resultado (vira cobrança? fica
só de controle?). Sem os exemplos, a aba não começa.
