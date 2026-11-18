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
| A3 | Trazer a E8.4 (reinício da cópia) para esta branch depois da aprovação dela, antes da aprovação da E9: o pacote sai com o roteiro e o teste do reinício. Nenhum pacote nem mexida na homologação até lá | **feito** (16/11/2026, E8.4 aprovada pelo Bruno): merge 72178fb. Conflito só no guia .docx (gerado de novo). Ajuste de encaixe: o passo 7 da atualização confere as **3** últimas linhas do log, porque o alerta da E9 pode gravar a situação da cópia logo depois da linha de partida |
| A4 | Revisar `eslint` 10.15.0 (corrige o `minimatch`, GHSA-g3hv-75wg-m249; risco aceito R-E9-1 em `docs/auditoria/e9.md`): publicado em 13/11/2026, pode entrar **a partir de 27/11/2026** (regra das duas semanas) | **a revisar em 27/11/2026** (Bruno, 16/11/2026) |
| A5 | Sessão encerrada tratada uma vez só no front (Bruno, 16/11/2026): ir para o login, sem recarregar, protegido contra disparo duplo | **feito**: ver "Sessão encerrada: um tratador só" |

## Bloco 2 — antes da produção (jan/2027)
| # | Item da revisão | Situação |
|---|---|---|
| 6 | 🟠 2.2 Lixo calcula sem os valores do mês | **saiu da E9 → E9.1** (Bruno, 16/11/2026; não bloqueia a aprovação da E9): aguarda o Bruno conferir na tela Parâmetros da homologação se o P4 / `conferencia.variacao_max` está preenchido. Vai junto o teste de aceite "lixo sem valores" do item 10 |
| 7 | 🟠 2.3 G3: valor em item fora do cadastro some sem aviso | **feito**: ver "Item 7" |
| 8 | 🟠 2.1 Segregação de funções não imposta pelo código | **feito** o que a DA-41 já decidiu; "o gestor lança?" virou a **DA-78** (aberta). Ver "Item 8" |
| 9 | 🟡 3.7 Certificado autoassinado como padrão do proxy | **feito**: em produção o proxy não sobe sem o certificado da empresa nem com autoassinado. **Lembrete:** até lá, distribuir o autoassinado da homologação como confiável por GPO |
| 10 | 🟡 3.13 Testes | **feito**, menos o aceite do lixo (item 6): ver "Item 10" |
| 11 | 🟠 2.9 Sem CI independente nem Git corporativo | **feito** o rascunho: `docs/ci/pipeline-rascunho.yml` (inativo; nada de infraestrutura) |

## Pendente para a E9.1 (Bruno, 16/11/2026)
- **Item 6 (2.2), lixo sem valores**, como pedido na revisão:
  - ALERTA ou ERRO no painel para o lixo G1/G2 e G3 vazio ou zerado (a distinção vazio × zero já existe);
  - o sinal "igual ao mês anterior" no lixo e no gerador;
  - o valor padrão de `conferencia.variacao_max` (o plano prevê 20%) só depois da conferência do P4 na homologação;
  - funcionar no primeiro mês de produção (sem mês anterior);
  - o teste de aceite "lixo sem valores".
- **Começa quando:** o Bruno passar o resultado da tela Parâmetros.
- **Origem recusada (aprovado pelo Bruno em 17/11/2026)**, depois do login recusado na homologação por troca de IP:
  - no log do 403 "Origem da requisição não permitida", registrar a origem recebida e a esperada (só esquema, host e porta;
    nenhum dado pessoal);
  - no passo 9 do roteiro de subida, conferir que o endereço do `PULSO_ENDERECO` ainda é o desta máquina.

## E9.1 — pré-aprovada (Bruno, 18/11/2026)
**Branch:** `feature/e9.1`. Só o Pedro testa; o Tadeu não vai acessar. Prioridade: velocidade, sem perder o portão de qualidade.
**Condições:** `npm run ci` completo verde num comando só; revisão independente sem Crítico/Alto; `npm run pacote:testar` verde do
zero e atualizando da E9.0.2, na 8643. Se passar: Trilha curta, merge, tag `checkpoint/e9.1-approved`, push e instalação na
homologação (passo 9). Se falhar: parar e avisar.

