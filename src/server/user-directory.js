// Diretório de usuários para a fila de aprovação: situação e login de cada usuário, a partir do repositório de acesso e
// das credenciais. Fora do núcleo (junta dois adaptadores).

/**
 * @param {{ accessStore: { getUser(id: string): Promise<object|null>, listUsers(): Promise<object[]> },
 *           credentials: { findLoginByUserId(id: string): Promise<string|null> } }} deps
 */
export function createUserDirectory({ accessStore, credentials }) {
  const loginOf = async (userId) => (typeof userId === 'string' ? credentials.findLoginByUserId(userId) : null);
  return Object.freeze({
    loginOf,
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
