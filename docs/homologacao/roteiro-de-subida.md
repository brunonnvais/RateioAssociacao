# Pulso — Guia de instalação da homologação (TI)

Versão para o TI do Grupo Serbom. Este texto também gera o documento **Guia-de-instalacao-Pulso-TI.docx** que vai no
pacote (`npm run guias:docx`). Responsável pelo sistema: **Bruno Novais** (TI). Dúvidas sobre o pacote: com o Bruno.

> **Caminho até a produção** (Bruno, 17/11/2026; `docs/planos/cronograma-homologacao-producao.md`):
>
> 1. **Homologação local**, na estação do Bruno (`https://10.100.2.52:8543`, seção 12), atualizada pelo passo 9 a cada versão
>    aprovada.
> 2. **Testes e aprovação do Pedro**, pela rede.
> 3. **Pedido de servidor à TI**, só depois da aprovação do Pedro, com os requisitos da seção 13.
> 4. **O Henrique (TI) publica o pacote aprovado** no servidor, pelos passos 1 a 8 deste guia.

> **Regras que valem do primeiro ao último dia**
>
> 1. **Nenhum dado real** entra antes da **cópia de segurança com a restauração testada** (passo 6).
> 2. **Nenhuma senha** ou chave vai para e-mail, chat, print, documento ou chamado. O sistema gera as dele no próprio servidor.
> 3. **Só a porta 8543** (HTTPS) fica aberta na rede interna. Banco e aplicação ficam fechados dentro do Docker.
> 4. **Nunca** rode `docker compose down -v`: o `-v` **apaga o banco**. Para parar, use `docker compose stop`.
> 5. **O banco da homologação não vira o de produção.** A produção sobe num banco **novo**, com o cadastro real conferido, e o
>    primeiro mês aberto lá é o **primeiro mês real de uso** (DA-65, a definir com o negócio).

## 0. O que o TI entrega antes da instalação

| # | O que | Para quê |
|---|---|---|
| T1 | **Servidor ou máquina** dedicada (enquanto o servidor não chega, veja a **seção 12**, "Homologação provisória numa estação Windows"), ligada 24 h nos dias de teste, 4 núcleos, **no mínimo 16 GB de RAM no total, sendo pelo menos 8 GB livres para o Pulso** (ver a **seção 13**), 40 GB livres, **sem suspensão automática**. **Preferível: Linux com Docker Engine e Docker Compose v2**, que sobe sozinho como serviço (comandos no apêndice "Linux"). Com **Windows 10/11 Pro e Docker Desktop**: o Docker Desktop só sobe **depois que alguém entra no Windows**, então é preciso marcar "Start Docker Desktop when you sign in" e deixar a sessão do usuário de serviço **sempre aberta** (ou com entrada automática). Sem isso, depois de um reinício o sistema e a cópia das 02:00 ficam parados. O Docker Desktop não roda em Windows Server | Rodar o sistema |
| T2 | **Nome fixo** na rede interna (ex.: `pulso-homolog`) e **IP fixo**. O `PULSO_ENDERECO` do `.env` tem de ser esse endereço: se o IP mudar, o sistema recusa o login ("Origem da requisição não permitida"). Homologação provisória: IP `10.100.2.52` reservado no DHCP para a estação pelo Bruno (TI) em 17/11/2026, **a confirmar** | Endereço de quem testa e do certificado |
| T3 | **Certificado HTTPS** para esse nome (da autoridade interna da empresa): os arquivos `cert.pem` e `key.pem` | Conexão segura. Sem ele, o sistema gera um certificado próprio e o navegador mostra um aviso |
| T4 | **Firewall**: entrada **só na TCP 8543**, só da rede interna | Só o HTTPS fica visível |
| T5 | **Pasta para as cópias de segurança** (local, ex.: `D:\copias\pulso`), incluída no backup da empresa, com guarda de 14 dias | Cópia diária cifrada |
| T6 | **Cofre de senhas** da empresa para guardar a **chave da cópia** | Sem a chave, nenhuma cópia pode ser restaurada |
| T7 | **Quem administra** a máquina (nomes) | Saber quem pode ver o banco e o `.env` |

## 1. Receber e conferir o pacote

