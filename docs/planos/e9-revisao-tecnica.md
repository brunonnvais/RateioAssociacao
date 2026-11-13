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
| 5 | 🟠 2.7 Alerta de cópia de segurança atrasada (> 26 h) | depois do item 4. **Evidência:** na homologação provisória **não há cópia de 10/11/2026** (há 09/11 15:55 e 16:01, depois 11, 12 e 13/11 às 02:00); o log do serviço mostra três partidas no intervalo — a estação ou o Docker estavam desligados às 02:00 de 10/11, e nada avisou |

## Acréscimos à E9 (Bruno, 13/11/2026)
| # | O quê | Situação |
|---|---|---|
| A1 | `qs` 6.16.2 (DA-40), atrasado desde 10/11/2026 | **feito**: `overrides` 6.16.1 → 6.16.2 (publicado em 27/10/2026); DA-40 atualizada |
| A2 | Rotina de revisão das imagens (resposta ao 2.6), em `docs/`, com as datas conhecidas: MySQL 8.4.13 a partir de 17/11/2026, Node 24.22.3 a partir de 24/11/2026 | **feito**: `docs/homologacao/revisao-das-imagens.md`. Ajuste do Bruno (13/11): Node a partir de **25/11** (aviso de segurança de 11/11); MySQL com o digest e a data de construção (03/11) que dão o 17/11 |
| A3 | Trazer a E8.4 (reinício da cópia) para esta branch depois da aprovação dela, antes da aprovação da E9: o pacote sai com o roteiro e o teste do reinício. Nenhum pacote nem mexida na homologação até lá | aguarda a aprovação da E8.4 |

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