| # | Item | Situação |
|---|---|---|
| a | `--criar-usuario` no serviço `primeiro-acesso` (DA-80): simula sem `--confirmar`; recusa perfil inexistente, qualquer perfil que administre acesso e segregação (DA-41); senha de 24 h num arquivo novo, troca obrigatória; trilha `server-create`; nada em `password_issuances`; aviso único aos ADMIN ("Usuário … criado pelo comando do servidor em …", coluna nova `tipo` na tabela de avisos, migration só com `ADD COLUMN`); em dev, a mesma trava do `.qa/`; o `--renovar` aceita quem foi criado por ele; produção recusa | feito |
| b | C2: "+ Repetir semanal" no gerador (+7 dias, mesma hora e duração, só com a queda no mês da tela; linhas para revisão antes de gravar) | feito |
| c | C1: kWh de exibição no G3 (como o `KWH_EXIBICAO` do G1+G2; conferido no SIGA v39.45, `kwhExibDe`): muda só o número do "Consumo total (kWh)" do demonstrativo (rótulo igual); R$, % e total pelo real; vale o primeiro lançado, para quem tem linha no mês (DA-22) | feito |
| d | C4: "Abrir no e-mail" (`mailto:`) no comunicado do ABL — link com os contatos cadastrados (lidos ao abrir "Comunicados"), assunto e o comunicado; o PDF é anexado à mão; nada é enviado pelo Pulso (DA-29). Link acima de ~1.800 caracteres codificados: só destinatários e assunto, com "Copiar comunicado" ao lado (Bruno, 18/11; o comunicado padrão do guia, com descrição curta, dá ~1.700 e cabe; com descrição longa, passa). Coube na E9.1 | feito |
| e | Origem recebida e esperada no log do 403 (só esquema, host e porta) | feito |
| 6 | Item 6 (P4 / `conferencia.variacao_max`) | **continua esperando o Pedro** (pergunta 1 do roteiro, seção 0.3) |

**Revisão independente (outro agente, 18/11/2026): nenhum Crítico ou Alto.** Corrigidos: M1 (perfil que administra acesso, com qualquer nome, recusado pelo comando), M2 (rótulo do PDF igual ao SIGA), M3 (kWh de exibição do G3 pelo SIGA: primeiro lançado, quem tem linha no mês), B1 (e-mail de usuário ainda sem senha), B3 (segundos do celular no repetir semanal), B4 (testes da liberação do arquivo e da falha ao gravar a senha), B6 (comentário). **Para a E10:** B2 (o `--renovar` aceita quem já trocou a senha e recebeu provisória pela tela; exigir que nunca tenha trocado e avisar os ADMIN) e B5 (limitar ou amostrar o log do 403 de origem, que sai antes da autenticação).

## Candidatos do fluxo de processo do Pedro (Bruno, 17/11/2026)
Origem: `docs/auditoria/fluxo-pedro-rastreabilidade.md` (fluxo dos rateios enviado pelo Pedro em 11/11/2026). Registrados
como estão, **sem código** até a aprovação do Bruno.

| # | Item | Situação no Pulso | Entrega | Prioridade |
|---|---|---|---|---|
| C2 | "+ Repetir semanal" no gerador: cria as ocorrências seguintes (+7 dias, mesma hora e duração) só dentro do mês aberto, para revisão antes de gravar (evita a data de outro mês do SIGA, DA-17) | não | **E9.1** | **1ª** |
| C1 | kWh de exibição no G3 (exceção do mês), como no G1+G2 (DA-22): muda só o kWh mostrado, R$ e % pelo real, com justificativa. Antes, conferir no SIGA v39.45 se o G3 tem esse ajuste | parcial (só ajuste de R$) | **E9.1** | **2ª** |
| C4 | Botão "Abrir no e-mail" (`mailto:`) com o comunicado do ABL e os contatos cadastrados; o PDF é anexado à mão. Envio pelo servidor fica para depois, com o serviço de e-mail da TI (DA-29) | parcial (texto para copiar) | **E9.1 se for pequeno**; senão E10 | 3ª |
| C3 | Aba "Consumo kWh" no Excel do G3 (apoio, CM, SEM 1-5, câmaras por cliente) | parcial | E10 | — |
| C5 | Importação do relatório G3 (passos 1 e 2) com prévia + confirmar, histórico e SHA-256 (plano, seção 3.7) | não | E10 (depende dos layouts reais, DA-28) | — |
| C6 | Importação do kWh do G1+G2 (JSON ou planilha), sobre a mecânica do C5 | parcial (só digitação) | E10 (DA-28) | — |
| C7 | Gráfico de rosca dos gastos por cliente, só na tela interna | parcial (tabela) | E10 | — |
| C8 | Preço do diesel como valor do mês (hoje é parâmetro com vigência) | sim, de outra forma | só se o Pedro pedir | — |

