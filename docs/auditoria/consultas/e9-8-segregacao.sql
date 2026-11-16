-- E9, item 8 (revisão técnica de 07/11/2026, 2.1; DA-41): quem, HOJE, acumula uma aprovação de cobrança (cadastro, parâmetros,
-- fechamento do mês ou emissão) com a administração de acesso (editar perfis, editar usuários ou aprovar pedidos de acesso),
-- somando os perfis ATIVOS da pessoa.
-- Por que conferir ANTES de instalar a E9: com a regra no catálogo, o autorizador NEGA a aprovação de cobrança a quem acumula as
-- duas (falha segura; a administração continua). Cada linha é uma pessoa que, depois da E9, deixa de decidir aquele tipo de
-- pedido até sair de um dos perfis (pela fila de acesso).
-- SOMENTE LEITURA: só SELECT. Escrita para o Bruno conferir; NÃO foi executada pelo agente em nenhuma base.
SELECT
  u.login                                   AS pessoa,
  aprova.module                             AS aprovacao_de_cobranca,
  GROUP_CONCAT(DISTINCT pa.code ORDER BY pa.code)  AS perfis_com_a_aprovacao,
  GROUP_CONCAT(DISTINCT CONCAT(adm.module, ':', adm.action) ORDER BY adm.module) AS administracao_de_acesso,
  GROUP_CONCAT(DISTINCT pb.code ORDER BY pb.code)  AS perfis_com_a_administracao
FROM users u
JOIN user_profiles upa ON upa.user_id = u.id
JOIN profiles pa ON pa.id = upa.profile_id AND pa.active = 1
JOIN profile_grants aprova ON aprova.profile_id = pa.id
  AND aprova.action = 'approve'
  AND aprova.module IN ('approvals-registry', 'approvals-parameters', 'approvals-competence', 'approvals-emission')
JOIN user_profiles upb ON upb.user_id = u.id
JOIN profiles pb ON pb.id = upb.profile_id AND pb.active = 1
JOIN profile_grants adm ON adm.profile_id = pb.id
  AND ((adm.module = 'access-profiles' AND adm.action = 'edit')
    OR (adm.module = 'users' AND adm.action = 'edit')
    OR (adm.module = 'approvals-access' AND adm.action = 'approve'))
WHERE u.active = 1
GROUP BY u.login, aprova.module
ORDER BY u.login, aprova.module;