O pacote é a pasta **`Pulso-homologacao`**, entregue pelo Bruno. A máquina não precisa de internet. Conteúdo:

| Item | O que é |
|---|---|
| `imagens\pulso.tar` e `imagens\mysql.tar` | O sistema e o banco, prontos |
| `docker-compose.homolog.yml` | Como os serviços sobem. Não editar |
| `.env.homolog.exemplo` | Modelo das configurações. Só nomes e valores padrão, nenhuma senha |
| `certificado\` | Onde vão o `cert.pem` e o `key.pem` da empresa |
| `logo\` | Opcional: o logo dos documentos |
| `primeiro-acesso\` | Usada uma vez, pela equipe do Pulso (passo 7) |
| `backup\` e `mysql-init\` | Scripts do banco e da cópia. Não editar |
| `SHA256SUMS.txt` e `VERSAO.txt` | O resumo de cada imagem e a versão do pacote |

1. Copie a pasta para o servidor, por exemplo `D:\pulso\Pulso-homologacao`.
2. Abra o **PowerShell** nessa pasta e confira as imagens. O resultado tem de ser **igual** ao do arquivo `SHA256SUMS.txt`:

   ```powershell
   Get-FileHash imagens\pulso.tar, imagens\mysql.tar -Algorithm SHA256 | Format-Table Hash, Path
   Get-Content SHA256SUMS.txt
   ```

   Se algum resumo for diferente, o arquivo chegou com defeito: **não instale** e peça o pacote de novo.

## 2. Carregar as imagens

```powershell
docker load -i imagens\pulso.tar
docker load -i imagens\mysql.tar
```

Cada comando termina com `Loaded image: ...`.

## 3. Configurar

1. Copie o modelo para `.env`, na mesma pasta:

   ```powershell
   Copy-Item .env.homolog.exemplo .env
   notepad .env
   ```

2. Preencha **só** estes valores:
   - `PULSO_ENDERECO`: o endereço do sistema, com `https` e a porta 8543. Exemplo: `https://pulso-homolog:8543`. Tem de ser
     **exatamente** o endereço que as pessoas vão digitar.
   - `PULSO_BACKUP_PASTA`: a pasta das cópias do item T5. Exemplo: `D:\copias\pulso`. A pasta precisa existir.
   - `PULSO_BACKUP_HORA` e `PULSO_BACKUP_DIAS`: já vêm com 02:00 e 14 dias. Mude só se precisar.
   - `PULSO_BACKUP_ALERTA_HORAS`: já vem com 26 (o alerta de cópia atrasada do passo 6.1). Mude só se o Bruno pedir.
   - `PULSO_LOGIN_LIMITE_POR_IP`: já vem com 30. **Não mude agora**: o valor certo sai da conferência do passo 4.1.
3. Copie o certificado da empresa para a pasta `certificado`, com os nomes **`cert.pem`** (o certificado) e **`key.pem`** (a
   chave).
4. **Não** escreva senhas no `.env`: não há campo para elas.

## 4. Subir

```powershell
docker compose up -d
docker compose ps -a
```

- Na primeira vez, o sistema faz sozinho:
  - **gera as senhas e chaves** no próprio servidor, num volume interno do Docker;
  - **cria o banco**;
  - **aplica as atualizações do banco** (migrações), no serviço `migracao`;
  - dá a cada serviço **só as senhas que ele usa** (o sistema não recebe a senha da conta que muda a estrutura do banco).
- Espere 1 a 2 minutos. Em `docker compose ps -a`, os serviços `mysql`, `app`, `https` e `copia-seguranca` ficam **running**
  (o `mysql`, **healthy**). Os serviços `segredos` e `migracao` aparecem como **exited (0)**: é o certo, eles só rodam na
  subida (`migracao` aplica as atualizações do banco e termina).
- Abra no navegador o endereço do `PULSO_ENDERECO`. A tela de login aparece com a faixa **HOMOLOGAÇÃO** e a versão do pacote
  (a mesma do `VERSAO.txt`).
- Se não subir, veja o motivo com `docker compose logs migracao app` e o passo 10.

### 4.1 Conferir o IP que chega ao sistema (uma vez, com o Bruno)

