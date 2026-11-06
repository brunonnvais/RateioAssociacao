# E8 — O sistema passa a se chamar Pulso

**Origem:** decisão do Tadeu, repassada pelo Bruno em 06/11/2026. O sistema passa a se chamar **Pulso** e vai cobrir, além dos
5 rateios, as atividades de Facilities do Departamento Condomínio (o resto do SIGA; plano em `docs/planos/fase2-facilities.md`,
sem código até a aprovação). Esta entrega **só renomeia**: nenhuma regra de negócio muda.

## 1. O que muda e o que fica

| Muda para Pulso | Fica |
|---|---|
| O **nome do sistema**: telas, título da página, login, logo e ícone, rodapé dos PDFs, metadados dos PDFs e do Excel, comunicados, guias, roteiros, README, CLAUDE.md, faixa da homologação, mensagens do servidor | O **rateio da associação como função**: os 5 rateios, as telas e os documentos de cada um ("Rateio de energia elétrica — G3", "Rateio-Energia-G1G2-2026-09.xlsx" etc.) |
| Os **identificadores técnicos** (o TI ainda não instalou nada): prefixo `RA_` do `.env` → `PULSO_`; bancos `rateio_dev`/`rateio_test` → `pulso_dev`/`pulso_test`; descartáveis `ra_test_*`, `ra_it_*`, `ra_e2e_*` → `pulso_test_*`, `pulso_it_*`, `pulso_e2e_*`; homologação `ra_homolog` → `pulso_homolog` e as contas `ra_app`, `ra_migracao`, `ra_backup` → `pulso_*`; container `rateio-mysql` → `pulso-mysql` e o volume; imagem `rateio-homolog` → `pulso-homolog`; pacote `dist/Rateio-homologacao` → `dist/Pulso-homologacao`; projeto do compose `rateio-homologacao` → `pulso-homologacao`; pasta `/opt/rateio` → `/opt/pulso`; cookie `__Host-ra_session` → `__Host-pulso_session`; guias `.docx`; nome do pacote npm; cópia do repositório `rateio-associacao-*.bundle` → `pulso-*.bundle` | O **histórico do Git** e as **tags** `checkpoint/e0…e7.2-approved` (nada reescrito) |
| | A pasta `C:\Projetos\RateioAssociacao` e o repositório no GitHub (só mudam se o Bruno pedir) |
| | As **migrations já aplicadas** (o Prisma confere o checksum; o comentário da migration da E0 cita o nome antigo e fica) |
| | Os **registros históricos**: `docs/auditoria/e0…e7.md`, `docs/planos/e0…e7.2` e as capturas do QA (`docs/qa/`) contam o que foi feito com o nome da época |
| | O número dos demonstrativos `RA-AAAA-NNNNNN` (DA-34): "RA" é o **rateio**, a função que continua. Pergunta ao Bruno no relatório (seção 6) |

## 2. Dados do ambiente de desenvolvimento (DA-50)
O banco `rateio_dev` do container `rateio-mysql` tem os testes do Bruno. Sem apagar nada:
1. `mysqldump` do `rateio_dev` (cópia no scratchpad, fora do Git);
2. sobe o `pulso-mysql` na mesma porta 3320, com volume novo e os bancos `pulso_dev`/`pulso_test`. O compose **substitui** o
   container `rateio-mysql` (é o mesmo serviço); o **volume** `rateio-mysql-data`, com os dados, **fica**;
3. as migrations criam o `pulso_dev` e os **dados** da cópia voltam nele (só os INSERTs: os triggers do dump citam o usuário
   antigo; os da migration valem). Conferido: as mesmas linhas, tabela a tabela. `npm run db:preparar:dev` confere a semente;
4. o `.env` local troca as chaves `RA_*` por `PULSO_*` e os nomes dos bancos e usuários (as senhas ficam); cópia do `.env`
   antigo ao lado (`.env.antes-e8`, fora do Git).

O volume antigo fica para o Bruno apagar quando quiser (`docker volume rm rateioassociacao_rateio-mysql-data`).

## 3. Pacote da homologação
- Nomes novos em todo o pacote (imagem, compose, contas do MySQL, cópia de segurança, apêndice do roteiro de subida).
- `npm run pacote:testar` **do zero**. A atualização a partir de um pacote anterior à E8 **não** se aplica: nenhum pacote foi
  instalado (o TI ainda não instalou) e os nomes mudaram (banco, contas, volumes). Registrado no roteiro de subida. O teste de
  atualização volta a valer a partir do pacote da E8.

## 4. Teste do nome
`tests/unit/nome-do-sistema.test.js`:
- falha se algum arquivo versionado (texto) tiver **"Rateio da Associação"** — o nome do sistema, com maiúsculas — fora de uma
  lista fechada de registros históricos (cada um com o motivo: auditorias e planos de E0–E7.2, a migration da E0, este plano);
- a função continua escrita como "rateio da associação" (minúsculas) ou pelo nome de cada rateio, e não é barrada;
- falha também se sobrar identificador técnico antigo: `RA_` como chave de configuração, `rateio-mysql`, `rateio-homolog`,
  `Rateio-homologacao`, `__Host-ra_`, `ra_homolog`, `ra_test_`;
- confere que a tela, o PDF e o Excel dizem "Pulso".

## 5. Passos
1. Este plano (1º commit).
2. Código, configuração, pacote, testes e documentos com o nome novo; logo e ícone com "Pulso".
3. Migração do ambiente de desenvolvimento (seção 2).
4. `npm run ci` verde; `npm run pacote:ti -- --versao <tag>` e `npm run pacote:testar` do zero.
5. Revisão independente (outro agente) e Trilha A–K em `docs/auditoria/e8.md`.
6. Aceite do Bruno → merge → tag `checkpoint/e8-approved` → pacote da tag → cópia no OneDrive → push.

## 6. Perguntas ao Bruno — respondidas no aceite da E8 (06/11/2026)
1. Número dos demonstrativos: **fica `RA-AAAA-NNNNNN`** (RA = documento de rateio). Os módulos de Facilities terão prefixos
   próprios quando emitirem documentos.
2. Grafia: **"Pulso"** em textos e telas; o logo pode usar PULSO.
3. Pasta local (`RateioAssociacao`) e repositório no GitHub: **ficam como estão** por enquanto.
