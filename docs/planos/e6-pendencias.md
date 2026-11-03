# Pendências reunidas para a E6 (Saídas e conferência)

Itens aceitos pelo Bruno para entrar na E6. O plano da E6 (`docs/planos/e6-...md`, no 1º commit da entrega) parte desta lista.

## Pedidos do Bruno
| Origem | Item |
|---|---|
| DA-51 (aprovação da E2) | Botão "Copiar do mês anterior" na manutenção designada do G3: só **preenche o campo para conferência**, sem gravar sozinho, e mantém o aviso de "mês igual ao anterior". Opcional. |
| DA-53 (aprovação da E4) | **Tela de alteração do lançamento ABL** (pela fila, com justificativa), para não precisar excluir e relançar. A API `PUT` já existe e tem teste. |
| QA da E4, item 1 (02/11/2026) | Comunicado do ABL: `{{participacao}}` sai sem "%" e `{{valor}}` sem "R$". Incluir a unidade no próprio campo ou explicar na tela do modelo quais campos vêm sem unidade. |
| QA da E4, item 2 (02/11/2026) | Erro de exceção no lançamento ABL (valor negociado sem justificativa, NF diferente sem justificativa): levar o foco ao campo de justificativa **do cliente com erro**, como já acontece nos cadastros. |
| QA da E4, item 3 (02/11/2026) | Texto da trava do fechamento: "As entradas de a Energia G1+G2" → "da Energia G1+G2". **Já corrigido no código** em `97f235a` (30/10), com teste da mensagem (QA-E4-F1); a tela vista no QA ainda rodava o servidor anterior. Conferir na E6. |

## Ressalvas da E4 (`docs/auditoria/e4.md`, seção 6)
- **Modelo do comunicado:** pode haver mais de um vigente; vale o primeiro pela ordem. Limitar a um, se a área preferir.
- **Grupo inativo** é recusado na tela do lançamento ABL, mas a API ainda aceita.
- **Chave estrangeira** em `abl_participantes` (junto com a ressalva B7 da E1).

## Situação na E6 (bloco 5, 02/11/2026)
| Item | Situação |
|---|---|
| Tela de alteração do lançamento ABL (DA-53) | **Feito.** "Alterar lançamento" em cada lançamento ativo, já preenchido; vai pela fila com justificativa (`PUT` agora vira pedido; quem aprova: DA-57, em aberto). Unidade (ABL-TC-004) e E2E (`e4-abl.spec.js`). |
| Unidades do comunicado | **Feito (explicação na tela).** A dica do "Modelo do comunicado" diz que `{{participacao}}`, `{{valor}}` e `{{area}}` vêm sem unidade, com exemplo. Mudar o campo dobraria a unidade nos modelos já escritos ("R$ {{valor}}"). |
| Foco na justificativa do cliente com erro | **Feito**, no lançamento novo e na alteração: o erro do servidor (`participantes.N.campo`) abre a linha do cliente e põe o foco no campo (E2E). |
| "da Energia G1+G2" | **Conferido**: corrigido em `97f235a`, com a mensagem testada em QA-E4-F1. |
| Copiar do mês anterior (DA-51) | **Feito**: botão na manutenção designada do G3; só preenche o campo (não grava). O painel não compara os campos do mês do G3; se a área quiser o aviso "igual ao anterior" também para eles, é uma linha de configuração. |
| Um só modelo de comunicado vigente | **Pergunta ao Bruno** ("se a área preferir"): segue valendo o primeiro pela ordem. |
| Grupo inativo pela API | **Feito**: o lançamento recusa grupo inativo (`inactive-group`) e a tela só lista os ativos; na alteração, o grupo que o lançamento já tinha continua valendo. |
| Chave estrangeira em `abl_participantes` | **Feito**: migration `20261102150000_e6_fk_abl_participantes` (lançamento, cliente e grupo; só acrescenta restrições, DA-50). |

## Já previstos no plano (seção 6, E6)
Painel de conferência com bloqueio (a parte que depende do cálculo já entrou na E4: DA-54); PDFs (G3, G1+G2, gerador, lixo,
orçamento ABL); Excel interno; versões e numeração das emissões.
