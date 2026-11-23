# Pulso — Roteiro de teste com dados reais (homologação)

Para quem testa na homologação: o **Pedro**, que testa tudo e aprova, com o Bruno, a Facilities e o Financeiro. Mês de referência: **set/2026**; ago/2026 entra como
segundo mês se as planilhas chegarem (veja o aviso da seção 3). Instalação: `roteiro-de-subida.md`. Uso do dia a dia: guia do
operador.

> **Regras que valem do primeiro ao último dia**
>
> 1. **Dado real só na homologação**, e só **depois** da cópia de segurança com a restauração testada (roteiro de subida,
>    passo 6).
> 2. **Nenhum usuário fictício** e **nenhuma senha de desenvolvimento** na homologação.
> 3. **O cadastro real nunca entra no repositório**: razão social, CNPJ, contatos, os valores de um mês real e a ficha de
>    resultado preenchida (seção 5) ficam só na homologação e com o Bruno, fora do Git. Os nomes de cliente do critério do G3
>    (seção 3) são os do PMBOK, como no plano (documento de regra, que pode citar o nome).
> 4. Toda mudança de cadastro e de parâmetro vai pela **fila de aprovação**: quem pede não aprova.
> 5. **O banco da homologação não vira o de produção.** A produção sobe num banco **novo**, com o cadastro real conferido, e o
>    primeiro mês aberto lá é o **primeiro mês real de uso**: jan/2027 (DA-65; a confirmar se é a competência 01/2027).
> 6. **Mês fechado é definitivo** (DA-69): não reabre. Um erro achado depois vira ajuste no mês seguinte, com a referência ao
>    mês original.

## 0. Situação da homologação

- **Caminho até a produção** (Bruno, 17/11/2026; `docs/planos/cronograma-homologacao-producao.md`):
  1. homologação local na estação do Bruno, em `https://10.100.2.52:8543`;
  2. testes e aprovação do Pedro, pela rede (seção 0.2);
  3. pedido de servidor à TI (roteiro de subida, seção 13);
  4. o Henrique (TI) publica o pacote aprovado.

  **Não há entrega à TI em 18/11/2026.**
- **Homologação provisória iniciada em 06/11/2026, na estação do Bruno** (Windows com Docker Desktop; roteiro de subida,
  seção 12), onde fica até a aprovação do Pedro (N2). Pacote `checkpoint/e8.1-approved`, HTTPS na porta 8543 com certificado
  autoassinado até o TI fornecer o da empresa. Cópia cifrada e teste de restauração (passos 5 e 6) feitos em 06/11/2026, antes
  de qualquer dado real. Sem usuário fictício e sem semente: os administradores são o Bruno e o Tadeu (passo 7); os demais
  usuários são pessoas reais, criados pela tela com a aprovação do outro administrador. O cadastro e o mês de set/2026 entram
  **pela tela**, pelo Pedro (P1 a P6 e T1 a T12), sem importação.
- **Cada versão aprovada daqui para frente atualiza este ambiente pelo passo 9 do roteiro de subida, com cópia e teste de
  restauração antes.**