Senhas erradas demais fazem o sistema pedir uma **espera crescente** (1 s, 2 s, 4 s… até 1 min), contada por usuário e
também por IP. Em algumas instalações (Docker Desktop no Windows, por exemplo) **todas as máquinas chegam com o mesmo IP**; aí
o limite por IP não identifica ninguém e precisa ser desligado. Para saber:

1. Em duas máquinas **diferentes** da rede, veja o IP de cada uma (`ipconfig`, linha "Endereço IPv4") e anote.
2. Em cada uma, abra o endereço do sistema e entre com uma senha **errada de propósito**, uma vez.
3. No servidor, na pasta do pacote:

   ```powershell
   docker compose logs app --since 15m | Select-String 'Login recusado'
   ```

   Cada linha traz `"ip":"..."` (o log não traz o usuário digitado nem a senha).
4. Compare:
   - **Aparecem os IPs anotados, um em cada linha:** está certo. Deixe `PULSO_LOGIN_LIMITE_POR_IP=30`.
   - **As duas linhas trazem o mesmo IP**, que não é o de nenhuma das máquinas (ex.: `172.…`, `192.168.65.…`): o IP não é
     confiável. No `.env`, ponha `PULSO_LOGIN_LIMITE_POR_IP=0` e rode `docker compose up -d`. O limite por usuário continua.
     Avise o Bruno: a solução definitiva é o servidor Linux com Docker Engine, a porta em modo host, ou o HTTPS num proxy da
     própria máquina que repasse o IP real.

## 5. Guardar a chave da cópia de segurança

```powershell
docker compose run --rm chave-da-copia
```

- Copie a chave mostrada **direto para o cofre de senhas da empresa** (T6), com o nome "Pulso — chave da cópia
  de segurança (homologação)".
- Não cole a chave em outro lugar. **Sem ela, nenhuma cópia pode ser restaurada.**

## 6. Testar a cópia e a restauração (antes de qualquer dado real)

```powershell
docker compose run --rm copia-agora
docker compose run --rm testar-restauracao
```

- O primeiro gera uma cópia cifrada na pasta `PULSO_BACKUP_PASTA` (arquivo `pulso_homolog-AAAAMMDD-HHMMSS.sql.gz.enc`).
- O segundo restaura a cópia mais nova num banco temporário, confere e apaga o temporário. Ele termina **sem erro**.
- Avise o Bruno com a data e a hora do teste. **Só depois** disso o sistema recebe dados reais.
- A cópia automática roda todo dia no `PULSO_BACKUP_HORA` e guarda `PULSO_BACKUP_DIAS` dias.

### 6.1 Alerta de cópia atrasada (mais de 26 h sem cópia)

Uma cópia que não acontece não aparece em lugar nenhum por conta própria. Em 10/11/2026 a estação ou o Docker estavam
desligados às 02:00, e ninguém soube. Por isso há duas conferências:

1. **Dentro do sistema:** o serviço de cópia grava, na pasta das cópias, o arquivo **`pulso-copia-status.txt`**, atualizado
   a cada hora e a cada cópia. A primeira linha diz a situação:
   - `situacao=OK`: há cópia com menos de 26 h;
   - `situacao=ATRASADA`: nenhuma cópia nas últimas 26 h;
   - `situacao=SEM_COPIA`: a pasta não tem nenhuma cópia;
   - `situacao=FALHA`: a última tentativa de cópia falhou.

   A mudança de situação também vai para o log: `docker compose logs copia-seguranca`. Esse arquivo vai junto para a rede
   na cópia das 03:00 (seção 12).