As perguntas ao Pedro que vieram desse fluxo estão no roteiro de teste com dados reais, seção 0.3.

## Pendências baixas
| # | O quê | Origem |
|---|---|---|
| PB-1 | Trocar o `PULSO_DEV_USERS_PASSWORD` do `.env` de desenvolvimento e recarregar a base (`npm run db:preparar:dev`): a senha dos usuários fictícios e de QA apareceu no chat, para o tester, com autorização do Bruno. Só desenvolvimento; a homologação não tem esses usuários | Bruno, 17/11/2026 |

## Roteiro de subida: requisitos do servidor de produção (Bruno, 16/11/2026)
Seção 13 nova no roteiro (e no guia .docx). **Atualização de 17/11/2026:** a entrega ao TI de 18/11 foi cancelada. A seção passou
a ser "Requisitos para o pedido de servidor (após a aprovação do Pedro)" (`docs/planos/cronograma-homologacao-producao.md`).
O conteúdo:
- servidor ou VM dedicada ao Pulso;
- no mínimo 16 GB de RAM no total, sendo pelo menos 8 GB livres para o Pulso (seção 0 alinhada em 16/11), justificado pela medição de 16/11/2026: estação a 97%, WSL/Docker com ~12 GB e
  três eventos 2004 em 30 dias;
- o certificado da empresa (item 9).

## Agendado para a E10 (fora da E9; Bruno, 16/11/2026)
| # | O quê | A partir de |
|---|---|---|
| E10-1 | MySQL 8.4.13: conferir as notas da versão e fixar o novo digest (`docker-compose.yml`, `deploy/pacote-ti/docker-compose.homolog.yml`, `scripts/montar-pacote-ti.js`), pela rotina de `docs/homologacao/revisao-das-imagens.md` | **17/11/2026** |
| E10-2 | Node 24.22.3 (aviso de segurança de 11/11/2026): imagem base do `Dockerfile` com o novo digest | **25/11/2026** |
| E10-3 | `eslint` 10.15.0 (corrige o `minimatch`, R-E9-1), item A4 | **27/11/2026** |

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

## Item 7 — G3: valor lançado em item que saiu do cadastro (2.3)
- **Diagnóstico conferido:** `calculateG3` lê só os itens do cadastro do mês (`setupAt`). Espelho, custo ou leitura de um item
  inativado ou fora da vigência ficava fora do cálculo **sem aviso**. O G1+G2 já avisava (`custo-fora-do-cadastro`), mas como
  ALERTA, que não bloqueia.
- **Correção:**
  - o cálculo do G3 avisa por seção (`item-fora-do-cadastro`: espelho, custos, relógios), com quantos itens e o valor. Valor
    zero não avisa ("zerar de propósito");
  - o painel dá **ERRO** no G3 e no G1+G2, o que bloqueia o fechamento;
  - o texto diz o que fazer: regravar a seção (o lançamento sai) ou zerar o valor de propósito;
  - o pedido de inativação de um item (G3 e G1+G2) mostra "Valor já lançado (sai do cálculo)", mês a mês, do início da
    inativação até o mês atual, ou "Nenhum".
- **Testes:** `tests/unit/core/e9-item-fora-do-cadastro.test.js` (E9-G3-FORA-001 a 004) e o aceite ACEITE-E9-2.3.

## Item 8 — segregação de funções (2.1)
- **Diagnóstico conferido:** `SEGREGATION_RULES` e `SELF_GRANT_FORBIDDEN` vazios. O `grant` avulso não passava pela
  segregação, e a soma de perfis da pessoa não era conferida em nenhum caminho.
- **Correção:**
  - **catálogo:** as quatro aprovações de cobrança (cadastro, parâmetros, fechamento, emissão) com `segregatedFrom` em
    `access-profiles × editar`, `users × editar` e `approvals-access × aprovar` (DA-41). As cinco aprovações são
    `selfGrantForbidden`;
  - **pessoa:** a matriz, a permissão avulsa, entrar num perfil e reativar um perfil conferem a soma dos perfis ativos de cada
    pessoa (`personSegregationMessage`);
  - **afetados:** em `saveMatrix`, `grant` e `setProfileActive`, os membros do perfil são afetados e não decidem o pedido;
  - **fechamento:** o pedido mostra "Quem lançou ou ajustou o mês" (pela trilha das entradas e dos lançamentos do ABL, mais os
    autores dos ajustes). É **sinal**: recusar depende da DA-78.
