# Trilha de Validação TI Serbom (v1.1) — homologação no servidor da Lustoza (CT105)

**Escopo:** a branch `deploy/servidor-lustoza` (só `deploy/servidor/`, o plano `docs/planos/servidor-lustoza.md`, o Guia do
Pedro e os testes dos scripts). **O código do app desta entrega é o da `checkpoint/e9.5-approved`, sem mudança**; desde
15/12 o CT105 roda a `3ac9bde` (teste do Pedro e SIGA v39.46–51, ainda sem aceite). O que esta entrega troca é
onde a homologação roda: da 8543 (Docker na estação) para o CT105 da Lustoza (Ubuntu 24.04, sem Docker, 1 GB, 1 CPU), em
`https://pulso.gruposerbom.com.br`.

Data: 15/12/2026. Auditor: Claude Code, autor dos scripts. **A CT105 está no ar desde 08/12/2026 com os dados da 8543**, e
a 8543 foi desligada depois do aceite do Bruno em 08/12. **O merge na `main` e a tag aguardam o aceite do Bruno.** Trilha
curta.

## 1. Parecer
**Aprovada; falta só o aceite do Bruno:**
1. revisão independente sem Crítico; o único Alto (A1) e os cinco Médios foram corrigidos (seção 3);
2. `npm run ci` verde sobre o código final (seção 4);
3. **correções instaladas no CT105 em 15/12/2026** (seção 4): A1 e M1 rodaram de verdade na reinstalação da `3ac9bde`. O
   A1 barrou o primeiro pacote real (links de `node_modules/.bin`); o pacote passou a sair sem eles, e o
   `conferir-pacote.sh` continua rígido.

## 2. Blocos A a K
| Bloco | Situação | Evidência |
|---|---|---|
| A. Integridade e rastreabilidade | ✅ | Plano, commits pequenos na branch, pacote montado de uma tag (`git archive`) com `.sha256`, conferido no servidor contra o resumo do próprio pacote (B1) |
| B. Segurança | ✅ | Pacote só com arquivos e pastas, aberto sem dono nem modo de dentro (A1). A senha das migrações não fica ao alcance do usuário do app (M1). Scripts que rodam como root saem de uma cópia do root conferida pelo resumo da estação (M3). Sudo curto do `deploy` (9 regras, sem paginador, sem `restaurar carregar` nem `criar-banco`). HTTPS com certificado válido e HSTS no proxy da Lustoza |
| C. Dados pessoais | ✅ | Nenhum dado no repositório. Os scripts só mostram contagens e resumos sha256. As cópias são cifradas (AES-256) com `.hmac`, e a chave não sai do servidor |
| D. Acesso e auditoria | ✅ | A trilha continua append-only: os gatilhos voltaram na carga e barram UPDATE e DELETE com a conta do app. A conta do app não tem DDL. Os DEFINER passam a ser a conta das migrações (M2) |
| E. Persistência e continuidade | ✅ | Cópia diária às 02:00 com rotação que não perde as diárias (M4); carga com ensaio num temporário e estado explícito se falhar no meio (M5); cópia fora do CT105 todo dia (agendador da estação, sha256 e `.hmac` conferidos) |
| F. Cálculos | ✅ | Nenhum cálculo muda (o app é o da E9.5) |
| G. Qualidade | ✅ | `tests/unit/servidor-lustoza-scripts.test.js` (13 testes), `tests/integration/servidor-pacote-real.test.js` (o pacote REAL, montado no container, passa pelo `conferir-pacote.sh`; falha com o Dockerfile antigo) e o ensaio completo num Ubuntu 24.04 descartável (plano, seção 7) |
| H. Operação | ✅ | `enviar.ps1` diz o que ficou no ar pelo código de saída (B3); log das cópias gira (B9); medição de memória e disco em cada instalação |
| I. Documentação | ✅ | Plano atualizado para bater com o código (B10), Guia do Pedro com o endereço novo e esta Trilha |
| J. Migração | ✅ | Mudança dos dados em 08/12 com o mesmo sha256 geral nos quatro pontos (seção 4) |
| K. Padrão TI Serbom | ⚠️ | K12 continua (DA-37). B8 (chave da NodeSource sem impressão fixada) fica registrado (seção 3) |

