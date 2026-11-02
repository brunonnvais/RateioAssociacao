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

## Já previstos no plano (seção 6, E6)
Painel de conferência com bloqueio (a parte que depende do cálculo já entrou na E4: DA-54); PDFs (G3, G1+G2, gerador, lixo,
orçamento ABL); Excel interno; versões e numeração das emissões.
