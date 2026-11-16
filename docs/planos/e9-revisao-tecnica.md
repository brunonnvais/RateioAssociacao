# E9 — Correções da revisão técnica de 07/11/2026

**Pedido:** Bruno, 13/11/2026. **Branch:** `feature/e9-revisao-tecnica`. Um item por vez, na ordem do pedido; em cada um:
diagnóstico conferido no código, correção, testes, `npm run ci` e resumo ao Bruno. Onde o pedido diz "a definir com o negócio"
ou "a confirmar", o trabalho para e pergunta. **Nada roda contra a base da homologação**; as consultas de conferência são
escritas (somente leitura) e entregues ao Bruno, não executadas.

## Bloco 1 — imediato
| # | Item da revisão | Situação |
|---|---|---|
| 1 | 🔴 1.2 ABL: ajuste aprovado nunca entra no valor cobrado | **feito** (d7277a7); DA-74 com a opção 4 provisória |
| 2 | 🔴 1.1 Um ADMIN burla a dupla aprovação com a senha provisória dos colegas | **feito** (sem as decisões (a) e (b), perguntadas ao Bruno): histórico `password_issuances` (append-only, migração com preenchimento do emissor atual), sentido inverso barrado por 30 dias e transitivo, confirmação da própria senha, avisos, consulta `docs/auditoria/consultas/e9-2-provisoria-x-decisoes.sql`, E0 A1 "mitigado parcialmente" |
| 3 | 🟠 2.6 Imagem base do Node sem a última correção de segurança | **feito**: `node:24.22.1-bookworm-slim` (segurança de 20/10/2026; construção de 28/10/2026) e openssl `3.0.22-1~deb12u2` (segurança do Debian de 21/10/2026: o `deb12u1` saiu do espelho e a imagem do `main` não montava mais). Pendentes: Node 24.22.3 (aviso de segurança de 11/11/2026) a partir de 25/11/2026; MySQL 8.4.13 (versão de 20/10/2026; imagem construída em 03/11/2026) a partir de 17/11/2026 |
| 4 | 🟠 2.5 Limite de tentativas de login pode bloquear todos (mesmo IP) | **feito** (código e testes): espera progressiva no lugar do bloqueio de 15 min, `PULSO_LOGIN_LIMITE_POR_IP` (0 = desligado), IP no log das falhas. **Falta (Bruno):** conferir no ambiente o IP que chega (roteiro de subida, passo 4.1) |
| 5 | 🟠 2.7 Alerta de cópia de segurança atrasada (> 26 h) | **feito** (código e testes): `pulso-copia-status.txt` reavaliado a cada hora e `conferir-copia.ps1` (de fora do Docker, na pasta de rede). **Destinatário:** o Bruno (TI), DA-77 (16/11/2026). **Evidência:** na homologação provisória **não há cópia de 10/11/2026** (há 09/11 15:55 e 16:01, depois 11, 12 e 13/11 às 02:00); o log do serviço mostra três partidas no intervalo — a estação ou o Docker estavam desligados às 02:00 de 10/11, e nada avisou |

## Acréscimos à E9 (Bruno, 13/11/2026)
| # | O quê | Situação |
|---|---|---|
| A1 | `qs` 6.16.2 (DA-40), atrasado desde 10/11/2026 | **feito**: `overrides` 6.16.1 → 6.16.2 (publicado em 27/10/2026); DA-40 atualizada |
| A2 | Rotina de revisão das imagens (resposta ao 2.6), em `docs/`, com as datas conhecidas: MySQL 8.4.13 a partir de 17/11/2026, Node 24.22.3 a partir de 24/11/2026 | **feito**: `docs/homologacao/revisao-das-imagens.md`. Ajuste do Bruno (13/11): Node a partir de **25/11** (aviso de segurança de 11/11); MySQL com o digest e a data de construção (03/11) que dão o 17/11 |
| A3 | Trazer a E8.4 (reinício da cópia) para esta branch depois da aprovação dela, antes da aprovação da E9: o pacote sai com o roteiro e o teste do reinício. Nenhum pacote nem mexida na homologação até lá | aguarda a aprovação da E8.4 |
| A4 | Revisar `eslint` 10.15.0 (corrige o `minimatch`, GHSA-g3hv-75wg-m249; risco aceito R-E9-1 em `docs/auditoria/e9.md`): publicado em 13/11/2026, pode entrar **a partir de 27/11/2026** (regra das duas semanas) | **a revisar em 27/11/2026** (Bruno, 16/11/2026) |
| A5 | Sessão encerrada tratada uma vez só no front (Bruno, 16/11/2026): ir para o login, sem recarregar, protegido contra disparo duplo | **feito**: ver "Sessão encerrada: um tratador só" |