## 3. Revisão independente (outro agente)
Revisou `deploy/servidor/` da branch só lendo, em 14/12/2026. **Nenhum Crítico. Um Alto, corrigido.**

| # | Severidade | Achado | Tratamento |
|---|---|---|---|
| A1 | Alto (**instalado 15/12**) | O `instalar.sh` abria como root um pacote de `releases/` (pasta do `deploy`) sem olhar o conteúdo: um link no pacote (ex.: `VERSAO` → a chave da cópia) mostraria um segredo, e o tar mantinha dono e modo de dentro | **Corrigido:** `conferir-pacote.sh` recusa link simbólico, link físico, dispositivo, fifo, caminho absoluto ou com `..`, antes de abrir; `tar --no-same-owner --no-same-permissions`; nova conferência depois de abrir; `VERSAO` só se for arquivo comum; `app.novo` é do root enquanto abre. **No CT105 em 15/12:** recusou o 1º pacote real, que tinha os atalhos de `node_modules/.bin` (links do `npm ci`). Correção na montagem, não na conferência: `npm ci --no-bin-links`, Prisma gerado pelo arquivo, montagem falha se sobrar link (`edb69d4`); nada no ar usa os atalhos. O pacote seguinte passou |
| M1 | Médio (**instalado 15/12**) | A migração rodava com o usuário do app (`pulso`), com a senha DDL no ambiente: o app no ar conseguiria lê-la em `/proc/<pid>/environ` | **Corrigido** com um usuário de sistema só para a migração, `pulso-migracao` (sem shell, no grupo `pulso` só para ler o código), criado pelo `preparar-servidor.sh`. A senha fica no `segredos/migracao.env` (root, 600) e entra só no ambiente desse processo; o `.env` do app vai numa cópia temporária dele em `/run`, apagada no fim. Preferi isso a rodar a migração como root: assim o código do pacote nunca roda como root, e o serviço continua no ar durante a migração. **No CT105 em 15/12:** `pulso-migracao` existe (nologin); a reinstalação migrou com ele; o app roda como `pulso`, só no grupo `pulso`, sem `Environment` no systemd, e `segredos/` é root 700; nenhuma cópia em `/run` nem processo da migração depois |
| M2 | Médio | Os DEFINER do dump eram removidos, e os gatilhos ficavam do root | **Corrigido:** trocados por `pulso_migracao@127.0.0.1`. Ensaio num MySQL 8.4.13 descartável (`pulso-revisao-tmp`, com o `.cnf` do CT105, apagado no fim): com a troca, o app grava, o UPDATE na trilha é barrado e a conta das migrações altera a tabela e o gatilho. **O mesmo ensaio mostrou que a remoção também funcionava** (o MySQL 8.4 deixa a conta das migrações alterar tabela com gatilho do root). A troca é para ficar igual a uma instalação nova |
| M3 | Médio | O `primeira-vez.sh` rodava como root de `/tmp/pulso-servidor`, gravável pelo `deploy`, e copiava segredos de `~deploy/entrada` sem olhar se eram links | **Corrigido:** a linha do Bruno copia o `primeira-vez.sh` para o `/root` e confere o sha256 antes de rodar; ele copia o resto da pasta para o root e confere o resumo calculado na estação (`resumo-scripts.mjs`, que imprime a linha pronta). A pasta de chegada fica do root durante a rodada, e cada segredo tem de ser arquivo comum com um link só, antes do `install` e do `shred` |
| M4 | Médio | Cópias com rótulo entravam na conta das 14: 14 `sudo backup.sh x` (sem senha para o `deploy`) apagavam todo o histórico | **Corrigido:** `rotacao-copias.sh` com contas separadas (14 diárias, 10 com rótulo), nenhuma com menos de 7 dias apagada; no máximo 5 cópias com rótulo por dia |
| M5 | Médio | Uma carga que falhasse no meio deixava o banco pela metade, sem dizer | **Corrigido:** ensaio num temporário antes (se falhar, o `pulso_homolog` nem é tocado); depois, marca `segredos/CARGA-INCOMPLETA` e mensagem de estado com o comando para recomeçar (`--retomar-incompleta`) |
| B1 | Baixo | `sha256sum -c` conferia o arquivo nomeado dentro do `.sha256`, e não necessariamente o pacote | **Corrigido:** compara o resumo do próprio pacote com o 1º campo |
| B2 | Baixo | `systemctl status … \| head` com `pipefail` podia abortar um script que já tinha subido | **Corrigido** |
| B3 | Baixo | Saída 1 para tudo: não dava para saber se a versão de antes estava no ar | **Corrigido:** 1 = recusado antes; 3 = migração falhou, nada trocado; 4 = trocou e não subiu. O `enviar.ps1` explica cada um |
| B4 | Baixo | `listar-backups.sh` falhava sem cópia nenhuma (glob vazio) | **Corrigido** (`find`) |
| B5 | Baixo | A passagem das cópias era `/tmp/pulso-copia`, que o `deploy` podia criar antes, como link | **Corrigido:** `/run/pulso-copia`, do root, grupo `deploy` só lendo |
| B6 | Baixo | `restaurar.sh` com um argumento só, ou `--sha256` sem valor, dava mensagens confusas | **Corrigido** |
| B7 | Baixo | O temporário da restauração sobrava se a conferência falhasse | **Corrigido** (`trap`) |
| B8 | Baixo | A chave da NodeSource entra sem impressão digital fixada | **Pendente:** não achei uma fonte da impressão que não fosse o próprio site. Risco baixo: o Node está fixado e retido (`apt-mark hold`), e a chave só é baixada quando o Node muda de versão. Registrado no script |
| B9 | Baixo | `backup.log` crescia sem limite | **Corrigido:** logrotate semanal, 8 semanas |
| B10 | Baixo | O plano dizia coisas que o código não fazia (`.env.migracao`, contas em `localhost`) | **Corrigido:** plano atualizado |