- **Efeito na base que já existe (importante para a homologação):** o autorizador já negava, em tempo de execução, a permissão
  protegida a quem também tem a permissão em conflito. Com as regras no catálogo, quem **hoje** acumula uma aprovação de cobrança
  com a administração de acesso **perde a aprovação de cobrança** ao instalar a E9 (a administração continua).
  - Consulta somente leitura para conferir antes: `docs/auditoria/consultas/e9-8-segregacao.sql` (no banco de desenvolvimento,
    0 linhas).
  - Também: mudar a matriz do perfil ADMIN ou inativá-lo passa a precisar de um aprovador de acesso fora do ADMIN (DA-76).
- **Testes:** `tests/unit/core/e9-segregacao.test.js` (E9-SEG-001 a 006). Ajustados os que montavam um ADMIN que também é
  gestor:
  - E9-SENHA-001 a 003 passam a cobrir a troca de função dentro da janela;
  - F35-TC-015 (catálogo);
  - F35-TC-038 (usa a DIRETORIA como o outro perfil).

## Item 9 — certificado do proxy (3.7)
- `deploy/pacote-ti/imagem/certificado-politica.mjs`:
  - na homologação, nada muda (sem certificado do TI, gera o autoassinado);
  - em produção (`PULSO_ENV=production`), o proxy **não sobe** sem `cert.pem`/`key.pem` na pasta `certificado`, nem com um
    certificado autoassinado, nem com um arquivo inválido. Mostra a mensagem, espera 1 min e sai, sem laço.
- O compose do pacote passa `PULSO_ENV: homologacao` ao serviço `https`.
- **Testes:** `tests/unit/e9-certificado-proxy.test.js` (certificados gerados na hora pelo openssl, numa pasta temporária;
  nada no Git).

## Item 10 — testes (3.13)
- **Aceite:** `tests/aceite/e9-revisao-aceite.test.js`:
  - 1.2 (ABL recusa ajuste);
  - 2.3 (item do G3 inativado);
  - 2.4, **comportamento atual** (crédito maior que a conta trava o fechamento; a regra é do negócio).
  - O aceite do lixo (2.2) espera o item 6.
- **Concorrência real no MySQL:** `tests/integration/e9-concorrencia.test.js`:
  - dois "Calcular" juntos: na rodada, 200 + 409, versões sem repetição, o mesmo hash;
  - aprovar o fechamento × gravar uma entrada: nunca os dois passam. Na rodada, o fechamento passou e a entrada levou 409 pela
    pendência; fechado, a foto confere.
- **Cobertura:** `npm run test:cobertura` (`node --test --experimental-test-coverage`, só `src/`), que entra no `npm run ci` no
  lugar do `test:unit`.
  - Pisos: linhas 95%, ramos 85%, funções 92%.
  - Medido em 16/11/2026: 96,85%, 88,16% e 94,01%.
- **Chromium no E2E:** `PULSO_E2E_CHANNEL=chromium`, documentado em `docs/fluxo-de-desenvolvimento.md`.
- **Drift:** `tests/integration/e9-drift-schema.test.js` (`prisma migrate diff --exit-code` entre as migrations aplicadas e o
  schema). Prova: um campo novo no schema, sem migration, faz o teste falhar e mostrar o `ALTER TABLE` que falta.

## Item 11 — rascunho do pipeline (2.9)
- `docs/ci/pipeline-rascunho.yml` (sintaxe GitHub Actions; fora de `.github/workflows` para não rodar).
- Runner Linux, Node 24.22.1 exato, MySQL 8.4 pelo digest do `docker-compose.yml` (os usuários separados de dev e teste) e o
  `npm run ci` com o E2E no Chromium.
- Na tag `checkpoint/*-approved`: monta o pacote e publica com o `SHA256SUMS.txt` no resumo.
- Checklist de ativação no cabeçalho: segredos só do CI e ações fixadas por SHA.

## Quedas do E2E: memória da estação (16/11/2026, só leitura; nada alterado)
- **Eventos 2004 (pouca memória virtual), 41 e 6008:** nenhum nas janelas 13/11 13:05–13:25 e 16/11 09:40–10:00.
  - Nos últimos 30 dias, o 2004 de pouca memória (Resource-Exhaustion-Detector) aconteceu **três vezes**: 30/10 14:56,
    05/11 08:59 e 09/11 17:48. Os outros 2004 do período são "Wake up reason", de outro provedor.
  - Nos três, os maiores consumidores foram sempre `vmmemWSL` (6,8 a 8,4 GB), `vmmem` (4,3 GB) e `dwm.exe` (2,0 a 2,3 GB).
