// Segregação de funções somando os perfis de uma PESSOA (revisão técnica de 07/11/2026, 2.1; DA-41). Usada por quem muda perfis
// (access-admin-service) e por quem cria ou reativa usuários (user-admin-service): nenhum caminho junta, na mesma pessoa,
// permissões que o catálogo segrega. O autorizador continua negando, em tempo de execução, o que escapar (dado antigo).
import { ACTIONS, MODULES, segregationViolation } from './catalog.js';

const permissionLabel = ({ module, action }) => `${MODULES[module].label} — ${ACTIONS[action].toLocaleLowerCase('pt-BR')}`;

/** A mesma regra somando os perfis de uma pessoa. */
export const personSegregationMessage = (rule, who) =>
  `"${permissionLabel(rule)}" e "${permissionLabel(rule.conflict)}" não podem ficar com a mesma pessoa (segregação de funções): ${who} ficaria com as duas, somando os perfis.`;

/**
 * A regra violada (ou null) pela soma dos perfis ATIVOS em `profileIds`. `override` troca, para um perfil, as permissões
 * (grants) e/ou a situação (active) pelo que o pedido faria.
 * @param {{ getProfiles(ids: string[]): Promise<object[]>, findGrants(ids: string[]): Promise<object[]> }} store
 */
export async function personViolation(store, profileIds, override = null) {
  const permissions = [];
  for (const profile of await store.getProfiles([...new Set(profileIds)])) {
    const target = override && profile.id === override.profileId;
    if (!(target && override.active !== undefined && override.active !== null ? override.active : profile.active)) continue;
    const grants = target && override.grants ? override.grants : await store.findGrants([profile.id]);
    permissions.push(...grants.map((grant) => `${grant.module}:${grant.action}`));
  }

  return segregationViolation(permissions);
}