- Versões instaladas:
  - 06/11/2026: `checkpoint/e8.1-approved` (instalação);
  - 06/11/2026: `checkpoint/e8.2-approved` (a marca do Tadeu), pelo passo 9, com cópia e restauração testadas antes e depois.
  - 09/11/2026: `checkpoint/e8.3-approved` (uma cópia de segurança por noite), pelo passo 9, com cópia e restauração testadas
    antes e depois (233 linhas). O `up -d` não recria o serviço `copia-seguranca` (a configuração dele não muda), então ele foi
    reiniciado à parte (`docker compose restart copia-seguranca`) para o agendador novo valer.
  - 17/11/2026: `checkpoint/e9-approved` (revisão técnica de 07/11 com a E8.4), pelo passo 9, autorizado pelo Bruno: SHA-256
    das imagens conferido, cópia e restauração testadas antes (233 linhas), migração `e9_historico_senha_provisoria` aplicada,
    `.env`, `certificado`, `logo` e `primeiro-acesso` intactos, serviço de cópia reiniciado (agendador `b3e6ddead1ee`).
  - 17/11/2026, depois da atualização: o login dava "Origem da requisição não permitida" porque o IP da estação mudou por
    DHCP (`10.100.2.47` → `10.100.2.52`) e o `PULSO_ENDERECO` ainda tinha o antigo (a conferência de origem é a mesma da E8.3;
    o `pacote:testar` usa o próprio endereço e não tinha como pegar). Corrigido com autorização do Bruno: só a linha
    `PULSO_ENDERECO` do `.env` trocada para `https://10.100.2.52:8543` (SHA-256 do `.env` de `b0b8a47e…85fcd` para
    `9e51a8d6…3ea6c`) e `docker compose up -d --no-deps app https` (MySQL, cópia, `migracao` e `segredos` intactos; banco não
    tocado, sem cópia nova). O proxy gerou um certificado autoassinado novo para `10.100.2.52`. Conferido com um POST num
    caminho inexistente: Origin `10.100.2.52` passa (405), `10.100.2.47` e `localhost` dão 403; faixa e versão
    `checkpoint-e9-approved`. O IP vai ser reservado no DHCP (roteiro de subida, T2, a confirmar).
  - 17/11/2026: `checkpoint/e9.0.2-approved` (recuperação de senha de administrador pelo comando; a E9.0.1 tinha pacote com
    defeito e nunca foi instalada), pelo passo 9, autorizado pelo Bruno. Conferências antes:
    - SHA-256 conferido;
    - `PULSO_ENDERECO` igual ao IP da estação (`10.100.2.52`);
    - cópia e restauração testadas (234 linhas).

    Instalação: migração `e9_0_1_avisos_recuperacao` aplicada; `.env`, `certificado`, `logo` e `primeiro-acesso` intactos;
    serviço de cópia reiniciado (agendador `b3e6ddead1ee`).
  - 17/11/2026, depois da atualização: a senha de um administrador (o primeiro, que esqueceu a senha definitiva) foi
    recuperada pelo comando, com autorização do Bruno: simulação e depois `--confirmar` (passo 7.1).
    - Resultado: provisória de 24 h num arquivo novo em `primeiro-acesso`, que não foi aberto; aviso para os 2
      administradores; nada em `password_issuances`.
    - Os arquivos de senha da pasta são apagados depois que o Bruno confirmar o login.
  - 17/11/2026: login do Bruno confirmado por ele. Os três arquivos de senha de `primeiro-acesso` (os dois do primeiro
    acesso, de 06/11, e o da recuperação) foram apagados sem ser abertos, com autorização do Bruno. Na pasta ficou só o
    `LEIA-ME.txt` do pacote (texto fixo, sem senha).
  - 17/11/2026: conferência só leitura (usuário da aplicação, sessão READ ONLY) dos perfis OPERADOR, DIRETORIA e
    APROVADOR: os três estão ativos, na versão 1 (nunca alterados), e as 61 permissões são **iguais à matriz inicial**.
  - 17/11/2026, 16:42: senha provisória do segundo administrador inicial (que nunca tinha entrado) renovada pelo comando
    `--renovar` (roteiro de subida, passo 7), com autorização do Bruno. Arquivo novo `admin-2-renovada.txt` em
    `primeiro-acesso`, não aberto; vence em 18/11/2026 às 16:42. Nada em `password_issuances`. Na pasta ficaram só esse
    arquivo e o `LEIA-ME.txt`; ele é apagado depois do primeiro acesso.
  - 18/11/2026: **o Tadeu não vai acessar a homologação; só o Pedro testa** (Bruno). O `admin-2-renovada.txt` foi apagado sem
    ser aberto, com autorização do Bruno.
  - 18/11/2026: `checkpoint/e9.1-approved` (criação de usuário pelo servidor, repetir semanal, kWh de exibição no G3, "Abrir
    no e-mail" no ABL), pelo passo 9, autorizado pelo Bruno. Conferências antes:
    - SHA-256 das imagens conferido;
    - `PULSO_ENDERECO` igual ao IP da estação (`10.100.2.52`);
    - cópia e restauração testadas (44 tabelas, 240 linhas).

    Instalação: migração `e9_1_aviso_tipo` aplicada; `.env`, `certificado`, `logo` e `primeiro-acesso` intactos; serviço de
    cópia reiniciado (agendador `b3e6ddead1ee`); faixa e versão `checkpoint-e9.1-approved`.
  - 18/11/2026, 11:24: **o Pedro foi criado pelo comando do servidor** (`--criar-usuario`, DA-80), com autorização do Bruno:
    simulação e depois `--confirmar`, perfis **OPERADOR + DIRETORIA**. A senha provisória está num arquivo novo em
    `primeiro-acesso`, não aberto, e vence em 19/11/2026 às 11:24. Trilha `server-create`; aviso para os 2 administradores;
    nada em `password_issuances`. O arquivo é apagado depois do primeiro acesso do Pedro.
  - 18/11/2026: criação do Jhony (APROVADOR) só **simulada** (com um e-mail fictício: o perfil passa nas conferências e nada
    foi gravado). Fica para quando o Bruno passar o e-mail.
  - 18/11/2026, tarde: conferência só leitura (`pulso_app`, READ ONLY, e logs do app): o Pedro **ainda não entrou** (senha
    provisória, nenhum login dele, nenhum login recusado). Ele tentou abrir o endereço na máquina dele e deu tempo esgotado:
    a regra do firewall aceitava só a sub-rede da estação (`LocalSubnet` = 10.100.2.0/23) e a máquina dele está em outra
    faixa. **O Bruno, como administrador, mudou o escopo da regra** `Pulso homologacao - HTTPS 8543 (rede interna)` para
    `10.0.0.0/8, 192.168.0.0/16`, igual à regra do PeopleFlow (8443); perfil Domínio e porta 8543 sem mudança. Conferido:
    regra ativa com o escopo novo e a 8543 responde pelo IP da estação. Para voltar:
    `Set-NetFirewallRule -DisplayName 'Pulso homologacao - HTTPS 8543 (rede interna)' -RemoteAddress LocalSubnet`.
  - 18/11/2026, depois: **ainda não abria** na máquina do Pedro, mas o PeopleFlow (8443) abria, e nenhuma tentativa dele
    chegou ao app. Diferença: uma regra do PeopleFlow aceita qualquer endereço remoto no perfil Domínio. **O Bruno, como
    administrador, mudou o escopo da regra do Pulso para `Any`**, igual ao PeopleFlow; perfil Domínio e porta 8543 sem
    mudança. Conferido: regra ativa, Domínio, 8543, remoto `Any`. Login, limite de tentativas e origem permitida continuam
    valendo. Para voltar ao escopo anterior: `Set-NetFirewallRule -DisplayName 'Pulso homologacao - HTTPS 8543 (rede
    interna)' -RemoteAddress 10.0.0.0/8,192.168.0.0/16`.
  - 18/11/2026, 17:34: o Pedro entrou (nenhum login recusado) e trocou a senha às 17:45. 19/11/2026: conferido só leitura
    (provisória desligada); o `pedro-20261118.txt` foi **apagado sem abrir**. Na pasta `primeiro-acesso` ficou só o
    `LEIA-ME.txt`.
  - 19/11/2026, 10:25 a 10:27: **`checkpoint/e9.3-approved` instalada pelo passo 9**, atualizando da E9.1 (leva a E9.2 e a E9.3),
    com a autorização do Bruno. Antes: cópia `pulso_homolog-20261119-102526.sql.gz.enc` e restauração conferida (44 tabelas,
    248 linhas); `SHA256SUMS` 2/2 OK; imagens carregadas. Arquivos copiados, menos `.env`, `certificado`, `logo` e
    `primeiro-acesso`; `.env` sem mudança (faltam só as duas linhas opcionais de sempre); `PULSO_ENDERECO` igual ao IP da
    estação. Migration `e9_3_dados_do_mes` aplicada; serviço de cópia reiniciado; faixa com `checkpoint-e9.3-approved`.
  - 19/11/2026, 10:27: **o Jhony foi criado pelo comando do servidor** (`--criar-usuario`, DA-80), com autorização do Bruno:
    simulação e depois `--confirmar`, perfil **APROVADOR**. Senha provisória num arquivo novo em `primeiro-acesso`, não
    aberto, que vence em 20/11/2026 às 10:27. Trilha `server-create`; aviso para os 2 administradores. O arquivo é apagado
    depois do primeiro acesso do Jhony.
  - 20/11/2026, 10:27: a senha provisória do Jhony **venceu sem o primeiro acesso**.
  - 23/11/2026: **Jhony só na produção** (decisão do Pedro, 23/11). Não foi renovado, e o `jhony-20261119.txt` (vencido) foi
    **apagado sem abrir**. Na pasta `primeiro-acesso` ficou só o `LEIA-ME.txt`. O Pedro testa sozinho na homologação, com a
    autoaprovação (E9.4.1, DA-83).
  - 23/11/2026, 09:13 a 09:15: **`checkpoint/e9.4-approved` instalada pelo passo 9**, atualizando da E9.3, com a autorização
    do Bruno. Conferências antes:
    - cópia `pulso_homolog-20261123-091329.sql.gz.enc`, com a restauração conferida (44 tabelas, 254 linhas);
    - `SHA256SUMS` 2/2 OK e imagens carregadas.

    Arquivos copiados, menos `.env`, `certificado`, `logo` e `primeiro-acesso`. O `.env` ficou sem mudança (faltam só as
    duas linhas opcionais de sempre), e o `PULSO_ENDERECO` é igual ao IP da estação. Nenhuma migration pendente. O serviço
    de cópia foi reiniciado, e `/api/ambiente` responde `checkpoint-e9.4-approved`.
  - 23/11/2026, 10:00 a 10:01: **`checkpoint/e9.4.1-approved` instalada pelo passo 9**, atualizando da E9.4, com a
    autorização do Bruno.
    - **Conferências antes:** cópia `pulso_homolog-20261123-100015.sql.gz.enc`, com a restauração conferida (44 tabelas,
      254 linhas); `SHA256SUMS` 2/2 OK.
    - **`.env`:** só acrescentada a linha autorizada `PULSO_HOMOLOG_AUTOAPROVACAO=1` (DA-83). `PULSO_ENDERECO` sem mudança.
    - **Depois:** nenhuma migration pendente; serviço de cópia reiniciado; `/api/ambiente` responde
      `checkpoint-e9.4.1-approved` com `autoaprovacao: true`.
    - **Pendência de produção:** desligar a chave, ter o APROVADOR e começar com base nova.
  - 23/11/2026, 10:35 a 10:36: **`checkpoint/e9.5-approved` instalada pelo passo 9** (parâmetros em tabela e edição em
    lote), atualizando da E9.4.1, com a autorização do Bruno.
    - **Conferências antes:** cópia `pulso_homolog-20261123-103556.sql.gz.enc`, com a restauração conferida (44 tabelas,
      254 linhas); `SHA256SUMS` 2/2 OK.
    - **`.env`:** sem mudança (`PULSO_HOMOLOG_AUTOAPROVACAO=1` mantida; `PULSO_ENDERECO` igual ao IP da estação).
    - **Depois:** nenhuma migration pendente; serviço de cópia reiniciado; `/api/ambiente` responde
      `checkpoint-e9.5-approved` com `autoaprovacao: true`.
    - **Guia do Pedro:** seção 3.5.1 (edição em lote), com cópia do `.docx` na pasta de trabalho do Bruno.
- Nomes, e-mails e senhas das pessoas não entram neste roteiro nem no repositório.

### 0.1 Pré-requisito antes de qualquer dado real (Bruno, 09/11/2026)

**Nenhum dado real entra na homologação** (cadastro, valores ou lançamento de mês, P2 em diante) antes da H1. **A H1 foi
conferida em 09/11/2026: o pré-requisito está cumprido.**

| # | Pré-requisito | Quem confere | Situação |
|---|---|---|---|
| H1 | **Cópia fora da estação restaura**: a tarefa de cópia leva os `.enc` para fora da estação, e uma cópia tirada de lá é restaurada com sucesso (testar-restauracao) | Bruno roda o script; o agente confere a restauração | **feito em 09/11/2026**: tarefa diária das 03:00 criada pelo Bruno (cópia para o OneDrive da empresa, só os `.enc`; 10 arquivos chegaram, robocopy sem falha); a cópia mais nova **tirada da pasta do OneDrive** restaurou (testar-restauracao com a pasta de cópias apontando para lá: 42 tabelas, 233 linhas, igual ao banco em uso; SHA-256 igual ao da origem) |
| H2 | **BitLocker ligado** no disco da estação, confirmado pelo TI | TI | **risco aceito** pelo Bruno, como TI, em 09/11/2026 — **não bloqueia** (abaixo) |

**H2, risco aceito (Bruno, TI, 09/11/2026).** O disco da estação não está cifrado. Motivo: a homologação é provisória até o
servidor oficial (N2); a estação fica na empresa; o Pulso só abre na rede interna (regra de firewall da porta 8543 restrita à
sub-rede local); as cópias de segurança são cifradas. **Reavaliar quando a homologação for para o servidor oficial** (o disco
cifrado volta a ser exigência da seção 12 do roteiro de subida, para a estação, se ela continuar em uso).

Ordem combinada para 09/11/2026: (1) primeiro acesso dos dois administradores, com os arquivos de senha apagados em seguida;
(2) cópia fora da estação e a conferência da H1; (3) criação dos usuários do operador e do aprovador pela tela, com a aprovação
do outro administrador. Criar usuários não é dado real; o cadastro (P2 em diante) espera a H1 (conferida em 09/11/2026).

### 0.2 Acesso do Pedro pela rede (checklist; o Bruno aplica)
Nada aqui é executado pela equipe do Pulso: o Bruno aplica cada item na estação e marca.

| ✓ | Item | Como conferir |
|---|---|---|
| ✓ | **Firewall do Windows: regra já aplicada** (conferida em 17/11/2026, sem criar nem alterar regra). Nome: `Pulso homologacao - HTTPS 8543 (rede interna)`. Entrada, Permitir, TCP **8543**, perfil **Domínio** (a placa Ethernet está no perfil de domínio), escopo **LocalSubnet** (só a sub-rede local; em 18/11 mudou para `10.0.0.0/8, 192.168.0.0/16` e depois para `Any`, ver o registro de 18/11 no início do roteiro). É a única regra de entrada que abre a 8543. Para desfazer (como administrador): `Remove-NetFirewallRule -DisplayName 'Pulso homologacao - HTTPS 8543 (rede interna)'` | `netsh advfirewall firewall show rule name="Pulso homologacao - HTTPS 8543 (rede interna)" verbose` mostra a regra habilitada, perfil Domínio, RemoteIP LocalSubnet |
| ☐ | **Estação sem suspensão** nem hibernação no horário de teste (roteiro de subida, seção 12) | Opções de energia: "Nunca" para suspender com a estação ligada na tomada |
| ☐ | **Reserva DHCP de 10.100.2.52** para a estação (requisito T2; o Bruno pediu em 17/11/2026, a confirmar) | `Get-NetIPAddress -AddressFamily IPv4` continua mostrando 10.100.2.52 depois de reiniciar |
| ☐ | **Teste a partir de outra máquina** (a do Pedro): abrir `https://10.100.2.52:8543`, aceitar o aviso do certificado (autoassinado até a TI fornecer o da empresa) e ver a faixa **HOMOLOGAÇÃO** com a versão | A tela de entrada aparece com a faixa; o login do Pedro entra |

**Escopo da regra (Bruno, 17/11/2026).** Se o Pedro estiver em outra sub-rede ou na VPN, o acesso falha. Nesse caso, o Bruno
decide ampliar o escopo da regra para a sub-rede dele (`RemoteAddress` específico), **nunca "qualquer"**.

### 0.3 Perguntas para o Pedro
Lista única do que está em aberto com o Pedro (Bruno, 17/11/2026). Nenhuma bloqueia o teste, salvo a Q1, que bloqueia o
item 6 da E9.1.

| # | Pergunta | Origem | Situação |
|---|---|---|---|
| Q1 | **P4, variação máxima da conferência:** que valor vale para `conferencia.variacao_max` (o plano prevê 20%)? E os demais parâmetros do P4: a tabela de parâmetros da homologação estava vazia em 17/11/2026 | P4 (seção 1); E9.1, item 6 (`docs/planos/e9-revisao-tecnica.md`) | aberta |
| Q2 | **CADRI:** a taxa anual é lançada no mês em que é paga (como o Pulso faz hoje) ou rateada todo mês? | Fluxo do Pedro de 11/11/2026, lixo | aberta |
| Q3 | **Excedente do contrato do lixo:** o "50% / 50%" do desenho já inclui os 5% do bloco G1/G2 (o que dá 47,5% ao bloco e 52,5% ao cliente dividido, como no código do SIGA, DA-14)? | Fluxo, lixo | aberta |
| Q4 | **CM % pela "regra":** é a mesma do Pulso (ALVO %, ajuste entre o cliente que cede e o que recebe, câmaras pelo prefixo, DA-10)? | Fluxo, G3 passo 1 | aberta |
| Q5 | **kWh do G1+G2 "importado (JSON)":** em que formato chega? Mandar um arquivo de exemplo, se possível sem dados reais | Fluxo, G1+G2 | aberta |
| Q6 | **Preço do diesel:** muda todo mês? | Fluxo, gerador | **resolvida** (Bruno, 19/11/2026, DA-81): é lançado no gerador do mês, sem aprovação (E9.3) |
| Q7 | **Outros valores do mês:** caminhão e controle de pragas (lixo) e os fatores do gerador (consumo L/h, geração kW, manutenção e depreciação por kW) também mudam todo mês? Se sim, viram lançamento do mês, como o diesel e as pesagens | DA-81 (Bruno, 19/11/2026) | aberta |

Detalhes das Q2 a Q6: `docs/auditoria/fluxo-pedro-rastreabilidade.md`, seção 8.

## 1. Pré-requisitos do negócio

Pedidos ao Tadeu em **04/11/2026**, com prazo em **06/11/2026**. **Resposta do Tadeu em 04/11/2026** (e-mail): a coluna
"Situação" abaixo. Os nomes reais dos usuários ficam fora do repositório.

| # | O que | Quem | Situação | Bloqueia |
|---|---|---|---|---|
| N1 | **Usuários e perfis**: nome e e-mail de quem é OPERADOR, APROVADOR, FINANCEIRO e DIRETORIA (DA-33) | Tadeu | **respondido** (fora do repositório) | P1 e T8 (e todo o resto, que precisa de quem opere e aprove) |
| N2 | **Servidor** com Docker e o **repositório Git corporativo** (K12) | TI / Tadeu | **pedido só depois da aprovação do Pedro** (Bruno, 17/11/2026), com os requisitos da seção 13 do roteiro de subida; o Henrique publica o pacote aprovado. Até lá, a homologação é na estação do Bruno (roteiro de subida, seção 12; seção 0 acima) | A instalação (roteiro de subida) e, portanto, todos os passos |
| N3 | **Planilhas de ago e set/2026 dos 5 rateios** (DA-28) | Pedro | **set/2026 recebido** (05/11; conferência offline: G1+G2, gerador, lixo e G3 batem, ± R$ 0,01). **Falta:** ago/2026 e o ABL de set/2026 | T2 (entradas do G3), T9 a T12 e o segundo mês (ago/2026) |
| N4 | **Cadastro real dos clientes**: razão social, CNPJ, grupo, NF e % de imposto, contato (DA-30) | Facilities / Financeiro | **pendente** (não veio no envio de 05/11) | P2, P3 e, por consequência, P4 a P6 e todos os testes |
| N5 | **Emissor do orçamento ABL**: razão social, CNPJ, endereço e contato, com o modelo do orçamento (DA-61); **arquivo do logo** (DA-60) | Tadeu | emissor: **recebido** com o modelo do orçamento (05/11; o PDF segue o modelo, DA-61). **Falta o CNPJ** (o orçamento sai sem ele até ser preenchido). Numeração OPS: DA-70. Logo: **decidido**, o da VSA (DA-60) | P6; T5 e T12 (o orçamento ABL); o cabeçalho de todos os PDFs (sem o logo, sai o provisório) |
| N6 | **DA-03**: relógios de outros clientes no PDF do G3 (agrupados × um a um) | Gestor da área | **decidido**: agrupados | T5 (conferência do PDF do G3) |
| N7 | **DA-26**: letras sorteadas a cada documento | Gestor da área | **decidido**: sorteadas | T5 (PDFs do gerador e do lixo) |
| N8 | **DA-63**: PDF do lixo (rótulos, ajuste do contrato em ADM, cliente do contrato fixo) | Gestor da área | cliente do contrato: **decidido** (o documento só com o contrato, os ajustes e o total; E7.2). Rótulos e ajuste em ADM: aguardando | T11 (PDF do lixo) |
| N9 | **Texto do modelo do comunicado** do ABL | Facilities | **recebido** (e-mail "COMUNICADO VS ANHANGUERA", 05/11): é o modelo sugerido, com os campos (guia do operador; semente de desenvolvimento) | P5 (modelo) e T12 (comunicado) |
| N10 | **DA-62**: o documento do cliente que saiu do mês | Negócio | **não se aplica**: o mês fechado não reabre (DA-69) | — |
| N11 | **DA-23** (manutenção 15% G1/G2) e **DA-24** (totais do grupo no PDF do G1+G2), com a Facilities | Facilities | DA-23: **proposta adotada** (% no lançamento, 15% padrão, até 25%; confirmar com o Pedro em 06/11). DA-24: aguardando | T9 (G1+G2) |
| N12 | **DA-64**: o sistema **substitui** o SIGA ou **convive** com ele por um tempo (e se importa o histórico) | Tadeu | **decidido**: substitui a partir de jan/2027, sem convivência. Histórico: aguardando | O início do uso real; a ordem dos meses (seção 3) |
| N13 | **DA-65**: qual é o **primeiro mês de uso em produção**? | Tadeu / negócio | respondido: jan/2027 (a confirmar se é a competência 01/2027) | **A subida da produção** (não a homologação nem este teste) |

## 2. Preparação (cadastro real)

Feita pela tela, por um OPERADOR, com a aprovação de um APROVADOR. O guia do operador explica cada tela.

| Passo | O que | Onde |
|---|---|---|
| P1 | **Usuários** com os perfis de N1. Os dois administradores do primeiro acesso criam os demais, um aprovando o pedido do outro. **Decisão (Bruno, 17/11/2026):** Pedro = **OPERADOR + DIRETORIA** (usuário-chave da homologação: lança, pede fechamento e emissão, consulta a trilha; não aprova nada); Jhony = **APROVADOR**. O Bruno cria os dois pedidos, o segundo administrador aprova, e um administrador gera as senhas provisórias. Nenhum administrador gera pela tela a senha do outro administrador (só pelo comando) | Usuários |
| P2 | **Grupos** (G1, G2, G3, os do ABL) | Grupos |
| P3 | **Clientes** de N4, cada um com grupo e vigência, NF e % de imposto, códigos (UC/CV) e contato. Os **apelidos** (aliases) dos nomes que mudam entre módulos (DA-30) | Clientes |
| P4 | **Parâmetros com vigência** desde o primeiro mês do teste: tarifas e fatores do G3, manutenção do G1/G2 (% padrão 15 e % máximo 25, DA-23), gerador (L/h, kW/h, diesel, manutenção, depreciação, divisão), lixo (taxa adm., caminhão, pragas, pesagem, contrato, clientes de papel especial, divisão), ABL (taxa adm. padrão), conferência (variação máxima) | Parâmetros |
| P5 | **Cadastros dos rateios**: G3 (categorias de custo, linhas do espelho da fatura, relógios), G1+G2 (categorias), ABL (áreas por cliente e grupo e o **modelo do comunicado**, N9) | Cadastros do G3, do G1+G2 e do ABL |
| P6 | **Emissor do orçamento** (N5) nos parâmetros `emissor.*`, **antes de fechar** o ABL do mês (a vigência não começa num mês fechado, DA-47). O **logo** pelo TI (roteiro de subida, passo 8) | Parâmetros; TI |

### Lista de conferência do cadastro (antes do T1)

| ✓ | Item | Como conferir |
|---|---|---|
| ☐ | Clientes | Cada cliente do mês aparece em "Clientes" com o grupo certo e a vigência desde o mês do teste; NF e % de imposto conferem com o Financeiro |
| ☐ | Grupos | G1, G2, G3 e os grupos do ABL existem e estão ativos |
| ☐ | Parâmetros com vigência | Em "Parâmetros", cada valor tem vigência que cobre o mês do teste (nenhum "sem vigência no mês") |
| ☐ | Cadastros do G3 e do G1+G2 | As categorias e as linhas do espelho batem com a fatura; cada relógio tem o destino certo (cliente, divisão ou não cobrado) |
| ☐ | Áreas do ABL | A soma das áreas por grupo bate com a planta; quem paga % fixo está como % fixo; vacância e "Outros" desmarcados (DA-21) |
| ☐ | Modelo do comunicado | Um só ativo (DA-58), com o texto sugerido da Facilities (N9; guia do operador) e as unidades no texto ("{{participacao}}%", "R$ {{valor}}") |
| ☐ | Emissor (DA-61) | Os quatro parâmetros `emissor.*` com vigência no mês do ABL |
| ☐ | Logo (DA-60) | A prévia de um PDF mostra o logo da Associação (não o provisório) |

## 3. O mês de referência: set/2026

> **A ordem dos meses** (decisão do Bruno, 04/11/2026). Os meses abrem em ordem: o primeiro mês e, depois, só o seguinte ao
> último aberto.
>
> - **Se as planilhas de ago/2026 chegarem antes do teste:** abrir **ago/2026 e depois set/2026**. Assim também se testa a
>   comparação com o mês anterior no painel (mês igual ao anterior, variação acima do parâmetro).
> - **Se só chegar set/2026:** começar por **set/2026**. Se ago/2026 vier depois, ele é testado **num ambiente separado**:
>   a **segunda instalação** do pacote no mesmo servidor (roteiro de subida, seção 11). Ela tem banco, porta (8643), cópia de
>   segurança e administradores reais próprios, e o dado real não sai do servidor. O cadastro é conferido de novo nela (lista
>   da seção 2).

| Passo | O que fazer | Esperado |
|---|---|---|
| T1 | Abrir a competência do mês | Os 5 rateios aparecem como "Aberto" |
| T2 | **G3**: lançar as entradas de set/2026, as mesmas do SIGA (espelho da fatura ENEL, custos, leituras dos relógios, consumos e CM %, câmaras, VUC, manutenção designada, ajustes) e calcular | Os valores da tabela do critério do G3 (abaixo), dentro de **R$ 0,01** |
| T3 | Ler o **painel de conferência** | Nenhum ERRO; os ALERTAs e INFOs fazem sentido (mês anterior, variação, CM % acima de 100% com o excedente) |
| T4 | Enviar para conferência e **pedir o fechamento**; outra pessoa aprova | O rateio fica "Fechado"; a tela do aprovador mostra o resumo; quem pediu não consegue aprovar |
| T5 | **Emitir** os demonstrativos (pedido e aprovação) e abrir o PDF de **cada** cliente | Cada PDF: uma página, o valor do cálculo, o número RA-2026-NNNNNN, **nenhum nome de outro cliente** (relógios de outros agrupados, N6; letras no gerador e no lixo, N7) |
| T6 | Baixar o **Excel interno** | Todos os clientes pelo nome; as fórmulas recalculam; a coluna "Cobrado (sistema)" bate com os PDFs; a linha "Ajustes manuais + arredondamento" dá só os ajustes; a aba **Ajustes** lista cada ajuste (cliente, valor, justificativa, autor, data, "Corrige o mês") |
| T7 | **Mês fechado é definitivo** (DA-69): confira que o rateio fechado não tem "Pedir reabertura" e recusa lançamento. Abra o mês seguinte e lance um **ajuste** com a justificativa e "Corrige o mês" = o mês fechado; calcule, feche e emita. Num documento emitido, use **Reemitir** com o motivo | O ajuste aparece no PDF do mês seguinte como "Ajuste referente a Set/2026"; a trilha guarda a referência. A reemissão sai como v2 do mesmo número, com o **mesmo valor** |
| T8 | Entrar com cada perfil (N1) | OPERADOR lança e pede; APROVADOR aprova; FINANCEIRO e DIRETORIA só consultam e baixam; ninguém vê "Usuários" sem permissão |

### Critério de aceite do G3, set/2026 (PMBOK CT06/CT07, tolerância R$ 0,01)

| Item | Esperado |
|---|---|
| Tarifa (R$/kWh) | 0,3687575101 |
| Base [C] | R$ 2.236.755,47 |
| Base C − manutenção 85% (Seara) | R$ 2.222.390,47 |
| Seara | R$ 366.965,18 |
| Friboi | R$ 228.612,96 |
| JBS - Swift | R$ 645.284,09 |
| Assaí | R$ 689.167,19 |
| GPA | R$ 459.805,61 |
| Ediva | R$ 2.356,36 |

Condição do PMBOK: os custos de set/2026 são os da planilha (no SIGA, o botão "Carregar da planilha").

### Os outros rateios: **depende das planilhas do Pedro (N3)**

| Passo | Rateio | Critério |
|---|---|---|
| T9 | **G1+G2** (depende das planilhas do Pedro) | Cada cliente igual ao SIGA do mesmo mês, dentro de R$ 0,01; a soma dos clientes igual ao total dos custos (o SIGA passa 1 centavo em set/2026; o sistema fecha exato); DA-23 e DA-24 confirmadas (N11). **Manutenção (DA-23):** com o papel "Manutenção G1/G2", lança-se o **total** do serviço (o SIGA tem a parte de 15%): para comparar com o SIGA, lance o total (parte ÷ 15%) e confira que a parte calculada bate |
| T10 | **Gerador** (depende das planilhas do Pedro) | Valor do kW e cada cliente iguais ao SIGA, dentro de R$ 0,01 |
| T11 | **Lixo** (depende das planilhas do Pedro) | Cada cliente igual ao SIGA, dentro de R$ 0,01; o cliente do contrato paga o valor do contrato, e o PDF dele mostra só "Valor do contrato fixo", os ajustes dele (em linha própria, mesmo desmarcados) e o total — sem (A), (B), (C), custos do mês, % ou letras (DA-63); demais pontos do PDF conforme a DA-63 (N8) |
| T12 | **ABL** (depende das planilhas do Pedro) | Cada lançamento igual ao SIGA, dentro de R$ 0,01; o orçamento no modelo OPS (emissor, data de emissão, destinatário com grupo/área/participação, "Total com Imposto", prazo, a frase da % de participação e a assinatura; o CNPJ só se preenchido; N5) e o comunicado com o texto da Facilities (N9) |

Para cada um: lançar, calcular, painel (T3), fechar (T4), emitir e conferir os PDFs (T5) e o Excel (T6).

## 4. Se algo não bater

1. Anote na ficha (seção 5) o esperado, o obtido e a diferença.
2. Baixe o Excel interno do rateio: as fórmulas mostram de onde vem cada valor.
3. Não corrija "na mão" um valor calculado. Ajuste manual só com justificativa, como em produção.
4. Mande ao Bruno o passo, o rateio, o cliente (pelo **código** CLI-xxxx, não pelo nome) e a diferença.

## 5. Ficha de resultado (modelo)

Preencher **dentro da homologação** ou em papel. A ficha preenchida, com nomes reais, **não** vai para o repositório.

| Passo | Rateio | Cliente (código) | Esperado | Obtido | Diferença | OK? | Quem conferiu / data |
|---|---|---|---|---|---|---|---|
| T2 | G3 | CLI-… | R$ … | R$ … | R$ … | ☐ | |
| T5 | G3 | CLI-… | PDF sem outro nome | | | ☐ | |
| … | | | | | | | |

**Encerramento:** o teste com dados reais passa quando todos os passos que não estão bloqueados (seção 1) dão OK. O Bruno
registra o resultado e as pendências em `docs/auditoria/e7.md`, sem nomes reais.
