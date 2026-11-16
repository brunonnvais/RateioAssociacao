-- E9, item 2 (revisão técnica de 07/11/2026, 1.1): conferência do passado — algum administrador gerou a senha provisória de uma
-- pessoa e, nos 30 dias seguintes, DECIDIU (aprovou ou reprovou) um pedido feito com o usuário dessa pessoa? É o caminho que a
-- dupla aprovação não barrava antes da E9 (ele viu a senha e poderia ter feito o pedido entrando como ela).
-- SOMENTE LEITURA: só SELECT. Escrita para o Bruno conferir; NÃO foi executada pelo agente em nenhuma base.
-- Fonte da geração: a trilha (audit_entries, context.origin = 'issue-temporary-password'), que existe desde a E0 e é append-only.
-- Fonte da decisão: as etapas do pedido (approval_requests.payload.steps[*].decidedBy / decidedAt).
-- Cada linha é um caso a olhar: não prova fraude (o pedido pode ser legítimo), só mostra onde a regra nova teria barrado.
SELECT
  gen.occurred_at                       AS provisoria_gerada_em,
  emissor.login                         AS gerada_por,
  pessoa.login                          AS senha_de,
  r.id                                  AS pedido_id,
  r.label                               AS pedido,
  r.module                              AS modulo,
  r.requested_at                        AS pedido_em,
  etapa.decision                        AS decisao,
  etapa.decided_at                      AS decidido_em,
  r.status                              AS situacao_do_pedido
FROM audit_entries gen
JOIN approval_requests r
  ON r.requested_by = gen.entity_id
 AND r.requested_at >= gen.occurred_at
 AND r.requested_at <= gen.occurred_at + INTERVAL 30 DAY
JOIN JSON_TABLE(
       r.payload, '$.steps[*]'
       COLUMNS (
         decided_by VARCHAR(36) PATH '$.decidedBy',
         decided_at VARCHAR(40) PATH '$.decidedAt',
         decision   VARCHAR(16) PATH '$.decision'
       )
     ) AS etapa
  ON etapa.decided_by = gen.actor_user_id
LEFT JOIN users emissor ON emissor.id = gen.actor_user_id
LEFT JOIN users pessoa  ON pessoa.id  = gen.entity_id
WHERE gen.entity_type = 'user'
  AND JSON_UNQUOTE(JSON_EXTRACT(gen.context, '$.origin')) = 'issue-temporary-password'
ORDER BY gen.occurred_at, r.requested_at;