## Bloco 2 — antes da produção (jan/2027)
Itens 6 a 11 (lixo sem valores, item do G3 fora do cadastro, segregação de funções, certificado do proxy, testes, rascunho de
pipeline): planejados item a item quando o bloco 1 terminar.

## Item 1 — ABL não aceita ajuste (até a decisão do negócio)
**Diagnóstico conferido:**
- `competences-service.js` (`adjustmentOptions`): rateio sem política registrada aceita ajuste "Valor (R$)" para qualquer
  cliente. A composição registra política só para G1+G2 e gerador; G3 e lixo usam o padrão e **leem** os ajustes no cálculo
  (`adjustmentsAt` nos `calc-service.js`).
- O ABL não registra política e **não lê** ajustes: `calculateAbl` recebe só o lançamento e os participantes; o orçamento e o
  demonstrativo do ABL (`documents/builders.js`, `ABL`) também não os usam. O ajuste é aceito, aprovado no fechamento, listado na
  aba "Ajustes" do Excel e como INFO no painel, e nenhum valor muda.

**Correção (sem mudar regra de cálculo):**
- Composição (e o mundo de teste `tests/helpers/e1-world.js`): política do ABL com `tipos: []`.
- `addAdjustment`: rateio sem tipo de ajuste recusa com `adjustments-not-applicable` e a mensagem de que o ABL não aceita ajuste.
- Tela da competência: o formulário "Lançar ajuste" não aparece num rateio sem tipo de ajuste; um ajuste antigo do ABL aparece
  marcado "Não aplicado ao valor".
- Excel interno do ABL: sem a aba "Ajustes" quando não há ajuste; com ajuste antigo, a aba sai como "Ajustes (não aplicados)",
  com a explicação.
- Painel de conferência: ajuste no ABL vira ALERTA ("não entra no valor"), em vez de INFO como se valesse.
- Teste: lançar ajuste no ABL é recusado; o E1-TC-034 passa a usar outro rateio como exemplo de "rateio livre".
- Consulta SOMENTE LEITURA dos ajustes já lançados no ABL, escrita e entregue ao Bruno (não executada).
- **DA-74** (nova): como os ajustes do ABL devem valer no futuro — a definir com o negócio.

## Item 4 — limite de tentativas de login (2.5)
**Diagnóstico conferido:**
- O proxy HTTPS (`deploy/pacote-ti/imagem/proxy-https.mjs:68`) repassa ao app `incoming.socket.remoteAddress`, e o app confia
  nele (`PULSO_TRUST_PROXY: uniquelocal`, `app.js:47`). No Docker Desktop do Windows, a porta publicada passa pela rede
  virtual do Docker: o endereço que o proxy vê tende a ser o mesmo para todas as máquinas.
- `authentication-service.js` conta dois limites com chave nesse IP: origem + login (5 falhas) e só a origem (30 falhas), os
  dois com **bloqueio de 15 min** (`attempt-limiter.js`). Com o IP único, 30 senhas erradas de quaisquer pessoas em 15 min
  trancam a entrada de todos, e 5 senhas erradas no login de alguém trancam essa pessoa (de qualquer máquina).
- As falhas de login não registravam o IP: não havia como conferir no ambiente o que chega.

**Correção:**
- `src/server/core/auth/progressive-delay.js` (novo): mesma interface do limitador; as primeiras N falhas da janela de 15 min
  passam, depois cada tentativa espera o dobro da anterior (1 s, 2 s, 4 s… teto de 1 min). A tentativa ainda é contada antes do
  scrypt (concorrência) e a recusa é imediata (429 com `Retry-After`), sem segurar a conexão. A mensagem diz quantos segundos
  esperar.