2. **De fora do Docker** (o que pega a estação ou o Docker desligados, quando nada lá dentro roda): o script
   **`backup\conferir-copia.ps1`** olha a data das próprias cópias na **pasta de rede** para onde elas vão (seção 12):

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\backup\conferir-copia.ps1 -Pasta \\servidor\copias\pulso
   ```

   Ele escreve uma linha e termina com um código:
   - **0 (OK)**: há cópia com menos de 26 h e a última tentativa não falhou;
   - **1 (ALERTA)**: nenhuma cópia com menos de 26 h, a pasta sem cópias, ou a última tentativa falhou;
   - **2 (ERRO)**: não conseguiu ler a pasta. Também é alerta.

   O TI liga esse código ao **monitoramento** que já usa, ou a uma **tarefa agendada** de hora em hora, de preferência
   **numa outra máquina** que enxergue a pasta de rede (o servidor de arquivos, por exemplo). Só o
   `conferir-copia.ps1` vai para essa máquina; nada mais do pacote (nem o `.env`, nem a chave). Quem recebe o alerta é combinado com o Bruno.
3. **Teste do alerta** (uma vez, depois do passo 6): rode o comando do item 2 e confira `OK` e o código 0
   (`$LASTEXITCODE`). Depois rode com `-LimiteHoras 1` às 03:30 ou mais tarde (a cópia é das 02:00) e confira `ALERTA` e o
   código 1: é o que o monitoramento vai receber.

## 7. Os dois primeiros administradores (com a equipe do Pulso)

Este passo é da equipe do Pulso, junto com o TI, **uma vez**. Quem pede uma mudança não pode aprová-la, por isso são duas
pessoas.

```powershell
docker compose run --rm primeiro-acesso `
  --email <e-mail do 1º administrador> --perfis ADMIN --arquivo /saida/admin-1.txt `
  --email <e-mail do 2º administrador> --perfis ADMIN --arquivo /saida/admin-2.txt
