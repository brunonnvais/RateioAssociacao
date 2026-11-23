# Pulso — Guia do operador

Para quem faz os rateios do Centro Logístico VSA Anhanguera todo mês: energia G3, energia G1+G2, área (ABL), gerador e lixo
orgânico. Este guia explica **o que fazer em cada tela**, na ordem do mês. Versão do sistema: `checkpoint-e9.3-approved`
(18/11/2026). Dúvidas: Bruno Novais (TI).

## 1. Para que serve

O sistema guarda os cadastros (clientes, grupos, áreas, valores de cada rateio) e, a cada mês, recebe as contas e as leituras,
**calcula quanto cada cliente paga**, confere, fecha o mês e **emite o demonstrativo em PDF** de cada cliente. Ninguém muda um
cadastro ou fecha um mês sozinho: **outra pessoa aprova**.

## 2. Entrar e trocar a senha

1. Abra o endereço do sistema que o TI passou, no **Microsoft Edge** ou no **Google Chrome**, atualizados (os testes do sistema
   usam o Edge). Funciona também no celular, na tela estreita.
2. Digite o seu **e-mail** e a **senha** e clique em **Acessar**.
3. No primeiro acesso, o sistema pede para **trocar a senha**. A nova senha precisa ter pelo menos 12 caracteres, com
   maiúscula, minúscula, número e um símbolo.
4. Para sair, use **Sair**, no alto da tela. Depois de um tempo parado, o sistema pede o login de novo.

## 3. Quem faz o quê

| Perfil | O que faz |
|---|---|
| **Operador** | Lança as contas e leituras do mês, calcula, pede o fechamento e a emissão dos demonstrativos, pede mudanças de cadastro |
| **Aprovador** | Aprova (ou recusa) os pedidos: cadastros, valores, fechamento, emissão (o mês fechado não reabre, DA-69) |
| **Financeiro** | Consulta os rateios e os cadastros, baixa os demonstrativos e o Excel |
| **Diretoria** | Consulta os rateios, os cadastros e a trilha (quem fez o quê) |
| **Administrador** | Cuida dos usuários e dos perfis |

O menu mostra só o que o seu perfil pode usar.

## 4. A fila de aprovação

Quase tudo o que muda um cadastro, um valor ou o estado de um mês vira um **pedido**:

1. Você faz a mudança e clica em **Enviar para aprovação**. A tela avisa: "Enviado para aprovação".
2. **Nada muda ainda.** A mudança só vale depois que outra pessoa aprova. **Quem pede não aprova o próprio pedido.**
3. Em **Aprovações**:
   - **Para eu decidir**: os pedidos que você pode aprovar. Abra o pedido, confira o "de → para" e clique em **Aprovar** ou
     **Reprovar** (reprovar pede o motivo).
   - **Minhas solicitações**: os pedidos que você fez e a situação de cada um.
   - Quem não aprova nada abre **Aprovações** direto em **Minhas solicitações**, com o aviso "Você não aprova pedidos"
     (E9.2). Se a lista não carregar, aparece a mensagem com **Tentar novamente**.

**Não vão para a fila** (DA-81: dado do mês é lançamento; a revisão é o fechamento do mês, que é aprovado): o preço do diesel e
as pesagens do lixo do mês (E9.3), as contas e leituras do mês, o cálculo, os
ajustes do mês e lançar ou excluir um lançamento do ABL. **Alterar** um lançamento do ABL vai para a fila, com justificativa.

## 5. Antes do primeiro mês: cadastros e valores