- **Os 6 relatórios de erro do núcleo:**
  - todos são **LiveKernelEvent** (códigos 193, 1b8 e 1a8, com despejos `WATCHDOG`);
  - os arquivos são de **19/10, 28/10, 29/10 e 06/11**: relatórios antigos que estavam na fila do Windows e foram **reenviados**
    às 13:09 de 13/11 e às 09:46 de 16/11;
  - não são eventos daqueles momentos. A "coincidência" registrada antes não vale.
- **Memória agora:**
  - 15,7 GB no total; 97% em uso (disponível 340–470 MB em 10 s de amostra);
  - memória confirmada 55 de 63,7 GB (86%).
  - Docker/WSL: `vmmemWSL` com 8,0 GB privados, `vmmem` 4,1 GB e o Docker Desktop ~0,6 GB. Não há `.wslconfig`, então o WSL usa
    até metade da RAM.
  - Node de outros projetos: Cadence com 5 processos (~1,0 GB privados); os demais `node.exe` (VS Code, Claude Code e
    ferramentas) somam ~1,8 GB privados.
- **Leitura:** a estação trabalha no limite da memória; o WSL/Docker ocupa ~12 GB entre os projetos. Em 16/11 caíram dois Node
  de projetos diferentes no mesmo minuto. Pouca memória é a hipótese mais forte, mas **sem evento 2004 nas janelas** não está
  provada. O invólucro do E2E registra a próxima queda.

## Revisão independente dos itens 7 a 11 (outro agente, 16/11/2026)
Revisão só de leitura de `git diff main...HEAD` com o que ainda não estava commitado: 1 Alto, 2 Médios e 4 Baixos; nenhum
Crítico. Todos tratados:

| # | Severidade | Achado | Tratamento |
|---|---|---|---|
| 1 | Alto | Pedido sobre o perfil ADMIN (matriz, permissão avulsa, situação) não teria quem decidisse — todos os aprovadores de acesso estão nele — e ficaria preso, travando o perfil | **Corrigido:** com a fila, o pedido é recusado na hora (`no-outside-approver`) se não houver aprovador de acesso ativo fora do perfil e diferente de quem pede. Teste E9-SEG-007; DA-76 atualizada. O E2E do CSV de perfis passou a dar "Aprovações de acesso" ao FINANCEIRO para decidir as mudanças no ADMIN, e devolve tudo no fim |
| 2 | Médio | Criar usuário já com perfis segregados, ou reativar quem acumula, não passava pela segregação | **Corrigido:** `src/server/core/access/segregation.js` (a soma dos perfis ativos) usada também em `create` e em `setActive(true)`. Incluir pessoa inativa num perfil já era recusado ("Escolha um usuário ativo"). Teste E9-SEG-008 |
| 3 | Médio | O E9-CONC-002 não provava a corrida (com o pedido já na fila, a gravação é sempre recusada) | **Corrigido:** a corrida é entre **pedir** o fechamento e gravar a entrada, e depois a aprovação. Se a entrada mudou, o mês não pode fechar; se fechou, a foto confere. Na rodada: a entrada gravou e o pedido levou 409 |
| 4 | Baixo | A lógica de "quem lançou o mês" estava copiada no ambiente de teste, e a da composição (com o ABL) não tinha teste | **Corrigido:** `src/server/core/competences/month-authors.js`, a mesma na composição e no teste. Teste E9-SEG-009 com o ramo do ABL e a ordem pt-BR |
| 5 | Baixo | Os afetados eram só os membros no momento do pedido | **Corrigido:** o pedido guarda o perfil; na decisão, quem está no perfil **agora** também não decide. Teste E9-SEG-010 |
| 6 | Baixo | No G1+G2 o ERRO aparecia mesmo com o valor zerado (a mensagem diz que zerar resolve) | **Corrigido:** o G1+G2 ignora o valor zero, como o G3 |
| 7 | Baixo | O ambiente do proxy estava escrito à mão, separado do app | **Corrigido:** uma âncora só no compose (`x-ambiente`), lida pelo app, pela migração e pelo proxy. O E9-CERT-003 confere |