```

- **Antes** do comando, deixe a pasta `primeiro-acesso` acessível só aos administradores da máquina (T7). No PowerShell, como
  administrador, na pasta do pacote:

  ```powershell
  icacls primeiro-acesso /inheritance:r /grant:r "Administradores:(OI)(CI)F" "SYSTEM:(OI)(CI)F"
  ```

  (Em inglês, o grupo se chama `Administrators`.)
- Cada arquivo em `primeiro-acesso\` tem a **senha provisória** de uma pessoa, que vale **24 h**. **A própria pessoa** abre o
  seu arquivo **no servidor**, com o TI ao lado, faz o primeiro acesso e troca a senha. A senha não é impressa, copiada nem
  enviada.
- **Apague os dois arquivos no mesmo dia**, depois do primeiro acesso.
- Passaram as 24 h sem o primeiro acesso? Gere outra senha provisória:
  `docker compose run --rm primeiro-acesso --renovar <e-mail> --arquivo /saida/admin-1-nova.txt`.
- Os demais usuários são criados pela tela "Usuários", pelos administradores, com a aprovação do outro.

### 7.1 Um administrador esqueceu a senha (recuperação pelo comando)

O sistema não tem "esqueci a senha". Quando um **administrador ativo** esquece a senha, o TI, junto com a pessoa, gera uma
senha provisória nova pelo comando (DA-79). Primeiro **simule**: o comando confere tudo e não grava nada.

```powershell
docker compose run --rm --no-deps primeiro-acesso --recuperar <e-mail do administrador> --arquivo /saida/recuperacao-AAAAMMDD.txt
```

Se a simulação disser que a pessoa é administrador ativo, repita com `--confirmar` no fim:

```powershell
docker compose run --rm --no-deps primeiro-acesso --recuperar <e-mail do administrador> --arquivo /saida/recuperacao-AAAAMMDD.txt --confirmar
```

- **A senha provisória:** vai para o arquivo novo em `primeiro-acesso\`, nunca para a tela, e vale 24 h.
  - O comando recusa um nome de arquivo que já existe.
  - A senha anterior deixa de valer e as sessões abertas caem.
- **Quem pode ser recuperado:** só administrador ativo. Para outro perfil, um administrador gera a senha provisória na tela
  "Usuários".
- **Primeiro acesso:** a própria pessoa abre o arquivo no servidor, entra, troca a senha, e o arquivo é **apagado no mesmo dia**,
  como no passo 7.
- **Registro:** a recuperação vai para a trilha ("comando de recuperação no servidor"). **Cada administrador** vê, no próximo
  acesso, o aviso "A senha de … foi recuperada pelo comando do servidor em …", até clicar em "Entendi".
- **Por que `--no-deps`:** o banco já está no ar e atualizado, então não é preciso rodar de novo a preparação nem a migração.
- **Se aparecer "O BANCO JÁ FOI ALTERADO… a senha nova não pôde ser gravada":** a senha anterior já não vale. Rode o comando
  de novo, com `--confirmar` e **outro** nome de arquivo.

### 7.2 Criar um usuário pelo comando (só homologação, sem segundo administrador ativo)

Na homologação, sem o segundo administrador, ninguém aprova o pedido de criação feito pela tela (quem pede não aprova). Por
isso, o TI cria a pessoa pelo comando (DA-80). Primeiro **simule**:

```powershell
docker compose run --rm --no-deps primeiro-acesso --criar-usuario <e-mail> --nome "<nome>" --perfis OPERADOR,DIRETORIA --arquivo /saida/<pessoa>-AAAAMMDD.txt
```

Se a simulação disser "seria criado", repita com `--confirmar` no fim.

- **Recusa:** perfil inexistente ou inativo, o perfil ADMIN (administrador só pela tela) e a soma de perfis que a segregação
  barra (DA-41). Um usuário por vez.
- **A senha provisória:** vai para o arquivo novo em `primeiro-acesso\`, nunca para a tela, e vale 24 h. O comando diz a hora
  em que vence (em UTC; no horário de Brasília, 3 horas a menos).
- **Primeiro acesso:** a pessoa recebe a senha do TI, entra, troca a senha, e o arquivo é **apagado no mesmo dia**.
- **Se vencer antes do 1º acesso:** `--renovar <e-mail> --arquivo /saida/<arquivo novo>.txt`.
- **Registro:** a criação vai para a trilha ("comando de criação no servidor (TI)", com o nome da pessoa). **Cada
  administrador** vê, no próximo acesso, o aviso "Usuário … criado pelo comando do servidor em …", até clicar em "Entendi".
- **Na produção, o comando recusa** até a DA-80 ser reavaliada (junto com a DA-76).

## 8. Logo dos documentos (opcional)

1. Copie o arquivo do logo (PNG ou JPEG) para a pasta `logo`.
2. No `.env`, escreva só o nome do arquivo em `PULSO_LOGO_ARQUIVO` (ex.: `PULSO_LOGO_ARQUIVO=logo-associacao.png`).
3. Rode `docker compose up -d`.

Sem isso, os documentos saem com o logo que vem no sistema. Um documento já emitido não muda: o logo novo vale para as próximas
emissões.

## 9. Atualizar para uma versão nova

> **Pacote com defeito, nunca instalado:** `checkpoint-e9.0.1-approved` (o `qa-credentials.js` ficou fora da imagem, e o comando
> `primeiro-acesso` não roda). Não instale esse pacote; use o da E9.0.2 ou um mais novo.

> **Pacotes de antes do Pulso (E8):** a atualização a partir de um pacote com o nome antigo do sistema **não se aplica** — os nomes do banco, das contas e dos volumes mudaram e nenhum desses pacotes foi instalado. Instale o pacote do Pulso do zero (passos 1 a 8). Este passo vale de um pacote do Pulso para outro.

1. Faça uma cópia e teste a restauração **antes**:

   ```powershell
   docker compose run --rm copia-agora
   docker compose run --rm testar-restauracao
   ```

   Anote o nome do arquivo da cópia: é para onde se volta se algo der errado.
2. Receba a pasta do pacote novo e confira o `SHA256SUMS.txt` **dela** (passo 1).
3. Carregue as imagens novas (passo 2).
4. Copie **tudo** do pacote novo por cima da pasta instalada, **menos**:
   - o `.env`;
   - as pastas `certificado`, `logo` e `primeiro-acesso`.

   (Assim entram o compose, os scripts, o `VERSAO.txt`, o guia e qualquer pasta nova da versão.)
5. Compare o seu `.env` com o `.env.homolog.exemplo` **novo**. Se houver uma linha nova, copie-a para o `.env` e preencha.
   O pacote novo avisa nas notas da versão quando houver.
   - **Confira o `PULSO_ENDERECO`:** ele tem de ser o endereço que as pessoas usam hoje para abrir o sistema (nome ou IP desta
     máquina, com a porta). Se o IP mudou (por exemplo, por DHCP), o login é recusado com "Origem da requisição não
     permitida". No PowerShell, `Get-NetIPAddress -AddressFamily IPv4` mostra os IPs da máquina. Se for diferente, corrija só
     essa linha antes do passo 6 e peça ao TI a reserva do IP (T2).
   - **Desde a E9.4.1** existe a linha opcional `PULSO_HOMOLOG_AUTOAPROVACAO`. Com 1, quem pede pode aprovar o próprio
     pedido, só na homologação (DA-83). Sem a linha, ou com 0, nada muda. **Na produção, nunca:** o sistema não sobe com 1.
   - **Desde a E9.1**, cada recusa por origem fica no log com a origem recebida e a esperada (só esquema, host e porta):
     `docker compose logs app | Select-String "Origem da requisição"` mostra `origemRecebida` e `origemEsperada`.
6. Rode `docker compose up -d`. O serviço `migracao` aplica sozinho as atualizações do banco e o sistema sobe.
   - Toda atualização do banco é testada antes, sobre uma base com dados, para não perder nada (regra DA-50).
   - A pasta `mysql-init` **só roda na primeira instalação** (com o banco vazio): uma conta ou permissão nova do banco, se um
     dia houver, vem num passo próprio nas notas da versão.
7. Reinicie o serviço de cópia:

   ```powershell
   docker compose restart copia-seguranca
   ```

   Quando a configuração desse serviço não muda, o `up -d` não o reinicia, e ele continuaria rodando o agendador da versão
   anterior. Confira com `docker compose logs --timestamps --tail 3 copia-seguranca`: uma das linhas é "Cópia de segurança
   diária…", com a hora de agora. Logo depois dela pode vir a situação da cópia (por exemplo "Cópia em dia…", do alerta do
   passo 6.1): é normal. Se a linha "Cópia de segurança diária…" não aparecer ou tiver hora antiga, rode o `restart` de novo;
   se continuar, mande as linhas ao Bruno.
8. Confira no navegador a versão nova na faixa **HOMOLOGAÇÃO**. É a mesma do `VERSAO.txt` novo.

**Se a atualização falhar** (o `migracao` termina com erro, ou o sistema não sobe):
1. **Não rode de novo** e não mexa no banco.
2. Rode `docker compose stop` e mande ao Bruno as linhas de `docker compose logs migracao app`.
3. A volta é com o Bruno, que tem a chave do cofre:
   - restaurar a cópia do item 1 num banco novo;
   - voltar a pasta e as imagens da versão anterior.

   As atualizações do banco no MySQL não se desfazem sozinhas, por isso a cópia testada do item 1 é obrigatória.

## 10. Operação do dia a dia e problemas comuns

| Situação | O que fazer |
|---|---|
| Parar o sistema | `docker compose stop`. Para voltar, `docker compose start` ou `docker compose up -d` |
| O servidor reiniciou | No Linux, nada: o Docker volta sozinho e os serviços também. No Windows, o Docker Desktop só volta quando o usuário de serviço entra (T1). Confira com `docker compose ps -a` |
| Ver o que aconteceu | `docker compose logs app --tail 100` (o log não tem senha nem dado pessoal) |
| "As migrações falharam: o sistema não subiu" | Não mexa no banco. Envie ao Bruno as linhas do `docker compose logs migracao` |
| O navegador avisa do certificado | Falta o `cert.pem`/`key.pem` da empresa (passo 3) ou o `PULSO_ENDERECO` não bate com o nome do certificado |
| "Origem da requisição não permitida" | O endereço digitado é diferente do `PULSO_ENDERECO`. Use exatamente o do `.env` |
| A cópia diária não aparece na pasta | `docker compose logs copia-seguranca`. Confira se a pasta do `PULSO_BACKUP_PASTA` existe |
| Alerta de cópia atrasada (`pulso-copia-status.txt` diferente de `OK`, ou o `conferir-copia.ps1` terminou com 1 ou 2) | Confira se a estação e o Docker estão ligados (`docker compose ps -a`) e veja `docker compose logs copia-seguranca --timestamps --tail 50`. Faça uma cópia na hora: `docker compose run --rm copia-agora`. Se a cópia existe na estação mas não na rede, confira a tarefa agendada das 03:00 (seção 12). Avise o Bruno |
| Restaurar uma cópia de verdade | Só com o Bruno: precisa da chave do cofre (passo 5) |

**Nunca:**
- `docker compose down -v` (apaga o banco);
- editar os arquivos do volume `segredos`;
- abrir as portas 5190 ou 3306 no firewall;
- copiar o `.env` ou a chave para fora da máquina.

## 11. Segunda instalação na mesma máquina (só se o Bruno pedir)

Usada para testar um mês à parte, por exemplo ago/2026 (roteiro de teste com dados reais, seção 3). É uma **instalação
completa**, com banco, cópia e administradores próprios, ao lado da primeira:

1. Copie o pacote para **outra pasta** (ex.: `D:\pulso\Pulso-homologacao-ago`) e siga os passos 1 a 7 nela.
2. No `.env` dessa pasta, além do passo 3:
   - `COMPOSE_PROJECT_NAME=pulso-homologacao-ago` (outro nome: assim nada se mistura com a primeira instalação);
   - `PULSO_PORTA=8643` (outra porta);
   - `PULSO_ENDERECO=https://pulso-homolog:8643` (com a mesma porta);
   - `PULSO_BACKUP_PASTA` numa pasta **própria** (ex.: `D:\copias\pulso-ago`).