- Login: os dois limites passam a ser de espera progressiva (por conta: 5 livres; por IP: `PULSO_LOGIN_LIMITE_POR_IP`, padrão
  30). Com `PULSO_LOGIN_LIMITE_POR_IP=0`, o limite por IP é desligado e a chave da conta passa a ser só o login (o IP não
  identifica ninguém; trocar de máquina não escapa da espera). O limite da senha atual na troca de senha (por usuário) não muda.
- Configuração validada em `config.js` (inteiro de 0 a 10000); no pacote, `.env.homolog.exemplo` (30) e o compose repassa.
- Log: "Login recusado." e "Login em espera por excesso de tentativas." com `ip` (e a espera); nunca o login digitado nem a
  senha. O IP é dado pessoal (LGPD): fica só no log do container, como o restante do log; a considerar na DA-66 (decisão do
  negócio, não alterada aqui).
- Roteiro de subida: variável nova e **passo 4.1** (conferir o IP com duas máquinas); item na lista da estação Windows.

**Testes:** AUTH-TC-004 e HTTP-AUTH-TC-012 reescritos (espera de 1 s, não 15 min); E9-LOGIN-001 (sequência 1, 2, 4… 60 s e
volta ao começo após 15 min), E9-LOGIN-002 (IP compartilhado: espera de segundos), E9-LOGIN-003 (limite por IP desligado; a
conta espera de qualquer IP), E9-LOGIN-HTTP-001 (IP de cada máquina no log, sem login nem senha), E9-LOGIN-CFG-001
(configuração) e E9-LOGIN-IT-001 (composição real: 0 desliga; padrão faz esperar 1 s).

**CI (13/11/2026):** verde (unitários 431, integração 63, E2E 60, audit ok). Numa execução intermediária, o servidor do E2E
(porta 5191) saiu no meio, sem mensagem, e 30 testes falharam por "Não foi possível conectar ao servidor"; a execução levou
11 min em vez de ~3. Repetido duas vezes com a saída do servidor visível (`DEBUG=pw:webserver`): 60/60. Fica como
**instabilidade a acompanhar**, como a do `http-auth.test.js` (E8.3); se voltar, investigar com o log do servidor.
**Bruno (13/11/2026):** se a instabilidade do E2E aparecer de novo, **parar e investigar antes de qualquer pacote**.

## Item 5 — alerta de cópia de segurança atrasada (2.7)

**Diagnóstico (confirmado):** `deploy/pacote-ti/backup/copia-seguranca.sh` só escrevia a falha no log do container, e o
agendador só acordava na hora da cópia. Pior: com a estação ou o Docker desligados às 02:00 nada roda, nada falha e nada
avisa. Foi o caso de 10/11/2026 (sem cópia; o log mostra novas partidas do serviço, que esperam a próxima hora marcada).
O sistema não envia e-mail (DA-29); o item admite "e-mail ou arquivo de status monitorável": ficou o arquivo, mais uma
conferência de fora do Docker.

**Correção:**
- `copia-seguranca.sh`: grava **`pulso-copia-status.txt`** na pasta das cópias (linhas `chave=valor`; `situacao` = `OK`,
  `ATRASADA`, `SEM_COPIA` ou `FALHA`; a cópia mais nova e a última tentativa; só nomes de arquivo e horários), na partida do
  agendador, **a cada hora** enquanto espera e depois de cada cópia (inclusive a do `copia-agora`). Gravação atômica; se a pasta
  não aceitar, avisa no log e o agendador segue. O log recebe uma linha só quando a situação muda. Limite em
  `PULSO_BACKUP_ALERTA_HORAS` (padrão 26, validado como `HORA` e `DIAS`). A linha do `echo` do agendador, que a E8.4 altera,
  não foi tocada (a junção da E8.4 não conflita).
- `deploy/pacote-ti/backup/conferir-copia.ps1` (novo, PowerShell 5.1, UTF-8 com BOM): confere **de fora** a data das próprias
  cópias na **pasta de rede** (a do robocopy das 03:00): sai 0 (OK), 1 (ALERTA: nada com menos de 26 h, pasta vazia ou última
  tentativa com `FALHA`) ou 2 (pasta ilegível). Lê a pasta e o limite do `.env` ou de `-Pasta`/`-LimiteHoras`. Pega também a
  estação desligada e a cópia que não chegou à rede.
