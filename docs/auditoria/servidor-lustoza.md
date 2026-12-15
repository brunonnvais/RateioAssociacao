# Trilha de Validação TI Serbom (v1.1) — homologação no servidor da Lustoza (CT105)

**Escopo:** a branch `deploy/servidor-lustoza` (só `deploy/servidor/`, o plano `docs/planos/servidor-lustoza.md`, o Guia do
Pedro e um teste unitário). **O código do app é o da `checkpoint/e9.5-approved`, sem mudança.** O que esta entrega troca é
onde a homologação roda: da 8543 (Docker na estação) para o CT105 da Lustoza (Ubuntu 24.04, sem Docker, 1 GB, 1 CPU), em
`https://pulso.gruposerbom.com.br`.

Data: 15/12/2026. Auditor: Claude Code, autor dos scripts. **A CT105 está no ar desde 08/12/2026 com os dados da 8543**, e
a 8543 foi desligada depois do aceite do Bruno em 08/12. **O merge na `main` e a tag aguardam o aceite do Bruno.** Trilha
curta.

## 1. Parecer
**Aprovada, com uma condição pendente:**
1. revisão independente sem Crítico; o único Alto (A1) e os cinco Médios foram corrigidos (seção 3);
2. o lint e os testes unitários verdes sobre o código final (seção 4);
3. **pendente:** aplicar as correções no CT105 (seção 5). Os scripts que estão hoje no servidor são os de 08/12, sem as
   correções da revisão. O app no ar não muda.

## 2. Blocos A a K
| Bloco | Situação | Evidência |
|---|---|---|
| A. Integridade e rastreabilidade | ✅ | Plano, commits pequenos na branch, pacote montado de uma tag (`git archive`) com `.sha256`, conferido no servidor contra o resumo do próprio pacote (B1) |
| B. Segurança | ✅ | Pacote só com arquivos e pastas, aberto sem dono nem modo de dentro (A1). A senha das migrações não fica ao alcance do usuário do app (M1). Scripts que rodam como root saem de uma cópia do root conferida pelo resumo da estação (M3). Sudo curto do `deploy` (9 regras, sem paginador, sem `restaurar carregar` nem `criar-banco`). HTTPS com certificado válido e HSTS no proxy da Lustoza |
| C. Dados pessoais | ✅ | Nenhum dado no repositório. Os scripts só mostram contagens e resumos sha256. As cópias são cifradas (AES-256) com `.hmac`, e a chave não sai do servidor |
| D. Acesso e auditoria | ✅ | A trilha continua append-only: os gatilhos voltaram na carga e barram UPDATE e DELETE com a conta do app. A conta do app não tem DDL. Os DEFINER passam a ser a conta das migrações (M2) |
| E. Persistência e continuidade | ✅ | Cópia diária às 02:00 com rotação que não perde as diárias (M4); carga com ensaio num temporário e estado explícito se falhar no meio (M5); cópia fora do CT105 todo dia (agendador da estação, sha256 e `.hmac` conferidos) |
| F. Cálculos | ✅ | Nenhum cálculo muda (o app é o da E9.5) |
| G. Qualidade | ✅ | `tests/unit/servidor-lustoza-scripts.test.js` (12 testes) e o ensaio completo num Ubuntu 24.04 descartável (plano, seção 7) |
| H. Operação | ✅ | `enviar.ps1` diz o que ficou no ar pelo código de saída (B3); log das cópias gira (B9); medição de memória e disco em cada instalação |
| I. Documentação | ✅ | Plano atualizado para bater com o código (B10), Guia do Pedro com o endereço novo e esta Trilha |
| J. Migração | ✅ | Mudança dos dados em 08/12 com o mesmo sha256 geral nos quatro pontos (seção 4) |
| K. Padrão TI Serbom | ⚠️ | K12 continua (DA-37). B8 (chave da NodeSource sem impressão fixada) fica registrado (seção 3) |

## 3. Revisão independente (outro agente)
Revisou `deploy/servidor/` da branch só lendo, em 14/12/2026. **Nenhum Crítico. Um Alto, corrigido.**

| # | Severidade | Achado | Tratamento |
|---|---|---|---|
| A1 | Alto | O `instalar.sh` abria como root um pacote de `releases/` (pasta do `deploy`) sem olhar o conteúdo: um link no pacote (ex.: `VERSAO` → a chave da cópia) mostraria um segredo, e o tar mantinha dono e modo de dentro | **Corrigido:** `conferir-pacote.sh` recusa link simbólico, link físico, dispositivo, fifo, caminho absoluto ou com `..`, antes de abrir; `tar --no-same-owner --no-same-permissions`; nova conferência depois de abrir; `VERSAO` só se for arquivo comum; `app.novo` é do root enquanto abre |
| M1 | Médio | A migração rodava com o usuário do app (`pulso`), com a senha DDL no ambiente: o app no ar conseguiria lê-la em `/proc/<pid>/environ` | **Corrigido** com um usuário de sistema só para a migração, `pulso-migracao` (sem shell, no grupo `pulso` só para ler o código), criado pelo `preparar-servidor.sh`. A senha fica no `segredos/migracao.env` (root, 600) e entra só no ambiente desse processo; o `.env` do app vai numa cópia temporária dele em `/run`, apagada no fim. Preferi isso a rodar a migração como root: assim o código do pacote nunca roda como root, e o serviço continua no ar durante a migração |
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
- **Nada foi rodado no CT105 nem na homologação nesta etapa** (nenhum ssh).

## 5. Para fechar (com o Bruno)
1. Aplicar as correções no CT105. É a linha do `resumo-scripts.mjs`, que roda o `primeira-vez.sh` de novo: pula o que já
   está feito, cria o usuário `pulso-migracao`, instala os scripts novos e o logrotate. Antes disso, uma cópia com rótulo
   baixada para a estação.
2. Registrar a tarefa diária da estação (`agendar-baixar-backups.ps1`) e conferir o 1º `baixar-backups.log`.
3. Aceite → merge na `main` e tag `checkpoint/servidor-lustoza-approved`.