3. Libere no firewall a TCP **8643**, só da rede interna, só enquanto durar o teste.
4. Os administradores são **pessoas reais** (passo 7). Nenhum usuário fictício.
5. Terminado o teste, avise o Bruno antes de desligar. Os dados dessa instalação seguem as mesmas regras da primeira.

## 12. Homologação numa estação Windows (até a aprovação do Pedro)

A homologação fica na estação do Bruno até o Pedro aprovar; só depois o servidor é pedido à TI (seção 13). A instalação é
numa estação Windows 10/11 Pro com Docker Desktop. Os passos são os mesmos (1 a 11); estes cuidados são
**obrigatórios**, porque o Docker Desktop **só sobe depois que alguém entra no Windows** (achado M4 da revisão da E7):

| ✓ | Cuidado | Por quê |
|---|---|---|
| ☐ | **Licença do Docker Desktop**: o TI confere se a empresa precisa da assinatura paga da Docker (empresa grande precisa) | Uso comercial |
| ☐ | Uma estação **só para isso**: sem uso pessoal, sem outro sistema, num lugar com acesso controlado | O dado real fica nela |
| ☐ | **Usuário de serviço** próprio, com **entrada automática** no Windows; no Docker Desktop, "Start Docker Desktop when you sign in" marcado | Depois de um reinício, o sistema e a cópia das 02:00 voltam sozinhos |
| ☐ | **Bloqueio de tela** depois da entrada automática (a sessão fica aberta, mas bloqueada) | Ninguém usa a sessão aberta |
| ☐ | **Disco cifrado** (BitLocker) | A estação pode ser levada |
| ☐ | **Sem suspensão nem hibernação**, ligada 24 h nos dias de teste (inclusive à noite: a cópia é às 02:00) | O sistema e a cópia param se a estação dormir |
| ☐ | **Atualizações do Windows** com reinício só fora do horário de teste | Um reinício no meio do teste derruba o sistema |
| ☐ | **Cópias também fora da estação**: `PULSO_BACKUP_PASTA` numa pasta **local** (ex.: `D:\copias\pulso`; o Docker Desktop não enxerga unidade de rede mapeada nem caminho `\\servidor\pasta`) e uma **tarefa agendada** do Windows, às 03:00, que copia essa pasta para uma pasta de rede incluída no backup da empresa (ex.: `robocopy D:\copias\pulso \\servidor\copias\pulso /E`). Confira no dia seguinte que o arquivo da noite chegou à rede | Se a estação falhar, a cópia sobrevive |
| ☐ | **Alerta de cópia atrasada** (passo 6.1): o `conferir-copia.ps1` rodando de hora em hora **numa outra máquina**, apontado para a pasta de rede, com o código de saída ligado ao monitoramento do TI. Teste do alerta feito | Se a estação ou o Docker estiverem desligados às 02:00, alguém fica sabendo (em 10/11/2026 ninguém soube) |
| ☐ | Firewall: entrada **só na TCP 8543**, só da rede interna (como no T4) | Só o HTTPS fica visível |
| ☐ | Depois de cada reinício: `docker compose ps -a` (passo 4) | Confirma que voltou |
| ☐ | **Conferir o IP que chega** (passo 4.1). No Docker Desktop, o mais provável é todas as máquinas chegarem com o mesmo IP | Senão, poucas senhas erradas de alguém fazem todos esperarem |

