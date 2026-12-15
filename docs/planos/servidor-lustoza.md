# Homologação do Pulso no servidor da Lustoza (CT105)

Plano de 08/12/2026. **Etapa 1: levantamento e plano.** Até a aprovação deste plano, nada é instalado nem mudado no CT105 nem
na homologação atual da estação (8543).

- **Branch:** `deploy/servidor-lustoza`, a partir da `main` (`f9785d0`). O código do app é o da `checkpoint/e9.5-approved`, a
  versão no ar na 8543. Depois de `f9785d0` só entraram documentos.
- **Modelo:** a publicação do PeopleFlow no CT101 (Node + MySQL 8.4, em 02/12/2026), que seguiu a do Cadence no CT100. Os
  scripts são **copiados e adaptados** para o repositório do Pulso. Nada é lido ou executado a partir do repositório do
  PeopleFlow, e nada é instalado no CT100, no CT101 ou no CT104.
- **Por quê:** a 8543 roda na estação do Bruno. O endereço muda quando o IP muda (10.100.2.52 → 10.100.2.40 em 01/12), e o
  sistema só responde com a estação ligada.

## 1. O servidor

| | |
|---|---|
| Container | **CT105 "pulso"** (marca `hmg`), Ubuntu, sem privilégios, no Proxmox da Lustoza |
| Endereço | `10.108.0.8` (rede da Lustoza), alcançado **pela VPN da Lustoza** |
| Recursos | 1 CPU, 1 GB de memória, 512 MB de swap, 14,66 GB de disco |
| Acesso de administração | `ssh pulso-hmg`, configurado no `~/.ssh/config` com o usuário `deploy` e a chave **dedicada** `~/.ssh/id_ed25519_pulso` (não é a do Cadence nem a do PeopleFlow) |
| Chave do servidor | ED25519 `SHA256:1X8jCkChx5yJdmRdu7SnGcmvY682rSnLQTHTS6f5ogk` |

**Medido em 08/12, pela VPN:**
- **Acesso:** `ssh pulso-hmg` entra. O `deploy` está no grupo `sudo`, e a chave foi enviada pelo PowerShell da estação com a
  senha do `deploy`.
- **Sistema:** Ubuntu 24.04 LTS, 1 CPU, 1024 MB de memória (49 MB em uso), 512 MB de swap, disco de 15 GB (5% usado). Fuso
  ainda `Etc/UTC`.
- **Já instalado:** nada do Pulso. Não há `node`, `mysql`, `docker` nem `curl`; há `wget` e `openssl`. Portas abertas: só a 22
  e o correio local (25, em `127.0.0.1`).
- **Saídas para a internet:** `repo.mysql.com`, `deb.nodesource.com`, `archive.ubuntu.com`, `security.ubuntu.com` e
  `keyserver.ubuntu.com`, todos com as portas 80 e 443 abertas.

## 2. Como fica montado (sem Docker, como o PeopleFlow)

```
/opt/pulso/
  app/              a aplicação (Node 24): é o que o systemd executa
  app.anterior/     a versão de antes
  releases/         os 3 pacotes mais novos, cada um com o .sha256 ao lado
  segredos/         backup_key, backup.cnf e migracao.env (a senha da conta das migrações) — root, 700; o app não lê
  .env              configuração e senhas do app (dono pulso, 600)
  VERSAO            versão e commit no ar
  instalar.sh  conferir-pacote.sh  backup.sh  rotacao-copias.sh  restaurar.sh  conferir-banco.sh  medir-recursos.sh
  listar-backups.sh
/var/backups/pulso/  cópias cifradas (root, 700): as 14 diárias mais novas e as 10 com rótulo mais novas, nenhuma com
                     menos de 7 dias apagada; backup.log gira toda semana (logrotate, 8 semanas)
/run/pulso-copia/    passagem de UMA cópia para o scp do baixar-backups.ps1 (root, grupo deploy só lê), apagada logo depois
```