- Compose (`copia-seguranca` e `copia-agora`) e `.env.homolog.exemplo` com `PULSO_BACKUP_ALERTA_HORAS=26`.
- Roteiro de subida: variável no passo 3; **passo 6.1** (status, conferência de fora e teste do alerta); linha na tabela de
  problemas; item na lista da estação Windows. Guia `.docx` regerado.
- Quem **recebe** o alerta (monitoramento do TI ou tarefa agendada em outra máquina, e para quem vai) fica com o Bruno e o TI.

**Testes:**
- `tests/pacote/alerta-copia.sh` (novo, roda na imagem do MySQL do pacote, chamado pelo `agendador-copia.sh`): pasta vazia,
  2 h, exatamente 26 h (OK), 26 h e 1 s (ATRASADA), a mais nova é a que vale, FALHA que se mantém até a próxima cópia boa, log só
  na mudança, limite configurável e inválido, pasta sem gravação, e **o caso de 10/11** (reinício às 10:00 → ATRASADA na hora;
  cópia das 02:00 de 11/11 → OK). Prova de que o teste falha: com o limite em 30 h, quatro cenas falham.
- `tests/pacote/agendador-copia.sh`: as cenas da E8.3 iguais (espera máxima de 30 dias) e uma nova acordando a cada hora com o
  relógio 2 min/dia atrasado: uma cópia por noite.
- `tests/integration/copia-seguranca-agendador.test.js` (novo): roda os dois na imagem do compose; **o teste do agendador
  entra no CI** (antes só no `pacote:testar`).
- `tests/unit/e9-conferir-copia.test.js` (novo): o `.ps1` de verdade no PowerShell (BOM; OK/ALERTA/ERRO; a mais nova; `.parcial`
  não conta; FALHA no status; leitura do `.env`).

## Instabilidade do E2E (16/11/2026, investigada como pedido)

**Ocorrência:** no CI do commit da v39.45 (987d35a), o servidor do E2E (porta 5191) **travou** (o teste do CSV de perfis
estourou 30 s) e depois **sumiu** (`ERR_CONNECTION_RESET`, depois `ERR_CONNECTION_REFUSED`): 10 falhas, 9,3 min. Numa rodada
de diagnóstico logo depois, caiu de novo, sem travar antes, entre os testes 25 e 26: 24 falhas. As duas foram por volta das
09:50 (horário de Brasília); a de 13/11 tinha o mesmo sintoma.

**Descartado:**
- erro de JavaScript no servidor: nenhuma linha no stderr, que o Playwright mostra;
- queda nativa (motor do Prisma): nenhum evento do `node.exe` no log de Aplicativos do Windows;
- servidor de desenvolvimento (`npm run dev`): não estava no ar em 13/11 nem em 16/11;
- teste que encerra o servidor: nenhum;
- pipe de saída cheio (no Windows a escrita num pipe é síncrona): o Playwright lê o stdout e o stderr o tempo todo;
- Ctrl+C no console vindo de comandos em paralelo: com comandos rodando durante o E2E, nada caiu.

**Sem queda nas rodadas seguintes:** 17 rodadas seguidas verdes (13 com um invólucro que registra o código de saída do
servidor, 4 com a configuração original) e o `npm run ci` completo de novo: verde (unitários 436, integração 64, E2E 60).

**Situação:** intermitente, ligada ao momento e não ao código desta entrega; causa **não identificada**. Proposta (não
aplicada, aguarda o Bruno): o E2E sobe o servidor por um invólucro versionado que grava, em `logs/` (fora do Git), a saída do
servidor e **como ele terminou** (código de saída e sinal). Assim a próxima queda traz a causa: `taskkill /F` dá 1, queda
nativa dá `0xC…`, encerramento pedido dá 0 com "Encerrando.".

**Invólucro aplicado (Bruno, 16/11/2026 — "Aprovado o invólucro do E2E"), só infraestrutura de teste:**
- `tests/e2e/servidor-e2e.js` sobe `src/server/index.js` sem mudar nada nele; o `playwright.config.js` passa a usá-lo no
  `webServer`. Servidor, homologação (8543) e servidor de desenvolvimento não mudam.