Todas as regras do início deste guia continuam valendo (cópia testada antes de dado real, nenhuma senha em e-mail ou chat).

**Quando o servidor chegar:** instalação **nova** no servidor (passos 1 a 7). Se os dados da estação forem levados, é pela
cópia de segurança, restaurada **com o Bruno** (que tem a chave do cofre); se não, o teste recomeça no servidor. A decisão é do
Bruno, na hora. Depois, a estação é desligada do teste: `docker compose stop`, e o Bruno combina com o TI o que fazer com o
disco.

## 13. Requisitos para o pedido de servidor (após a aprovação do Pedro)

O que vai no pedido de servidor à TI, **depois da aprovação do Pedro**. O Henrique (TI) sobe nele o pacote aprovado, pelos
passos 1 a 8. A produção está prevista para jan/2027.

| ✓ | Requisito | Por quê |
|---|---|---|
| ☐ | **Servidor ou máquina virtual dedicada ao Pulso**, sem dividir com outras homologações ou sistemas | Outro sistema na mesma máquina disputa memória e processador com o Pulso, e uma falha dele derruba os dois |
| ☐ | **No mínimo 16 GB de RAM no total, sendo pelo menos 8 GB livres para o Pulso** (Docker, MySQL e a aplicação Node), além do que o sistema operacional usa | Medição de 16/11/2026 na estação da homologação provisória: **97% da memória em uso** (15,7 GB no total, com 340 a 470 MB livres), o **WSL/Docker ocupando cerca de 12 GB** com as homologações de vários sistemas, e **três avisos de pouca memória** do Windows (evento 2004) em 30 dias. Nesse período, o servidor de teste do Pulso caiu sem mensagem três vezes (13/11 e duas em 16/11) |
| ☐ | **Certificado HTTPS da empresa** (ou da autoridade certificadora interna): `cert.pem` e `key.pem` na pasta `certificado` | Em produção, o proxy **não sobe** sem ele, nem com um certificado autoassinado; mostra a mensagem e espera 1 minuto antes de tentar de novo |

