# Rateio da Associação — Guia de instalação da homologação (TI)

Versão para o TI do Grupo Serbom. Este texto também gera o documento **Guia-de-instalacao-Rateio-TI.docx** que vai no
pacote (`npm run guias:docx`). Responsável pelo sistema: **Bruno Novais** (TI). Dúvidas sobre o pacote: com o Bruno.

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
| T1 | **Servidor ou máquina** dedicada, ligada 24 h nos dias de teste: Windows 10/11 Pro com **Docker Desktop**, ou Linux com **Docker Engine** e Docker Compose v2 (o Docker Desktop não roda em Windows Server), 4 núcleos, 8 GB de RAM, 40 GB livres, **sem suspensão automática** | Rodar o sistema |
| T2 | **Nome fixo** na rede interna (ex.: `rateio-homolog`) e **IP fixo** | Endereço de quem testa e do certificado |
| T3 | **Certificado HTTPS** para esse nome (da autoridade interna da empresa): os arquivos `cert.pem` e `key.pem` | Conexão segura. Sem ele, o sistema gera um certificado próprio e o navegador mostra um aviso |
| T4 | **Firewall**: entrada **só na TCP 8543**, só da rede interna | Só o HTTPS fica visível |
| T5 | **Pasta para as cópias de segurança** (local, ex.: `D:\copias\rateio`), incluída no backup da empresa, com guarda de 14 dias | Cópia diária cifrada |
| T6 | **Cofre de senhas** da empresa para guardar a **chave da cópia** | Sem a chave, nenhuma cópia pode ser restaurada |
| T7 | **Quem administra** a máquina (nomes) | Saber quem pode ver o banco e o `.env` |

## 1. Receber e conferir o pacote

O pacote é a pasta **`Rateio-homologacao`**, entregue pelo Bruno. A máquina não precisa de internet. Conteúdo:

| Item | O que é |
|---|---|
| `imagens\rateio.tar` e `imagens\mysql.tar` | O sistema e o banco, prontos |
| `docker-compose.homolog.yml` | Como os serviços sobem. Não editar |
| `.env.homolog.exemplo` | Modelo das configurações. Só nomes e valores padrão, nenhuma senha |
| `certificado\` | Onde vão o `cert.pem` e o `key.pem` da empresa |
| `logo\` | Opcional: o logo dos documentos |
| `primeiro-acesso\` | Usada uma vez, pela equipe do Rateio (passo 7) |
| `backup\` e `mysql-init\` | Scripts do banco e da cópia. Não editar |
| `SHA256SUMS.txt` e `VERSAO.txt` | O resumo de cada imagem e a versão do pacote |

1. Copie a pasta para o servidor, por exemplo `D:\rateio\Rateio-homologacao`.
2. Abra o **PowerShell** nessa pasta e confira as imagens. O resultado tem de ser **igual** ao do arquivo `SHA256SUMS.txt`:

   ```powershell
   Get-FileHash imagens\rateio.tar, imagens\mysql.tar -Algorithm SHA256 | Format-Table Hash, Path
   Get-Content SHA256SUMS.txt
   ```

   Se algum resumo for diferente, o arquivo chegou com defeito: **não instale** e peça o pacote de novo.

## 2. Carregar as imagens

```powershell
docker load -i imagens\rateio.tar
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
   - `RA_ENDERECO`: o endereço do sistema, com `https` e a porta 8543. Exemplo: `https://rateio-homolog:8543`. Tem de ser
     **exatamente** o endereço que as pessoas vão digitar.
   - `RA_BACKUP_PASTA`: a pasta das cópias do item T5. Exemplo: `D:\copias\rateio`. A pasta precisa existir.
   - `RA_BACKUP_HORA` e `RA_BACKUP_DIAS`: já vêm com 02:00 e 14 dias. Mude só se precisar.
3. Copie o certificado da empresa para a pasta `certificado`, com os nomes **`cert.pem`** (o certificado) e **`key.pem`** (a
   chave).
4. **Não** escreva senhas no `.env`: não há campo para elas.

## 4. Subir

```powershell
docker compose up -d
docker compose ps
```

- Na primeira vez, o sistema faz sozinho:
  - **gera as senhas e chaves** no próprio servidor, num volume interno do Docker;
  - **cria o banco**;
  - **aplica as atualizações do banco** (migrações).
- Espere 1 a 2 minutos. Em `docker compose ps`, os serviços `mysql`, `app`, `https` e `copia-seguranca` ficam **running**
  (o `mysql`, **healthy**). O serviço `segredos` aparece como **exited (0)**: é o certo, ele só roda na subida.
- Abra no navegador o endereço do `RA_ENDERECO`. A tela de login aparece com a faixa **HOMOLOGAÇÃO** e a versão do pacote
  (a mesma do `VERSAO.txt`).