- Grava em `logs/e2e/servidor-e2e-<data e hora>.log` (`logs/` no `.gitignore`): início, PID do invólucro e do servidor, versão
  do Node, a saída do servidor (stdout e stderr; o stderr continua indo para o Playwright) e `servidor terminou: code=… signal=…`
  seguido de `fim`. Teto de 5 MB por arquivo; guarda as **10 últimas** execuções (só os arquivos do invólucro).
- `tests/e2e/global-teardown.js` acrescenta `encerramento normal: os testes terminaram` antes de o Playwright encerrar o
  servidor (no Windows ele usa `taskkill /T /F`, que derruba os dois sem deixar o `fim`). Leitura do registro: com `servidor
  terminou` antes do teardown = o servidor caiu sozinho (o código diz como); só o teardown = encerramento normal; nenhum dos
  dois = o invólucro inteiro foi derrubado de fora.
- Não grava variável de ambiente (a senha do usuário de teste do MySQL fica fora); o servidor roda com `PULSO_LOG_LEVEL=warn`.
- Testes: `tests/unit/e9-servidor-e2e.test.js` (E9-E2E-INV-001 a 004: registro e código de saída, nenhuma senha do ambiente no
  arquivo, as 10 últimas execuções, a poda).

**Investigação no Windows (16/11/2026, só leitura; nada desativado):**
- **Correção do horário de 13/11:** a queda de 13/11 **não** foi perto das 09:50. O resultado chegou às 13:17 (horário de
  Brasília); a premissa de "mesmo horário" acima estava errada. Janelas olhadas: 13/11 12:45–13:20 e 16/11 09:30–10:00.
- **Coincidência nos dois dias:** o Windows Error Reporting registrou o **mesmo grupo de 6 relatórios `LiveKernelEvent`**
  (códigos 193, 1b8 e 1a8; eventos do núcleo do Windows, não do `node.exe`) às **13:09:23 de 13/11** e às **09:46:51 de 16/11**,
  as duas vezes dentro da janela da queda. Sem outro evento do Sistema ou de Aplicativos no mesmo minuto. É correlação, não
  causa: esses relatórios podem ser gravados depois do evento que relatam.