| Tela | O que fica lá |
|---|---|
| **Clientes** | Cada cliente com o grupo, a NF e o % de imposto, os códigos (UC, CV), os contatos e os nomes que aparecem nas planilhas |
| **Grupos** | G1, G2, G3 e os grupos do ABL |
| **Parâmetros** | Os valores de cada rateio: tarifas, fatores, taxa de administração, divisões entre clientes. Numa tabela por rateio, com filtro; **Editar em lote** muda vários valores num pedido só (E9.5). O preço do diesel e as pesagens do lixo do mês são lançados no próprio mês (vazio = o parâmetro) |
| **Cadastros do G3** | Categorias de custo, linhas do espelho da fatura ENEL e os relógios internos |
| **Cadastros do G1+G2** | Categorias de custo |
| **Cadastros do ABL** | Área de cada cliente em cada grupo e o modelo do comunicado (um só ativo) |

**Modelo do comunicado do ABL (sugerido pela Facilities):** em **Cadastros do ABL › Modelo do comunicado › Novo modelo**, cole
o texto abaixo (os campos entre chaves duplas são trocados pelos valores de cada participante do lançamento):

```text
Assunto: COMUNICADO VS ANHANGUERA | {{descricao}}

Olá, bom dia,

Informamos que foi realizado(a) {{descricao}}, contemplando todas as etapas técnicas necessárias para garantir o pleno funcionamento das instalações.

Conforme diretrizes operacionais e responsabilidades atribuídas ao condômino, a manutenção preventiva e corretiva das instalações internas, bem como a utilização correta das redes, são essenciais para evitar recorrências e preservar a infraestrutura comum do empreendimento.

Para sua ciência e providências, seguem os dados correspondentes à sua participação no serviço realizado. Solicitamos, por gentileza, a programação do pagamento conforme os prazos habituais.

Cliente: {{cliente}}
Área (ABL m²): {{area}}
Participação: {{participacao}}%
Valor: R$ {{valor}}
Referente a: {{numOps}} — {{data}}

Permanecemos à disposição para quaisquer esclarecimentos adicionais.

Atenciosamente,
VS Anhanguera
Gestão Administrativa Condomínio
```

**Orçamento do ABL:** sai no modelo do orçamento OPS — emissor, data de emissão, destinatário (grupo, área ou % fixo e
participação), o serviço, "Total com Imposto", prazo de pagamento e a assinatura do cliente. Os dados do emissor ficam em
**Parâmetros** (`emissor.*`); o **CNPJ** só aparece se estiver preenchido.

**Vigência:** cada valor vale **a partir de um mês**. Para mudar um valor, crie uma **Nova vigência** a partir do mês em que ele
passa a valer: o valor antigo continua valendo para os meses anteriores. Uma vigência não pode começar num mês já fechado.

**Números:** escreva como no Brasil, com vírgula nos centavos: `1.234,56`. Um número como `12.504` é ambíguo (doze mil
quinhentos e quatro, ou doze vírgula quinhentos e quatro?): o sistema **recusa** e avisa "Valor ambíguo". Escreva `12504`
ou `12.504,00` (milhar) ou `12,504` (decimal).

### 5.1 Carga do SIGA (E9.4, uma vez)

A tela **Carga do SIGA** traz do backup JSON do SIGA (botão "backup" da Home) os clientes, os grupos, as áreas do ABL, a regra
fiscal, os contatos e os parâmetros, num **pedido só** (etapas cadastro e parâmetros).
- **Antes de enviar:** a prévia mostra o cliente de cada nome do SIGA (dá para juntar nomes), o que entra, o que não entra e os
  erros.
- **Cliente que já existe:** não muda.
- **Depois da carga:**
  - CNPJ e razão social, no cadastro;
  - o cliente dividido e o do contrato fixo, em Parâmetros;
  - os relógios e as categorias, nos Cadastros do G3.

## 6. A rotina do mês

### 6.1 Abrir o mês

Em **Competências**, clique em **Abrir mês**. Os meses abrem em ordem. Cada mês tem os 5 rateios, e cada um anda sozinho:
**Aberto → Em conferência → Fechado**.

### 6.2 Lançar as contas e leituras de cada rateio

Na competência, abra o rateio:

| Rateio | Botão | O que lançar (cada parte tem o seu "Gravar") |
|---|---|---|
| Energia G3 | **Abrir Energia G3 do mês** | Campos do mês, Espelho da fatura ENEL, Custos do mês, Leituras dos relógios, Consumos e CM % da planilha, Câmaras. A manutenção designada tem o botão **Copiar do mês anterior** (só preenche; você confere e grava) |
| Energia G1+G2 | **Abrir Energia G1+G2 do mês** | Custos do mês e Consumos (kWh). Na **manutenção** (categoria com o papel "Manutenção G1/G2"), lance o **valor total do serviço** e confira a **Manutenção G1/G2 (%)**, que já vem com 15%; vai de 0 a 25%, e um % diferente de 15% pede **justificativa** (DA-23) |
| ABL (área) | **Abrir ABL do mês** | **Novo lançamento**: descrição, data, valor, grupos e participantes. Exceção de pagamento e NF diferente pedem justificativa. Em **Comunicados**, **Abrir no e-mail** abre o seu programa de e-mail com os contatos do cliente, o assunto e o comunicado (o PDF é anexado à mão; comunicado longo: o e-mail abre só com o assunto, e **Copiar comunicado** põe o texto para colar) |
| Gerador | **Abrir Gerador do mês** | **Preço do diesel do mês** (R$/L, sem aprovação; vazio = o parâmetro). Ocorrências (quedas de energia), com data e hora da queda e do retorno. Mais de 72 horas pede **Confirmo a duração**. **+ Repetir semanal** acrescenta as próximas semanas da ocorrência (mesma hora e duração), só dentro do mês, para você conferir antes de gravar |
| Lixo orgânico | **Abrir Lixo orgânico do mês** | Valores do mês (lixo G1/G2, lixo G3, CADRI) e **Pesagens do mês (kg)**, sem aprovação (vazio = o parâmetro), com o cliente do cadastro ao lado de cada papel |

Se o campo tiver erro, o sistema mostra a mensagem e leva você até ele.

### 6.3 Calcular

Em cada rateio, clique em **Calcular**. O resultado mostra quanto cada cliente paga e os avisos. Mudou alguma entrada depois?
Clique em **Calcular de novo**: o fechamento só aceita o cálculo mais recente.

### 6.4 Conferir no painel

Na competência, abra o **Painel de conferência**. Cada rateio tem uma luz:

| Luz | Quer dizer |
|---|---|
| **Verde** (Tudo certo) | Pode seguir |
| **Amarela** (Alerta: confira) | Algo para olhar: igual ao mês anterior, variação grande, cliente com 0%. **Não impede** o fechamento |
| **Vermelha** (Erro) | Algo impede o fechamento (ex.: cálculo desatualizado, divisão que não soma 100%). Corrija e calcule de novo |
| **Fechado** | O mês já foi fechado e vale como ficou |

### 6.5 Fechar

1. Na competência, clique em **Enviar para conferência** no rateio. Para corrigir algo, **Voltar para lançamento**.
2. Clique em **Pedir fechamento**. O aprovador vê o resumo e aprova.
3. **Mês fechado é definitivo**: não reabre. Para corrigir, veja a seção 8.

No ABL sem nenhum lançamento no mês, o fechamento pede a confirmação "nenhum lançamento neste mês".

### 6.6 Emitir os demonstrativos

1. Na competência, abra **Demonstrativos**.
2. Em **Prévias (sem número)**, abra o PDF de alguns clientes e confira. A prévia não tem número e não fica guardada.
3. Clique em **Pedir a emissão**. Aprovado, cada cliente recebe o seu PDF com número (`RA-2026-000001`, …).
4. Baixe o PDF de cada cliente na lista "Documentos emitidos". Cada um mostra **só o próprio cliente**: os outros aparecem
   agrupados ou como letras (A, B, C…).
5. **Baixar o Excel interno**: o rateio inteiro, com todos os clientes e as fórmulas, e a aba **Ajustes** (cada ajuste do
   mês: cliente, valor, justificativa, autor, data e o mês que ele corrige). **É só para uso interno**: não envie a cliente.