| Serviço | O quê |
|---|---|
| `pulso.service` | a aplicação, com o usuário `pulso` (sem shell), escutando em `0.0.0.0:5190` (`PULSO_BIND_HOST`). Teto de memória: 480 MB; heap do Node: 256 MB |
| `mysql.service` | MySQL **8.4 LTS** (o mesmo ramo da 8543), só em `127.0.0.1`, com fuso `+00:00` |
| `cron` | a cópia de segurança, todo dia às 02:00, em Brasília |

**Scripts em `deploy/servidor/`, adaptados do PeopleFlow:**

| Script | Onde roda | Para quê |
|---|---|---|
| `montar-pacote.mjs` + `Dockerfile.pacote` | estação | monta o pacote a partir de uma **tag** (git archive), num container Linux sobre a mesma base fixa do `Dockerfile` (Node 24.22.1, Debian 12), com o motor do Prisma para OpenSSL 3; gera o `.sha256` |
| `enviar.ps1` | estação | monta (ou reaproveita) o pacote, envia por `scp` e chama o `instalar.sh` |
| `primeira-vez.sh` | CT105, com a senha do deploy | `chave-mysql.sh` → `preparar-servidor.sh` → (só com o MySQL respondendo) `.env` e segredos → `criar-banco.sh` → sudoers. Pode rodar de novo: pula o que já está feito. Desde a revisão de 14/12 (M3), roda de uma **cópia do root** conferida pelo resumo calculado na estação (`resumo-scripts.mjs`, que imprime a linha pronta), e trava a pasta de chegada dos segredos durante a rodada |
| `resumo-scripts.mjs` | estação | o resumo sha256 da pasta `deploy/servidor` e o sha256 do `primeira-vez.sh`, com a linha do `ssh -t` pronta |
| `chave-mysql.sh` | CT105 | a chave da Oracle com a impressão digital fixa (`BCA4 3417 … 785C`, válida até 23/10/2027). Vencida ou diferente: **para** |
| `preparar-servidor.sh` | CT105 | fuso de Brasília, MySQL 8.4, Node 24, os usuários `pulso` e `pulso-migracao`, as pastas, a unit do systemd, o cron e o logrotate do log das cópias |
| `criar-banco.sh` | CT105, uma vez | o banco `pulso_homolog` e as **três** contas que a 8543 já usa (seção 5) |
| `instalar.sh` | CT105 | confere o sha256 do próprio pacote e o conteúdo (`conferir-pacote.sh`: só arquivos e pastas), abre sem dono nem modo do pacote, roda **só** `prisma migrate deploy` com a conta das migrações e o usuário `pulso-migracao`, troca a aplicação, sobe, confere `/api/ambiente` e guarda 3 pacotes. Saída 3 = a migração falhou e nada foi trocado; 4 = trocou e não subiu |
| `conferir-pacote.sh` | CT105 (pelo `instalar.sh`) | recusa pacote com link simbólico, link físico, dispositivo ou caminho com `..` |
| `backup.sh` + `rotacao-copias.sh` | CT105 (cron e à mão) | `mysqldump` → gzip → AES-256 (`openssl -pbkdf2 -iter 200000`), **o mesmo formato da 8543**, com o `.hmac`; guarda as 14 diárias e, à parte, as 10 com rótulo; nenhuma com menos de 7 dias sai; no máximo 5 cópias com rótulo por dia |
| `restaurar.sh` | CT105 | `testar` (banco temporário, apagado em qualquer saída) ou `carregar` (só em banco **vazio**, com o serviço parado e `--confirmo`; o banco recém-instalado só com `--recriar-instalado`). A carga é ensaiada num temporário antes; se falhar depois de recriar o `pulso_homolog`, deixa a marca `segredos/CARGA-INCOMPLETA` e a tela diz o estado e o comando (`--retomar-incompleta`). Os DEFINER do dump viram `pulso_migracao@127.0.0.1` |
| `conferir-banco.sh` | CT105, 8543 e MySQL descartável | contagem e sha256 por tabela e um sha256 geral; **nunca mostra dado** |
| `medir-recursos.sh` | CT105 | memória, swap e disco, com aviso acima de 80% |
| `listar-backups.sh` + `baixar-backups.ps1` | CT105 e estação | baixa as cópias para `C:\Users\bsnovais\pulso-backups\servidor\` (cada `.enc` só com o `.hmac`; chega como `.parcial` e só ganha o nome com o sha256 conferido), confere de novo as que já estão aqui, guarda 30 dias (nunca menos de 14 cópias, nunca a `depois-mudanca`) e escreve o `baixar-backups.log`. `-WhatIf` só mostra |
| `agendar-baixar-backups.ps1` | estação, uma vez | registra a tarefa "Pulso CT105 - copia diaria" no Agendador (todo dia às 07:30, só com o Bruno logado, sem senha guardada) |
| `gerar-env-servidor.ps1` | estação | gera os segredos do CT105 em `~/.segredos/pulso-servidor/`, sem mostrar nenhum, e se recusa a sobrescrever |
| `sudoers-deploy` | CT105 | o sudo curto do `deploy` |

**Ajustes para 1 GB** (os mesmos do PeopleFlow, que tem pico medido de 28%):
- MySQL: `innodb_buffer_pool_size=128M`, `performance_schema=OFF`, `max_connections=30`, `sort_buffer_size=2M`, sem log
  binário. O `.cnf` vai com modo 644, senão o MySQL o ignora.
- Nada é compilado no servidor.

## 3. O que muda no código do Pulso

**Nada no app.** `src/server/config.js` já aceita tudo o que o servidor precisa:
- `PULSO_PUBLIC_ORIGIN=https://pulso.gruposerbom.com.br`: a homologação já exige `https://`;
- `PULSO_TRUST_PROXY=<IP do proxy do firewall>`;
- `PULSO_BIND_HOST=0.0.0.0` e `PULSO_HTTP_PORT=5190`.