- **16/11, 09:56:26–09:56:34:** o Restart Manager abriu duas sessões (atualização do Office: Word e `ai.exe` listados, "é
  necessário reiniciar o computador"), perto da segunda queda (rodada de diagnóstico, resultado às 09:57). O `node.exe` não
  aparece entre os aplicativos afetados.
- **Tarefas agendadas:** perto das 09:50 nada fixo do Pulso. As cópias do Pulso (serviço às 02:00, robocopy às 03:00) não
  coincidem. Rodam o tempo todo, a cada poucos minutos, duas tarefas de **outros projetos**: "Cadence - Homologacao 3200" e
  "PeopleFlow homologacao - monitor 8443" (PowerShell oculto). Diárias perto do horário: OneDrive Standalone Update (10:00) e
  Office Feature Updates (10:10). Uma tarefa "SoftLanding" do Windows foi registrada às 09:37 de 16/11 (a cada 15 min).
- **Defender:** só o relatório de integridade de rotina (12:56 de 13/11 e 09:56 de 16/11). **Windows Update:** nenhum evento nas
  duas janelas. Sem evento de falta de recurso (Resource-Exhaustion-Detector).
- **Situação:** causa ainda não identificada; a próxima queda vem com o registro do invólucro, para cruzar com esses eventos.
- **Outra falha, sem queda (16/11, 12:09):** na primeira rodada pelo invólucro (só `foundation.spec.js`), falhou uma vez o teste
  "Header com login longo a 360 px" (22 testes em 47,7 s, contra 20,8 s na rodada seguinte). O servidor **não** caiu: o
  registro termina com o encerramento normal. O teste passou sozinho e o arquivo inteiro passou em seguida; a mensagem do erro
  não ficou guardada (a rodada seguinte limpou `test-results/`).
- **CI com o invólucro (16/11/2026):** 1ª rodada, 1 falha nova em `b5-usuarios.spec.js` (teste 4), **sem queda do servidor**
  (o registro do invólucro mostra o encerramento normal): corrida entre dois tratamentos de 401 no front, registrada em
  `docs/fluxo-de-desenvolvimento.md` ("Testes instáveis a acompanhar"); correção no front proposta, não aplicada. 2ª rodada:
  verde (unitários 440, integração 64, E2E 60, audit ok com 1 aviso conhecido, o R-E9-1 de `docs/auditoria/e9.md`).

## Sessão encerrada: um tratador só (Bruno, 16/11/2026)
- **Antes:** um 401 de chamada da API recarregava a página (`api.js`, `location.reload()`) e a releitura do menu (`app.js`,
  `refreshSession`) redesenhava o login (`replaceState`); com as duas chamadas em paralelo, as duas navegações corriam juntas
  (`b5-usuarios`, teste 4, em 16/11: o `goto('/login')` do teste abortado pelo recarregamento).
- **Agora:** `api.js` só avisa (`SESSION_ENDED_EVENT`) e o `app.js` tem um tratador único, `endSession()`: uma ação, ir
  para o login com `replaceState`, **sem recarregar**; guarda o endereço para voltar depois do login (a mesma regra de antes).
  Protegido contra disparo duplo: depois do primeiro não há usuário na tela, e os 401 seguintes não navegam de novo. O 403
  "troca-de-senha" continua recarregando (a troca de senha não é sessão encerrada), também uma vez só.
- **Teste:** `tests/e2e/e9-sessao-encerrada.spec.js` (E9-SESSAO-001): toda a API passa a responder 401 e as duas chamadas da
  navegação são soltas juntas; confere **uma** navegação para `/login`, nenhuma recarga, a tela de login usável e a volta à
  tela de antes ao entrar de novo. Contra o front antigo, o teste **falha** ("sem recarregar a página").
- **`b5-usuarios`, teste 4:** saiu de "Testes instáveis a acompanhar" depois de **5 rodadas verdes seguidas** do E2E em
  16/11/2026 (o `npm run ci` e mais 4 rodadas completas, 61 de 61 cada; nenhuma queda do servidor nos registros do invólucro).

## Tarefas agendadas de outros projetos (16/11/2026, só leitura; nada alterado, desativado ou executado)
- **"Cadence - Homologacao 3200"** (no logon e a cada 10 min, usuário comum): `subir-homologacao.ps1` do Cadence. Testa
  `http://localhost:3200/entrar`; se não responde, garante o container `cadence-postgres` e **sobe** um servidor Node
  (`pnpm exec next start -p 3200`, janela oculta). **Não encerra processo nenhum**: sem `taskkill`, `Stop-Process`,
  `node.exe` pelo nome nem encerramento por porta.
- **"PeopleFlow homologacao - monitor 8443"** (a cada 5 min): `verificar-8443.ps1`, um `curl` em
  `https://localhost:8443/health/live` que grava só as falhas. **Não encerra processo nenhum.**
- **Cruzamento com as quedas (logs dos dois projetos, só leitura):**
  - **16/11:** o log do Cadence registra "porta 3200 sem resposta; subindo" às **09:49:27 e 09:49:31** e "no ar" às 09:50:22:
    o servidor Node do Cadence **também tinha caído** no mesmo minuto da queda do E2E (resultado às 09:50). A execução das
    09:48:49 levou 38 s só para dar a porta como sem resposta (o teste tem limite de 4 s) e 93 s no total (o normal é 4 a 6 s).
  - **13/11:** nenhuma subida do Cadence perto das 13:17 (só 09:33, 09:58 e 16:49); a execução das 13:18:49 levou 25 s (porta
    respondendo, mas devagar).
  - O monitor do PeopleFlow não registrou falha em 13/11 nem perto das 09:50 de 16/11 (só 10:54 de 16/11).
- **Leitura:** em 16/11 caíram **dois servidores Node de projetos diferentes** no mesmo minuto, e a máquina respondia devagar
  em localhost nas duas datas. Isso aponta para causa **de fora do Pulso**, na estação (algo que derrubou ou travou processos
  Node, ou a máquina parada por alguns segundos), e não para as tarefas agendadas, que só testam e sobem. Causa ainda não
  identificada; o invólucro registra a próxima.