Os outros itens da seção 0 (nome e IP fixos, firewall só na 8543, pasta das cópias no backup da empresa, cofre da chave, quem
administra a máquina) continuam valendo. **Preferível:** Linux com Docker Engine (apêndice), que sobe sozinho como serviço.

## Apêndice: Linux (Docker Engine)

Os passos são os mesmos, com estes comandos no lugar dos do PowerShell (na pasta do pacote, por exemplo
`/opt/pulso/Pulso-homologacao`):

| Passo | No Linux |
|---|---|
| 1. Conferir as imagens | `sha256sum -c SHA256SUMS.txt` (as duas linhas terminam com `OK`) |
| 2. Carregar | `docker load -i imagens/pulso.tar` e `docker load -i imagens/mysql.tar` |
| 3. Configurar | `cp .env.homolog.exemplo .env` e `nano .env`. Caminhos no formato do Linux (ex.: `PULSO_BACKUP_PASTA=/srv/copias/pulso`) |
| 7. Primeiros administradores | Antes: `sudo chown 1000:1000 primeiro-acesso && sudo chmod 700 primeiro-acesso` (o sistema roda com o usuário 1000 e grava ali). No comando, a linha continua com `\` no fim, não com o acento grave |
| 9. Atualizar | **Na pasta do pacote novo**: `find . -mindepth 1 -maxdepth 1 ! -name .env ! -name certificado ! -name logo ! -name primeiro-acesso -exec cp -a -t /opt/pulso/Pulso-homologacao {} +` (copia tudo para a pasta instalada, menos o `.env` e as três pastas; só usa comandos que vêm em qualquer Linux) |

O serviço do Docker sobe sozinho com a máquina (`sudo systemctl enable docker`). Os serviços do sistema voltam com ele.

Todos os arquivos de texto do pacote vêm com o fim de linha do Linux. Se um arquivo for aberto e salvo no Windows antes de ir
para o servidor, confira com `grep -rlI $'\r' .` (não pode listar nada).