**O que entra é só `deploy/servidor/`**, mais este plano e o runbook. O pacote Docker do TI (`deploy/pacote-ti/`) continua
como está. Ele é o caminho da 8543 e de uma eventual instalação em servidor do TI da Serbom.

**Segredos:** a 8543 gera os segredos dentro do volume. No CT105 eles saem do `gerar-env-servidor.ps1`:
- **novos:** as senhas `pulso_app`, `pulso_migracao` e `pulso_backup`, e a assinatura da sessão (`PULSO_JWT_SECRET`). Por isso
  todos entram de novo depois da mudança;
- **trazido da 8543:** a `backup_key`. Sem ela, a cópia da 8543 não abre do outro lado. É lida do volume de segredos da 8543
  por um container descartável, **direto para arquivo**, sem aparecer na tela;
- **configuração da 8543 mantida:** `PULSO_HOMOLOG_AUTOAPROVACAO=1` (DA-83, homologação) e o logo padrão.

## 4. Endereço, HTTPS e DNS

1. **HTTPS** no **firewall da Lustoza** (Henrique), como no CT100 e no CT101: openresty, Let's Encrypt e HSTS. Ele repassa
   para `http://10.108.0.8:5190`. O certificado é válido, então o aviso do navegador some.
2. **DNS:** `pulso.gruposerbom.com.br` como **CNAME para `lustoza-vpn.ddns.com.br`** (nunca o IP), em dois lugares: no Registro.br e
   no AD interno (`SRVANG-AD01`, 192.168.1.5). Sem o interno, quem está na empresa não acessa.
3. **Proteção:** continua a mesma da 8543. O login só aceita a origem exata, e qualquer outra recebe 403. Os limites de login
   por IP passam a contar o IP de cada pessoa, graças ao `PULSO_TRUST_PROXY`. Na 8543 o Docker juntava todo mundo num IP só.
4. **Administração:** pelo SSH. Conferência sem tela: `curl 127.0.0.1:5190/api/ambiente` por dentro do SSH.

## 5. Usuários e permissões

