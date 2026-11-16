// Diretório de usuários para a fila de aprovação: situação e login de cada usuário, a partir do repositório de acesso e
// das credenciais. Fora do núcleo (junta dois adaptadores).

/**
 * @param {{ accessStore: { getUser(id: string): Promise<object|null>, listUsers(): Promise<object[]> },
 *           credentials: { findLoginByUserId(id: string): Promise<string|null>, findAccount(id: string): Promise<object|null> } }} deps
 */
export function createUserDirectory({ accessStore, credentials }) {
  const loginOf = async (userId) => (typeof userId === 'string' ? credentials.findLoginByUserId(userId) : null);
  return Object.freeze({
    loginOf,
    /** Quem gerou a senha provisória atual (ou anterior) do usuário (revisão da E0, A1); null se ninguém. */
    async passwordIssuedBy(userId) {
      const account = typeof userId === 'string' ? await credentials.findAccount(userId) : null;
      return account?.passwordIssuedBy ?? null;
    },
    /** E9 (revisão de 07/11/2026, 1.1): o histórico de quem gerou as senhas provisórias do usuário. */
    async issuancesFor(userId) {
      return typeof userId === 'string' && credentials.issuancesFor ? credentials.issuancesFor(userId) : [];
    },
    /** Revisão independente da E9 (5): os perfis da pessoa AGORA (quem entrou no perfil depois do pedido também não decide). */
    async profileIdsOf(userId) {
      const user = typeof userId === 'string' ? await accessStore.getUser(userId) : null;
      return user?.profileIds ?? [];
    },
    async isActive(userId) {
      const user = typeof userId === 'string' ? await accessStore.getUser(userId) : null;
      return user?.active === true;
    },
    /** Usuários ativos com login, em ordem de login. */
    async listActive() {
      const users = (await accessStore.listUsers()).filter((user) => user.active === true);
      const withLogin = await Promise.all(users.map(async (user) => ({ userId: user.id, login: await loginOf(user.id) })));
      return withLogin.filter((user) => user.login).sort((a, b) => a.login.localeCompare(b.login, 'pt-BR'));
    },
  });
}
