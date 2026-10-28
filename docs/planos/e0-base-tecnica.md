# E0 — Base técnica

Primeira entrega. Base: `main` em `3fa20cd` (plano aprovado). Branch `feature/e0-base-tecnica`.

## O que entra

### 1. Oráculo do SIGA (`tests/oraculo/`; DA-35, DA-36)
- **Extrator:** `scripts/oraculo/extrair-siga.mjs`.
  - Lê o SIGA v39.30 local (`docs/referencia/`, fora do Git) e confere o SHA-256 de cada arquivo de origem.
  - Copia **só as declarações de cálculo**, sem seeds, telas, PDF ou dados pessoais:

    | Arquivo do oráculo | Declarações |
    |---|---|
    | `g3.js` | `g3rsCalc` e dependências de 14/15 |
    | `g1g2.js` | tarifa de 16:13-23 |
    | `gerador.js` | `gerCalc` |
    | `lixo.js` | `lixoCalc` |
    | `abl.js` | gross-up e exceção de 18:588-643 |

    O `lancarRateio` (lê o DOM) fica para a E4.
  - **Fixtures:** gera `tests/oraculo/fixtures/*.json` rodando o SIGA original completo (seeds, patches e a simulação do botão "Carregar da planilha" no G3).
  - **Nomes → códigos:** troca nas declarações e nas fixtures, pela tabela local `docs/referencia/mapa-clientes.local.json`.
    - Um código por nome distinto do SIGA; no G3, `CLI-01` a `CLI-06`.
    - A identidade real ("Sendas" é o Assaí?) é assunto do cadastro (DA-30).
    - **Falha** se sobrar qualquer nome da tabela na saída.
- **Testes:** `tests/oraculo/*.test.js` carrega as declarações num `vm` e confere:
  - CT06/CT07 do PMBOK (set/2026, tolerância R$ 0,01);
  - ago/2026 do G3;
  - os exemplos de G1+G2, gerador, lixo e ABL levantados na análise.
- Os três scripts exploratórios salvos do Temp (`tests/oraculo/_origem-scratchpad/`) são substituídos pelo extrator e apagados.

### 2. Base copiada do PeopleFlow v21 e adaptada
Sem nenhuma referência ao PeopleFlow em tempo de execução. Prefixo das variáveis de ambiente: `RA_`.

| Parte | Origem | Adaptação |
|---|---|---|
| Ferramentas | `.editorconfig`, `.gitattributes`, `.nvmrc`, prettier, eslint, `package.json` (versões exatas) | nome, scripts |
| Configuração | `config.js`, `db-guard.js`, `logger.js` | só ambiente, porta, banco, sessão, origem pública e versão. Saem Vértice, organograma, embaralhamento e SMTP |
| HTTP | `http/app.js`, `static-files.js`, `auth-routes.js` | mesmos cabeçalhos, CSP, Origin, correlação, 415 para corpo compactado |
| Login | `core/auth/*`, `adapters/auth/jwt-sessions.js` | igual: scrypt, cookie `__Host-` HttpOnly/Secure/Strict, 30 min, limite de tentativas |
| Acesso | `core/access/authorizer.js`, catálogo e seed | módulos do Rateio; perfis ADMIN, OPERADOR, APROVADOR, FINANCEIRO e DIRETORIA como **seed** |
| Trilha | `core/audit/*` | igual (append-only por trigger, mesma transação) |
| Aprovações | `core/approvals/approval-service.js` | **reescrita simplificada** (ADR 0003). O original tem RH, DP, gestor de centro de custo, procuração e salário. Fica o essencial: pedido, executor por tipo, quem pede não aprova, uma pendência por registro, reprovar com motivo, versão otimista, aprovação reexecuta o caso de uso na mesma transação da trilha |
| Usuários e perfis | `core/users`, `core/access/access-admin-service.js`, rotas e telas | só login, nome, ativo, perfis e senha inicial (sem e-mail, DA-29). Mudança de perfil passa pela fila (K06) |
| Banco | `prisma/schema.prisma` (User, Profile, UserProfile, Grant, AuditEntry, ApprovalRequest) | uma migration inicial com os triggers |
| Front-end | `index.html`, `css/`, `fonts/`, `dom.js` (`el()`), `api.js`, `app.js`, `routes.js`, grid, telas de login, conta, usuários, perfis e aprovações | tema igual; marca "Rateio da Associação"; menu dos módulos futuros oculto até existirem |
| Scripts | `secret-scan`, `audit-check`, `db-migrate`, `dev-seed`, `dev-server`, `criar-primeiro-admin`, `prisma-generate-if-needed`, `homolog-backup`, `montar-pacote-ti` | nomes, portas, bancos |
| Docker e pacote TI | `Dockerfile` (por digest, sem root), `docker-compose.yml`, `db/init`, `deploy/pacote-ti/*` | containers e volumes `rateio-*`; MySQL 3320 (só dev); HTTPS 8543; backup cifrado com teste de restauração |
| Testes | arquitetura do core, config, db-guard, logger, HTTP/segurança, login, acesso, trilha, aprovações, usuários; integração MySQL; E2E (login, perfis, aprovação) | adaptados |
| Documentos | `CLAUDE.md`, `README.md`, `docs/estado-da-arquitetura.md`, `docs/fluxo-de-desenvolvimento.md`, `docs/decisoes-tecnicas/` (ADRs) | do Rateio |

### 3. Trilha de Validação
`docs/auditoria/e0.md`, blocos A a K sobre o código novo.

## Fora da E0
Tudo da E1 em diante: clientes, parâmetros, competências, cálculos, PDF e Excel. A biblioteca de PDF e a de Excel entram quando forem usadas (E2/E6, DA-27).

## Ambiente
| Item | Valor |
|---|---|
| Bancos | `rateio_dev`, `rateio_test` e `rateio_test_e2e`, com usuários separados |
| Portas | MySQL 127.0.0.1:3320, app 5190, E2E 5191, HTTPS 8543 |

## Pronto quando
- `npm run ci` verde.
- O oráculo reproduz CT06/CT07.
- Login, perfis, fila de aprovação e trilha funcionam no navegador.
- A restauração do backup foi testada.
- Revisão independente feita, Trilha A–K registrada e aprovação do Bruno.