| Quem | Como |
|---|---|
| `root` | do Henrique. Não usamos |
| `deploy` | login só pela chave `id_ed25519_pulso`. Sudo sem senha **só** para o que está em `sudoers-deploy`: instalar um pacote de `releases/`, cópia, restauração de teste, conferência, medição e os verbos do serviço. Para o resto, inclusive `restaurar.sh carregar` e `criar-banco.sh`, o Bruno digita a senha |
| `pulso` | usuário de sistema, sem shell. Roda a aplicação. Dono do `.env` |
| `pulso-migracao` | usuário de sistema, sem shell, no grupo `pulso` (lê o código). Roda só a migração do `instalar.sh`: a aplicação, que roda como `pulso`, não enxerga o processo dele nem a senha da conta DDL (revisão de 14/12, M1) |
| MySQL `pulso_app@127.0.0.1` | só SELECT, INSERT, UPDATE e DELETE no `pulso_homolog`. Não consegue apagar a trilha nem os gatilhos (como na 8543) |
| MySQL `pulso_migracao@127.0.0.1` | DDL no `pulso_homolog`, usada só pelo `instalar.sh`. É também o DEFINER dos gatilhos (de uma instalação nova e de uma cópia restaurada) |
| MySQL `pulso_backup@localhost` | leitura do `pulso_homolog` para a cópia. O banco temporário `pulso_homolog_restauracao` é criado, lido e apagado pelo root |

## 6. Mudança dos dados da 8543 para o CT105 (o Bruno decidiu levar a base atual)

**Pré-requisitos:**
- o CT105 preparado, com o `pulso_homolog` só com as tabelas das migrações;
- os segredos enviados e o pacote da `checkpoint/e9.5-approved` montado;
- o firewall e o DNS prontos.

| # | Onde | O quê | Prova (só totais) |
|---|---|---|---|
| 1 | 8543 | sem uso nos 10 minutos anteriores (duas leituras do `conferir-banco.sh`, com 10 min de intervalo, iguais) | sha256 geral **A** |
| 2 | 8543 | cópia **antes** (`copia-agora`) e teste de restauração | nome do arquivo e restauração OK |
| 3 | estação | restaurar a mesma cópia num MySQL 8.4 descartável, `conferir-banco.sh`, e **apagar** o descartável | sha256 igual a **A** |
| 4 | CT105 | `scp` da cópia para `/tmp`, `sha256sum` dos dois lados | sha256 igual |
| 5 | CT105 | `restaurar.sh testar` e, com o serviço parado, `restaurar.sh carregar <cópia> --confirmo --sha256 <da 8543> --recriar-instalado` (o Bruno digita a senha; o `--recriar-instalado` apaga o banco recém-instalado, que só tem as tabelas das migrações, e recusa se houver qualquer outra linha) | sha256 geral igual a **A** |
| 6 | CT105 | `instalar.sh` do pacote e9.5: "No pending migrations"; o serviço sobe | `/api/ambiente` com `checkpoint-e9.5-approved` |
| 7 | CT105 | cópia **depois** e `baixar-backups.ps1` | sha256 igual nos dois lados |
| 8 | Bruno | telas pelo endereço público: login, Painel, um rateio, Aprovações e o PDF | ok do Bruno |
| 9 | Bruno | **aceite** ou **volta** | — |

**Regras:**
- **Nada digitado no banco.** O dado só entra pela restauração da cópia.
- **Nenhum dado real** no relatório nem no Git: só totais e sha256.
- **A 8543 fica no ar, sem uso, intacta**, até o aceite do CT105. Depois, é desligada sem apagar volume nem cópia. Se o CT105
  for recusado, volta-se para a 8543.
- **Os usuários entram de novo**, porque a sessão é nova e o endereço muda. O Guia do Pedro passa a ter
  `https://pulso.gruposerbom.com.br`, sem o aviso de certificado.
- **A janela é do Bruno.** Tempo estimado: 1 hora, com reserva de 1 h 30.

