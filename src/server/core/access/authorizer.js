// F35 — Autorização no servidor (P4). A identidade é só { userId }, resolvida no servidor pelo provedor de identidade
// [PENDENTE — PADRÃO DA CASA]. Usuário, perfis e permissões são SEMPRE lidos do repositório: nada vindo do navegador é confiado.
// Falha segura: qualquer dúvida nega. Sem cache: mudanças valem na próxima verificação.
import { ACTIONS, MODULES, SEGREGATION_RULES, isKnownAction, isKnownModule } from './catalog.js';
import { AccessDeniedError, requirePolicy } from '../shared/errors.js';

/**
 * @typedef {{ userId: string }} Identity
 * @typedef {{ id: string, active: boolean, systemKey?: string|null }} Profile
 * @typedef {{ profileId: string, module: string, action: string }} Grant
 * @typedef {{ getUser(id: string): Promise<{ id: string, active: boolean, profileIds: string[] }|null>,
 *             getProfiles(ids: string[]): Promise<Profile[]>,
 *             findGrants(profileIds: string[]): Promise<Grant[]> }} AccessReader
 * @typedef {(input: { user: object, activeProfiles: Profile[], grants: Grant[], module: string, action: string }) => boolean} ProfileCombination
 */

/**
 * Estratégia para usuário com VÁRIOS perfis: UNIÃO das permissões dos perfis ativos.
 * [ASSUNÇÃO FUNCIONAL TEMPORÁRIA] — a baseline v2.1 não define a regra (P-47: união, maior privilégio, perfil principal ou outra).
 * Substituível: o autorizador recebe a estratégia por injeção, sem padrão.
 * @type {ProfileCombination}
 */
export function unionOfActiveProfiles({ activeProfiles, grants, module, action }) {
  const activeIds = new Set(activeProfiles.map((profile) => profile.id));
  return grants.some((grant) => activeIds.has(grant.profileId) && grant.module === module && grant.action === action);
}

/**
 * Segregação de funções (P-87): a permissão protegida (ex.: "Salário × ver") é NEGADA a quem também tem a permissão em
 * conflito (ex.: "Perfis de acesso × editar"), mesmo que venham de perfis diferentes. Falha segura: nega o dado sensível.
 */
function segregated(check, module, action) {
  return SEGREGATION_RULES.some(
    (rule) => rule.module === module && rule.action === action && check(rule.conflict.module, rule.conflict.action),
  );
}

/** @param {{ store: AccessReader, combineProfiles: ProfileCombination }} deps */
export function createAuthorizer({ store, combineProfiles }) {
  requirePolicy(combineProfiles, 'combinação de permissões de vários perfis', 'P-47');

  /** Usuário ativo e seus perfis ATIVOS, lidos do repositório; null em qualquer dúvida. */
  async function resolve(identity) {
    if (!identity || typeof identity.userId !== 'string' || identity.userId === '') {
      return null;
    }

    const user = await store.getUser(identity.userId);
    if (!user || user.active !== true || !Array.isArray(user.profileIds) || user.profileIds.length === 0) {
      return null;
    }

    const activeProfiles = (await store.getProfiles(user.profileIds)).filter((profile) => profile.active === true);
    return activeProfiles.length === 0 ? null : { user, activeProfiles };
  }

  /** @param {Identity} identity */
  async function can(identity, module, action) {
    if (!isKnownModule(module) || !isKnownAction(action)) {
      return false;
    }

    const resolved = await resolve(identity);
    if (!resolved) {
      return false;
    }

    const grants = await store.findGrants(resolved.activeProfiles.map((profile) => profile.id));
    const has = (m, a) => combineProfiles({ ...resolved, grants, module: m, action: a }) === true;
    return has(module, action) && !segregated(has, module, action);
  }

  /**
   * Todas as permissões ("módulo:ação") da identidade, com a MESMA regra de combinação do `can`, numa leitura só.
   * Serve à interface (ex.: mostrar o item de menu); a proteção real continua em cada `ensure` no servidor.
   * @param {Identity} identity
   * @returns {Promise<string[]>}
   */
  async function permissionsOf(identity) {
    const resolved = await resolve(identity);
    if (!resolved) {
      return [];
    }

    const grants = await store.findGrants(resolved.activeProfiles.map((profile) => profile.id));
    const granted = [];
    for (const module of Object.keys(MODULES)) {
      for (const action of Object.keys(ACTIONS)) {
        const has = (m, a) => combineProfiles({ ...resolved, grants, module: m, action: a }) === true;
        if (has(module, action) && !segregated(has, module, action)) {
          granted.push(`${module}:${action}`);
        }
      }
    }

    return granted;
  }

  return Object.freeze({
    can,
    permissionsOf,

    /** Lança AccessDeniedError (mensagem única, sem detalhe) se não autorizado. */
    async ensure(identity, module, action) {
      if (!(await can(identity, module, action))) {
        throw new AccessDeniedError();
      }
    },
  });
}
