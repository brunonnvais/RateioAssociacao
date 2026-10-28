// [ASSUNÇÃO TÉCNICA TEMPORÁRIA] Repositório de acesso (F35) em memória (T-07). Removível.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError, ValidationError } from '../../core/shared/errors.js';

export function createMemoryAccessStore() {
  const users = new Map();
  const profiles = new Map();
  const grants = new Map();
  const grantKey = ({ profileId, module, action }) => `${profileId}|${module}|${action}`;
  const copy = (value) => structuredClone(value);

  return Object.freeze({
    ...transactional([users, profiles, grants]),
    /** Usuários são provisionados pela autenticação (etapa própria); aqui só para testes e desenvolvimento. Perfil inexistente é recusado. */
    async saveUser(user) {
      if (!user.profileIds.every((profileId) => profiles.has(profileId))) {
        throw new TypeError('Perfil inexistente no vínculo do usuário.');
      }

      users.set(user.id, copy({ ...user, profileIds: [...new Set(user.profileIds)] }));
    },
    async getUser(id) {
      return users.has(id) ? copy(users.get(id)) : null;
    },
    async listUsers() {
      return [...users.values()].map(copy);
    },

    async insertProfile(profile) {
      // systemKey única (no banco real: índice único). Perfis sem systemKey (null) não colidem.
      const systemKey = profile.systemKey ?? null;
      if (systemKey !== null && [...profiles.values()].some((existing) => existing.systemKey === systemKey)) {
        throw new TypeError('Já existe um perfil com esta identidade técnica (systemKey).');
      }

      // Código único (no banco real: índice único, comparação exata).
      if ([...profiles.values()].some((existing) => existing.code === profile.code)) {
        throw new ValidationError('duplicate-code', 'Já existe um perfil com este código.', { field: 'código' });
      }

      // Nome único sem diferenciar maiúsculas (no banco real: índice único com collation utf8mb4_0900_as_ci).
      const fold = (name) => String(name).normalize('NFC').toUpperCase();
      if ([...profiles.values()].some((existing) => fold(existing.name) === fold(profile.name))) {
        throw new ValidationError('duplicate-name', 'Já existe um perfil com este nome.', { field: 'nome' });
      }

      profiles.set(profile.id, copy(profile));
    },
    async getProfile(id) {
      return profiles.has(id) ? copy(profiles.get(id)) : null;
    },
    async getProfiles(ids) {
      return ids.filter((id) => profiles.has(id)).map((id) => copy(profiles.get(id)));
    },
    async listProfiles() {
      return [...profiles.values()].map(copy);
    },
    async updateProfile(profile, expectedVersion) {
      const current = profiles.get(profile.id);
      if (current?.version !== expectedVersion) {
        throw new ConcurrencyError();
      }

      // systemKey é imutável (no banco real: coluna sem UPDATE pela aplicação).
      if ((current.systemKey ?? null) !== (profile.systemKey ?? null)) {
        throw new TypeError('A identidade técnica (systemKey) de um perfil não pode ser alterada.');
      }

      profiles.set(profile.id, copy(profile));
    },

    async addGrant(grant) {
      grants.set(grantKey(grant), copy(grant));
    },
    async removeGrant(grant) {
      grants.delete(grantKey(grant));
    },
    async findGrants(profileIds) {
      return [...grants.values()].filter((grant) => profileIds.includes(grant.profileId)).map(copy);
    },
    async listGrants() {
      return [...grants.values()].map(copy);
    },
  });
}