## 7. Ensaio antes do CT105 (estação, dados fictícios)

Num Ubuntu 24.04 descartável com Node 24, MySQL 8.4 e o `.cnf` do servidor:
- as migrações num banco vazio, e na segunda rodada "No pending migrations";
- os gatilhos da trilha funcionando;
- `/api/ambiente` 200, login de outra origem 403;
- memória em repouso;
- cópia → restauração de teste → carga com o mesmo sha256;
- recusa da carga sem `--confirmo`, com o banco cheio ou com a cópia alterada;
- uma cópia gerada pela **imagem da 8543** restaurada no ensaio, para provar que o formato é o mesmo.

Tudo apagado no fim. Nenhum outro volume da máquina é tocado.

**Feito em 08/12/2026.** Ubuntu 24.04 com systemd, em container descartável; segredos e dados fictícios. Pacote
`pulso-20261208-185359-395bd56` montado da `checkpoint/e9.5-approved` (94 MB, motor do Prisma `debian-openssl-3.0.x`).

| Item | Resultado |
|---|---|
| `primeira-vez.sh` | Parou na 1ª rodada, como devia: o repositório da Oracle só tem o MySQL **8.4.13.1** (publicado em 15/10/2026), e o pino era 8.4.11. Com o pino trocado, rodou até o fim; a 3ª rodada não refez nada. Recusou segredos com `\r`, que vieram do `openssl` do Windows no ensaio (o `gerar-env-servidor.ps1` grava só `\n`) |
| MySQL | 8.4.13; fuso `+00:00`; `performance_schema` OFF; 30 conexões; sem log binário; 128 MB de buffer |
| Node | v24.22.1 (fixo) |
| `instalar.sh` pelo `deploy`, com o sudo curto | sha256 conferido; as 24 migrações com a conta `pulso_migracao`; `/api/ambiente` = `checkpoint-e9.5-approved`, autoaprovação ligada. 2ª instalação: "No pending migrations" |
| Memória em repouso | Pulso 48 MB, MySQL 150–189 MB. Teto do serviço: 380/480 MB |
| Sudo curto | Sem senha, o `deploy` não roda o `criar-banco.sh` nem o `restaurar.sh carregar` e não lê o `.env` |
| Origem | Login vindo de `http://10.108.0.8:5190`: **403**. Vindo do endereço público, com credencial fictícia: **401** |
| Trilha, com a conta do app | INSERT ok; UPDATE e DELETE barrados pelo gatilho; DROP, ALTER e TRUNCATE negados |
| Cópia → restauração de teste | `.hmac` gravado; sha256 geral igual ao do banco em uso |
| Recusas | Sem `--confirmo`, com o serviço no ar, com o banco com dado (1 linha na trilha), cópia alterada (HMAC), sem `.hmac` e sem `--sha256`, e `--sha256` errado. Nas seis, o banco não mudou |
| **Cópia da 8543 → CT105** | Cópia feita pelo **próprio `copia-seguranca.sh` da 8543** num MySQL **8.4.11** (44 tabelas, 26 linhas, `04b5e2ce…`). Transferida com o mesmo sha256. Teste e carga com `--sha256 --recriar-instalado` sobre o banco recém-instalado: `04b5e2ce…`, **igual**. Os 6 gatilhos voltaram e barram o UPDATE; data e hora (`2026-11-30 23:59:59`) e acentos preservados |
| Limpeza | Os 2 containers, a imagem do ensaio e os segredos fictícios foram apagados. A 8543, o `pulso-mysql` e os outros projetos não foram tocados |

**CT105, 08/12/2026:**
- 16h39: `primeira-vez.sh` rodado pelo Bruno, com a senha do deploy, até o fim. MySQL 8.4.13, Node 24.22.1, fuso de
  Brasília, segredos no lugar e sudo curto instalado.
- 16h40: `enviar.ps1` instalou o pacote `pulso-20261208-185359-395bd56`, com as 24 migrações. O banco ficou só com a
  instalação. Memória: 21% (Pulso 52 MB, MySQL 153 MB).
