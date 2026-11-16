-- E9, item 1 (revisão técnica de 07/11/2026, 1.2): ajustes já lançados no ABL (que nunca entraram no valor cobrado).
-- SOMENTE LEITURA: só SELECT. Escrita para o Bruno conferir; NÃO foi executada pelo agente em nenhuma base.
-- Mostra a competência, o estado do ABL no mês, o cliente (código e nome), o valor, a justificativa, quem lançou e quando, e se o
-- ajuste foi excluído. Os ajustes excluídos aparecem marcados (não valem, mas ficam na lista para a conferência).
SELECT
  c.mes                                   AS competencia,
  cr.estado                               AS estado_do_abl,
  a.id                                    AS ajuste_id,
  cli.id                                  AS cliente_id,
  cli.short_name                          AS cliente,
  a.tipo,
  a.valor_centavos / 100                  AS valor_reais,
  a.justificativa,
  a.mes_referencia                        AS corrige_o_mes,
  a.mostrar                               AS no_demonstrativo,
  u.login                                 AS lancado_por,
  a.criado_em,
  a.excluido_em,
  a.motivo_exclusao
FROM ajustes a
JOIN competencia_rateios cr ON cr.id = a.competencia_rateio_id
JOIN competencias c        ON c.id = cr.competencia_id
LEFT JOIN clientes cli     ON cli.id = a.cliente_id
LEFT JOIN users u          ON u.id = a.criado_por
WHERE cr.rateio = 'ABL'
ORDER BY c.mes, a.criado_em;