- Se não subir, veja o motivo com `docker compose logs app` e o passo 10.

## 5. Guardar a chave da cópia de segurança

```powershell
docker compose run --rm chave-da-copia
```

- Copie a chave mostrada **direto para o cofre de senhas da empresa** (T6), com o nome "Rateio da Associação — chave da cópia
  de segurança (homologação)".
- Não cole a chave em outro lugar. **Sem ela, nenhuma cópia pode ser restaurada.**

## 6. Testar a cópia e a restauração (antes de qualquer dado real)

```powershell
docker compose run --rm copia-agora
docker compose run --rm testar-restauracao
```

- O primeiro gera uma cópia cifrada na pasta `RA_BACKUP_PASTA` (arquivo `ra_homolog-AAAAMMDD-HHMMSS.sql.gz.enc`).
- O segundo restaura a cópia mais nova num banco temporário, confere e apaga o temporário. Ele termina **sem erro**.
- Avise o Bruno com a data e a hora do teste. **Só depois** disso o sistema recebe dados reais.
- A cópia automática roda todo dia no `RA_BACKUP_HORA` e guarda `RA_BACKUP_DIAS` dias.

## 7. Os dois primeiros administradores (com a equipe do Rateio)

Este passo é da equipe do Rateio, junto com o TI, **uma vez**. Quem pede uma mudança não pode aprová-la, por isso são duas
pessoas.

```powershell
docker compose run --rm primeiro-acesso `
  --email <e-mail do 1º administrador> --perfis ADMIN --arquivo /saida/admin-1.txt `
  --email <e-mail do 2º administrador> --perfis ADMIN --arquivo /saida/admin-2.txt
```

- Cada arquivo em `primeiro-acesso\` tem a **senha provisória** de uma pessoa, que vale **24 h**. Entregue **pessoalmente**, a cada
  um o seu.
- No primeiro acesso, o sistema obriga a trocar a senha.
- **Apague os dois arquivos no mesmo dia**, depois do primeiro acesso.
- Os demais usuários são criados pela tela "Usuários", pelos administradores, com a aprovação do outro.

## 8. Logo dos documentos (opcional)

1. Copie o arquivo do logo (PNG ou JPEG) para a pasta `logo`.
2. No `.env`, escreva só o nome do arquivo em `RA_LOGO_ARQUIVO` (ex.: `RA_LOGO_ARQUIVO=logo-associacao.png`).
3. Rode `docker compose up -d`.

Sem isso, os documentos saem com o logo que vem no sistema. Um documento já emitido não muda: o logo novo vale para as próximas
emissões.

## 9. Atualizar para uma versão nova

1. Faça uma cópia antes: `docker compose run --rm copia-agora`.
2. Receba a pasta do pacote novo e confira o `SHA256SUMS.txt` (passo 1).
3. Carregue as imagens novas (passo 2).
4. Na pasta instalada, **substitua só** o `docker-compose.homolog.yml` e as pastas `backup` e `mysql-init` pelos do pacote novo.
   **Mantenha** o `.env` e as pastas `certificado`, `logo` e `primeiro-acesso`.
5. Rode `docker compose up -d`. O sistema aplica sozinho as atualizações do banco.
   - Toda atualização do banco é testada antes, sobre uma base com dados, para não perder nada (regra DA-50).
6. Confira no navegador a versão nova na faixa **HOMOLOGAÇÃO**.

## 10. Operação do dia a dia e problemas comuns

| Situação | O que fazer |
|---|---|
| Parar o sistema | `docker compose stop`. Para voltar, `docker compose start` ou `docker compose up -d` |
| O servidor reiniciou | Nada: os serviços voltam sozinhos, com o Docker |
| Ver o que aconteceu | `docker compose logs app --tail 100` (o log não tem senha nem dado pessoal) |
| "As migrações falharam: o sistema não subiu" | Não mexa no banco. Envie ao Bruno as linhas do `docker compose logs app` |
| O navegador avisa do certificado | Falta o `cert.pem`/`key.pem` da empresa (passo 3) ou o `RA_ENDERECO` não bate com o nome do certificado |
| "Origem da requisição não permitida" | O endereço digitado é diferente do `RA_ENDERECO`. Use exatamente o do `.env` |
| A cópia diária não aparece na pasta | `docker compose logs copia-seguranca`. Confira se a pasta do `RA_BACKUP_PASTA` existe |
| Restaurar uma cópia de verdade | Só com o Bruno: precisa da chave do cofre (passo 5) |

**Nunca:**
- `docker compose down -v` (apaga o banco);
- editar os arquivos do volume `segredos`;
- abrir as portas 5190 ou 3306 no firewall;
- copiar o `.env` ou a chave para fora da máquina.