- Pelo endereço público: `https://pulso.gruposerbom.com.br/health/live` responde 200 com certificado válido, HSTS de 1
  ano, `/api/ambiente` = `checkpoint-e9.5-approved`, e o login fictício dá 401.
- IP do proxy do firewall, medido com `ss` durante os acessos públicos: **10.210.0.4**, o mesmo do CT101. Ele vai para
  `PULSO_TRUST_PROXY`, com `PULSO_LOGIN_LIMITE_POR_IP=30`, como na 8543. A troca no `.env` do servidor pede a senha do
  deploy; a cópia local dos segredos já está atualizada.

**Mudança dos dados, 08/12/2026, 16h42–16h57** (só totais):

| Passo | Resultado |
|---|---|
| 1. Sem uso na 8543 | Duas leituras (16h42 e 16h52) com a conta do app, em sessão READ ONLY, iguais: 44 tabelas, 254 linhas, `840536ae…` (**A**) |
| 2. Cópia antes (8543) | `pulso_homolog-20261208-165258` (`62f4805f…`); o teste de restauração da 8543 deu OK, com 254 = 254 |
| 3. Conferência | MySQL 8.4.11 descartável na estação: `840536ae…`, igual tabela a tabela; descartável apagado |
| 4. Transferência | O mesmo sha256 `62f4805f…` nos dois lados |
| 5. Carga (o Bruno, com a senha: `carga-mudanca.sh`) | Restauração de teste no CT105 com `840536ae…`; carga sobre o banco recém-instalado com `840536ae…`, **igual a A**; proxy `10.210.0.4` e limite de login por IP 30 ajustados |
| 6. Subida | O serviço no ar; pelo endereço público, 200, certificado válido, `checkpoint-e9.5-approved` |
| 7. Cópia depois | `pulso_homolog-20261208-165735-depois-mudanca` (`d48919ec…`), baixada para `C:\Users\bsnovais\pulso-backups\servidor\` com o sha256 conferido |
| Memória | 23% (Pulso 46 MB, MySQL 176 MB) |

A 8543 continua no ar e intacta, sem uso, até o aceite do Bruno. A cópia transferida foi apagada do `/tmp` do CT105.

**Para conferir no CT105:** no container de ensaio, o `deploy` não consegue rodar `systemctl is-active pulso` sem sudo,
porque não há D-Bus. No Ubuntu normal do CT105, isso funciona.

## 8. Pedidos

**Henrique (Lustoza):**
- proxy HTTPS de `pulso.gruposerbom.com.br` para `http://10.108.0.8:5190`, com Let's Encrypt e HSTS;
- a porta 5190 aberta só para o firewall e para a VPN;
- as saídas do CT105 para `repo.mysql.com`, `deb.nodesource.com` e o espelho do Ubuntu. O Pulso não manda e-mail, então a 587
  não é necessária;
- o IP do proxy como o CT105 o vê. Ou conferimos com `ss` no primeiro acesso, como no PeopleFlow.

**DNS:** o CNAME `pulso.gruposerbom.com.br → lustoza-vpn.ddns.com.br` no Registro.br e no `SRVANG-AD01`.

**Bruno:** a chave pública no `authorized_keys` do `deploy`, a senha do `deploy` nos passos marcados, a janela da mudança e o
aceite.

## 9. Entregas e aprovação

1. **Este plano**: aprovação do Bruno.
2. **Scripts e ensaio** (seção 7), com `npm run ci` verde, revisão independente e a Trilha de Validação curta em
   `docs/auditoria/servidor-lustoza.md`.
3. **Primeira vez no CT105:** pacote instalado, banco só com as migrações, firewall e DNS conferidos.
4. **Mudança dos dados** (seção 6), na janela que o Bruno marcar.
5. **Aceite** → merge na `main`, tag `checkpoint/servidor-lustoza-approved`, e o Guia do Pedro com o endereço novo.
