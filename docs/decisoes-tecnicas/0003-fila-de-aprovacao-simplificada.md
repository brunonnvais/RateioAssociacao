# ADR 0003 — Fila de aprovação simplificada

**Situação:** aceita (E0).

**Origem:** prompt (dupla aprovação: quem lança não aprova), Trilha K06, DA-31.

## Contexto
A fila do PeopleFlow tem 970 linhas e depende de regras de RH que não existem no Rateio:
- gestor de centro de custo;
- procuração;
- perguntas e devolução para revisão;
- prazo em dias úteis e escalonamento.

## Decisão
`src/server/core/approvals/approval-service.js` foi reescrito com o mesmo contrato do portão (`approval-queue-gate`) e do repositório (`approval_requests`, com o `payload` em JSON):
- **Pedido:** toda gravação vira pedido (resposta 202) e nada muda até a aprovação.
- **Etapas:**
  - correm em sequência;
  - cada etapa tem um tipo, e o tipo diz qual permissão decide (`STEP_PERMISSIONS`);
  - na E0 só existe o tipo `access`, decidido por "Aprovações de acesso × aprovar";
  - as próximas entregas acrescentam tipos (competência, parâmetros, demonstrativos).
- **Quem pediu nunca aprova:** a API também responde 403.
- **Uma pendência por registro:** garantida pelo índice único `pending_lock`.
- **Aprovar:** reexecuta o caso de uso como quem pediu, com as mesmas validações, na mesma transação da decisão e da trilha.
- **Reprovar:** exige motivo e não muda nada.
- **Versão otimista:** impede decidir sobre um pedido desatualizado.
