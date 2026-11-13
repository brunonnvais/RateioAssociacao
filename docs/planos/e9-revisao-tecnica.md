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
| 3 | 🟠 2.6 Imagem base do Node sem a última correção de segurança | **feito**: `node:24.22.1-bookworm-slim` (segurança de 20/10/2026; construção de 28/10/2026) e openssl `3.0.22-1~deb12u2` (segurança do Debian de 21/10/2026: o `deb12u1` saiu do espelho e a imagem do `main` não montava mais). Pendentes: Node 24.22.3 (segurança de 10/11/2026) a partir de 24/11/2026; MySQL 8.4.13 a conferir a partir de 17/11/2026 |
| 4 | 🟠 2.5 Limite de tentativas de login pode bloquear todos (mesmo IP) | depois do item 3 |
| 5 | 🟠 2.7 Alerta de cópia de segurança atrasada (> 26 h) | depois do item 4. **Evidência:** na homologação provisória **não há cópia de 10/11/2026** (há 09/11 15:55 e 16:01, depois 11, 12 e 13/11 às 02:00); o log do serviço mostra três partidas no intervalo — a estação ou o Docker estavam desligados às 02:00 de 10/11, e nada avisou |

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