Fora da revisão, achados meus ao reler: a nova rodada do `preparar-servidor.sh` devolveria o `app/` ao usuário `pulso`
(corrigido: só cria na 1ª vez); o `backup.sh` contava as cópias com rótulo antes de criar a pasta (corrigido); o lint
acusava `URL` no `montar-pacote.mjs`, que já estava assim no HEAD (corrigido).

**Fica como está, de propósito:** os gatilhos que já estão no CT105 continuam com o DEFINER `root@localhost`, da carga de
08/12. O ensaio do M2 mostrou que funcionam igual (barram o UPDATE e deixam a conta das migrações trabalhar). Recriá-los
seria mexer no banco em uso sem ganho. A próxima restauração já usa o DEFINER novo.

## 4. Provas
- **Lint** (`npm run lint`) verde sobre o código final. **Testes** do `servidor-lustoza-scripts.test.js`: 12 de 12, rodando
  de verdade com o bash do Git:
  - `conferir-pacote.sh` contra pacotes montados à mão;
  - `rotacao-copias.sh` numa pasta temporária;
  - a troca do DEFINER;
  - os argumentos da restauração;
  - o resumo da estação igual ao calculado com o `sha256sum`;
  - `bash -n` em todos os `.sh` e o analisador do PowerShell nos `.ps1`.
  O que só existe no CT105 (root, systemd, MySQL) é conferido no texto dos scripts. Os resultados do `npm run test:unit`
  completo estão no relatório da entrega.
- **Ensaio** num Ubuntu 24.04 descartável, antes do CT105 (plano, seção 7). Ele foi feito com os scripts de antes da
  revisão. As correções de 14/12 foram conferidas nos testes acima e no MySQL descartável do M2; elas rodam no CT105 pela
  primeira vez no passo da seção 5.
- **CT105, 08/12/2026** (plano, seção 7):
  - `primeira-vez.sh` às 16h39 e o pacote `pulso-20261208-185359-395bd56` (24 migrações) às 16h40;
  - mudança dos dados das 16h42 às 16h57: o sha256 geral **`840536ae…`** foi igual na 8543 (duas leituras, com 10 min de
    intervalo), no MySQL descartável da estação, na restauração de teste do CT105 e na carga;
  - cópia transferida com o mesmo sha256 (`62f4805f…`);
  - cópia depois, `pulso_homolog-20261208-165735-depois-mudanca` (`d48919ec…`), baixada para a estação com o sha256
    conferido;
  - pelo endereço público: 200, certificado válido, `checkpoint-e9.5-approved`;
  - memória em 23%.
