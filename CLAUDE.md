# Pulso — guia para agentes

## 1. O que é
**Pulso** (nome decidido pelo Tadeu em 06/11/2026; o nome anterior ficou na pasta e no repositório, RateioAssociacao): sistema da TI do Grupo Serbom que substitui o
SIGA (HTML único da área de Facilities do Departamento Condomínio) no Centro Logístico VSA Anhanguera. Fase 1 (pronta até a
E7.2): os rateios — Energia G3, Energia G1+G2, área ABL, gerador G3 e lixo orgânico —, com demonstrativo PDF por cliente, Excel
interno e comunicado. Fase 2: as demais atividades de Facilities (plano em `docs/planos/fase2-facilities.md`, sem código até a
aprovação). Responsável: **Bruno Novais** (TI). Executor principal: Claude Code.

**Fase atual:** E0 a E8 aprovadas (E8 = renome para Pulso, aceite em 06/11/2026). Fase 2 (Facilities): plano aceito como
direção, **sem código** até a ordem das entregas ser ajustada com as respostas da reunião de 06/11 e aprovada. Exceção por
ordem do Bruno (17/12/2026): a base do PROJETOS (GEP, NSI-36), sem regra do SIGA, na `main` (`docs/auditoria/nsi36.md`). **Nunca
antecipar uma entrega sem aprovação explícita do Bruno.** O "rateio da associação" continua existindo como **função** (os rateios); como nome do sistema, só "Pulso".

## 2. Fontes (hierarquia)
1. `docs/plano.md` — plano APROVADO (28/10/2026): modelo de dados, telas, regras com origem no SIGA, entregas.
2. `docs/decisoes-em-aberto.md` — decisões (DA-xx). Regra geral do Bruno: **nas divergências prompt × SIGA, vale o código do
   SIGA** (é ele que reproduz o PMBOK); no painel de conferência vale o prompt.
3. `docs/referencia/` (FORA DO GIT, só na máquina): código do SIGA v39.30, auditoria, Trilha de Validação TI Serbom, PMBOK e
   a tabela nome → código dos clientes. Ler o SIGA só como especificação de regra, nunca como arquitetura.
4. `tests/oraculo/` — o próprio código de cálculo do SIGA como oráculo de teste (ver o README de lá).
5. Projeto modelo: `C:\Projetos\PeopleFlow-v21` (SÓ LEITURA; nunca referenciar em tempo de execução nem compartilhar
   container, volume, chave ou porta).

## 3. Regras fundamentais
- **Não inventar regra.** Lacuna → `docs/decisoes-em-aberto.md` e pergunta ao Bruno.
- **Zero constante de negócio no código**: percentuais, fatores, clientes, contratos, taxas → tabela com vigência (E1).
- **Clientes por ID**, nunca por nome em texto. Nas fixtures e no oráculo, **só códigos** (`CLI-xx`, DA-35); nomes reais só no
  cadastro em homologação. Documentos de regra podem citar o nome.
- **Dinheiro em centavos** (ou racional exato no cálculo), arredondando a linha e fechando pelo maior resto.
- Regra de negócio só em `src/server/core` (sem banco, rede, relógio ou aleatório — teste de arquitetura).
- **Autorização sempre no servidor**, em toda rota; perfis são dados (ADMIN, OPERADOR, APROVADOR, FINANCEIRO, DIRETORIA).
- **Dupla aprovação**: toda gravação de usuários, perfis e parâmetros vira pedido; quem pede não aprova (K06).
- **Trilha append-only** (trigger), na mesma transação da alteração.
- Front em JavaScript puro, DOM montado com `el()` — **nunca `innerHTML` com dado**.
- **Migrations preservam dados (DA-50):** nunca apagar ou recriar tabela com dados; a partir da E7, toda migration com teste
  de migração sobre base preenchida.
- Dados reais só em homologação. Nenhum dado pessoal no repositório (SIGA tem seeds com nomes e e-mails: ficam fora).

## 4. Segurança
- Nenhum segredo no Git (`.env` local; `.env.example` sem valores; `npm run secrets:scan`).
- Teste nunca usa banco de Development/Produção (trava `src/server/db-guard.js`; bancos `pulso_test_*`).
- Logs sem dado pessoal, senha, token ou e-mail (`src/server/logger.js`).
- Dependências com versão exata e publicadas há ≥ 2 semanas; `npm run audit` com exceções datadas (`security/`).

## 5. Fluxo
Branch por entrega (`feature/eN-...`) → plano da entrega no 1º commit (`docs/planos/`) → código + testes → `npm run ci` verde →
revisão independente (outro agente) → Trilha de Validação A–K em `docs/auditoria/eN.md` → **aprovação explícita do Bruno** →
merge → tag `checkpoint/eN-approved`. Commits com autor `tilicencas.serbom@gmail.com` (`git config user.email`).
Detalhes: `docs/fluxo-de-desenvolvimento.md`.

## 6. Comandos (PowerShell, na raiz)
```powershell
Copy-Item .env.example .env       # preencher senhas (nunca versionar)
npm install
npm run db:up                     # MySQL 8.4 (container pulso-mysql, 127.0.0.1:3320)
npm run db:migrate                # prisma migrate deploy no banco do PULSO_ENV (trava de banco)
npm run db:seed:dev               # SÓ development: perfis oficiais + usuários fictícios (senha: PULSO_DEV_USERS_PASSWORD)
npm run db:preparar:dev           # SÓ development: migrations + semente (rodar depois de puxar uma entrega nova)
npm start                         # http://127.0.0.1:5190
npm run test:unit                 # rápidos (node:test) + oráculo do SIGA
npm run test:integration          # MySQL real (bancos pulso_test_*)
npm run test:e2e                  # Playwright + Edge (porta 5191)
npm run oraculo:extrair           # regenera tests/oraculo (precisa de docs/referencia/)
npm run ci                        # portão completo
```

## 7. Onde fica cada coisa
| O quê | Onde |
|---|---|
| Plano e decisões | `docs/plano.md` · `docs/decisoes-em-aberto.md` · `docs/planos/` |
| ADRs | `docs/decisoes-tecnicas/` |
| Estado da arquitetura | `docs/estado-da-arquitetura.md` |
| Auditoria (Trilha A–K) por entrega | `docs/auditoria/` |
| Servidor | `src/server/` (core, adapters, http) · Front: `src/web/` · Banco: `prisma/`, `db/` |
| Oráculo do SIGA | `tests/oraculo/` · extrator em `scripts/oraculo/` |
| Pacote de homologação | `deploy/pacote-ti/` · `scripts/montar-pacote-ti.js` · `Dockerfile` |