## 7. Ajustes do mês

Na competência, cada rateio aberto tem o quadro de ajuste:

1. Escolha o cliente e o tipo. Escreva o valor (negativo é crédito) e a **justificativa** e clique em **Lançar ajuste**.
   - **kWh de exibição** (G1+G2 e, desde a E9.1, G3): muda só o kWh que o cliente vê no demonstrativo; o R$ e o % seguem o
     kWh real. No G3, se houver mais de um para o mesmo cliente no mês, vale o primeiro lançado (como no SIGA).
2. Calcule de novo depois de um ajuste.
3. Para desfazer, **Excluir ajuste**, com o motivo. Nada se apaga: o ajuste fica marcado como excluído.

No lixo, o ajuste do **cliente do contrato fixo** aparece sempre no demonstrativo dele, em linha própria, mesmo com "Mostrar
no demonstrativo" desmarcado: o documento dele mostra só o valor do contrato, os ajustes e o total (DA-63).

## 8. Corrigir depois de fechado

O mês fechado **não reabre** (decisão do Tadeu, DA-69). Um erro achado depois do fechamento vira **ajuste no mês seguinte**:

1. Abra a competência do mês seguinte (ou a que estiver aberta) e o quadro de ajuste do mesmo rateio (seção 7).
2. Escolha o cliente, o valor (negativo é crédito) e escreva a **justificativa**.
3. Em **Corrige o mês (fechado)**, escolha o mês do erro. O demonstrativo mostra "Ajuste referente a Set/2026" (se "Mostrar no
   demonstrativo" estiver marcado), e a trilha guarda a referência.
4. Calcule de novo, feche e emita o mês seguinte normalmente.

O documento emitido com um erro **de texto** (ex.: segunda via, endereço) se corrige com **Reemitir**, com o motivo: sai uma
nova versão com o **mesmo número** e o **mesmo valor** (ex.: `RA-2026-000012/v2`), e a anterior fica como **Substituído**. A
reemissão nunca muda o valor. Os demonstrativos de um mês saem uma vez só: "Pedir a emissão" de novo é recusado.

## 9. Mensagens comuns

| Mensagem | O que fazer |
|---|---|
| "Enviado para aprovação" | Tudo certo. Peça a outra pessoa para aprovar em **Aprovações** |
| "Quem gerou o pedido não pode aprová-lo" | Outra pessoa precisa aprovar |
| "… mudaram depois do último cálculo …: calcule de novo antes de fechar" | Clique em **Calcular de novo** e peça o fechamento outra vez |
| "O painel de conferência tem erro: …" | Abra o **Painel de conferência**, corrija o item vermelho e calcule de novo |
| "… está fechado e não reabre (DA-69): corrija com um ajuste no mês seguinte" | O mês está fechado. Veja a seção 8 |
| "Já existe uma alteração deste registro esperando aprovação" | Espere a decisão do pedido anterior |
| "Você não tem permissão para …" | O seu perfil não faz isso. Fale com o administrador |
| "Origem da requisição não permitida" | Entre pelo endereço exato que o TI passou |

## 10. Palavras do sistema

| Palavra | Quer dizer |
|---|---|
| **Competência** | O mês do rateio (ex.: 09/2026) |
| **Vigência** | A partir de quando um valor ou cadastro vale |
| **Fila de aprovação** | Onde os pedidos esperam a aprovação de outra pessoa |
| **Foto do fechamento** | O registro do que valia no mês quando ele foi fechado: entradas, cadastro e cálculo |
| **Painel de conferência** | A tela com a luz de cada rateio antes de fechar |
| **Prévia** | O PDF de conferência, sem número |
| **Demonstrativo** | O PDF numerado que vai para cada cliente |
| **Excel interno** | A planilha do rateio inteiro, com todos os nomes, só para a equipe |
| **Trilha** | O registro de quem fez o quê e quando. Não pode ser apagado |