- **CT105, 15/12/2026 (correções da revisão instaladas):**
  - 10h38–10h40: cópia `…-antes-nsi-teste-pedro` (`041c7aa0…`, baixada e conferida; restauração de teste = banco vivo
    `b16f1833…`), pacote `3ac9bde` com o `instalar.sh` antigo (2 migrações: nsi28, nsi34), cópia `…-depois-3ac9bde`
    (`bc9de5d2…`; restauração de teste = banco vivo `0b515515…`, 1000 linhas);
  - 11h18: cópia `…-antes-scripts` (`894993a8…`, baixada e conferida; restauração de teste = `0b515515…`); scripts
    enviados (`primeira-vez.sh` `8644c39d…`) e `primeira-vez.sh` com a senha do Bruno: "PRIMEIRA VEZ CONCLUÍDA", código 0;
  - 1º reenvio do pacote: **recusado pelo A1** (links de `node_modules/.bin`), código 1, nada mudou no ar;
  - 15h47: cópia `…-antes-reenvio-3ac9bde` (`84cccefe…`, baixada pelo `baixar-backups.ps1` novo e conferida; restauração
    de teste = `0b515515…`);
  - 15h48: `enviar.ps1 -Versao 3ac9bde` com o Dockerfile corrigido: conferência do pacote ok, migração com
    `pulso-migracao` (nada pendente), no ar; memória 24%; banco depois = `0b515515…` (inalterado);
  - conferências: `pulso-migracao` existe; `/opt/pulso/conferir-pacote.sh` existe (root 755); `/api/ambiente` = `3ac9bde`;
    `/health/live` 200 pela URL pública; o app não alcança a senha da migração (item M1 acima);
  - tarefa "Pulso CT105 - copia diaria" registrada (07:30) e rodada uma vez: resultado 0, "tudo conferido".
- **CT105, 17/12/2026 (NSI-36, `checkpoint/nsi36-base-approved`, commit `99d1b5c`):**
  - 09:40: cópia `…-antes-nsi36` (`6f61539f…`, baixada e conferida; restauração de teste = banco vivo `0b515515…`, 44
    tabelas, 1000 linhas); pacote `pulso-20261217-123910-99d1b5c` (`d0d62381…`) montado da tag e aprovado pelo
    `conferir-pacote.sh` na estação;
  - 09:47: ninguém usando (nenhuma requisição nos 15 min anteriores, pelo journal do serviço); cópia
    `…-antes-instalar-nsi36` (`7b3da124…`); `enviar.ps1 -Pacote`: uma migração (`20261216120000_nsi36_projetos`), no ar
    às 09:48, código 0; memória 25%;
  - conferências: `/api/ambiente` = `checkpoint-nsi36-base-approved`; `/`, `/login`, `/health/live` e `/projetos` 200 pela
    URL pública com certificado válido e HSTS; `/api/projetos` sem sessão = 401; o item "Projetos" vai oculto no HTML;
  - banco depois, tabela a tabela contra a cópia de logo antes: as 35 tabelas com dado **idênticas**; só mudaram
    `_prisma_migrations` (26 → 27) e `projetos` (nova, vazia); 45 tabelas, 1001 linhas, `4fd98ce9…`.
- **Estação, 17/12/2026 (cópia diária):** a tarefa "só com o Bruno logado" abria uma janela; fechada, morreu em 16/12
  (`0xC000013A`), e a rodada de 17/12 se perdeu. As cópias de 16 e 17/12 foram baixadas e conferidas à mão às 09:40.
  `agendar-baixar-backups.ps1` corrigido (segundo plano com o Bruno logado ou não, S4U sem senha guardada; recupera a
  rodada perdida, acorda a máquina, 3 novas tentativas a cada 30 min; para no erro em vez de dizer "registrada"; teste
  SRV-AGENDA-001). Registrar exige administrador: o Bruno roda.

## 5. Para fechar (com o Bruno)
1. ~~Aplicar as correções no CT105~~ — feito em 15/12 (seção 4).
2. ~~Registrar a tarefa diária da estação~~ — feito em 15/12; em 17/12 a tarefa foi refeita para rodar em segundo plano
   (seção 4), registrada pelo Bruno como administrador.
3. Aceite → merge na `main` e tag `checkpoint/servidor-lustoza-approved`.
