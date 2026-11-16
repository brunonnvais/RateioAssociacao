// Usuário logado (padrão da casa: /api/usuarios/me). Lido do banco a cada requisição: usuário inativo ou removido
// deixa de ter sessão válida imediatamente. Devolve só o necessário para a interface (login, perfis ativos e permissões
// "módulo:ação" para montar o menu — a proteção real é sempre a do servidor em cada caso de uso).

/**
 * @param {{ accessStore: { getUser(id: string): Promise<object|null>, getProfiles(ids: string[]): Promise<object[]> },
 *           credentials: { findLoginByUserId(userId: string): Promise<string|null> },
 *           authorizer: { permissionsOf(identity: { userId: string }): Promise<string[]> } }} deps
 */
export function createCurrentUserReader({ accessStore, credentials, authorizer }) {
  return async function describeUser(userId) {
    const user = await accessStore.getUser(userId);
    if (!user || user.active !== true) {
      return null;
    }

    const login = await credentials.findLoginByUserId(userId);
    if (!login) {
      return null;
    }

    const profiles = (await accessStore.getProfiles(user.profileIds))
      .filter((profile) => profile.active === true)
      .map(({ code, name }) => ({ code, name }))
      .sort((a, b) => a.code.localeCompare(b.code));
    // E9 (revisão de 07/11/2026, 1.1): enquanto a troca da senha provisória está pendente, a pessoa vê quem a gerou e quando.
    const account = credentials.findAccount ? await credentials.findAccount(userId) : null;
    const last = account?.mustChangePassword && credentials.issuancesFor ? (await credentials.issuancesFor(userId)).at(-1) : null;
    const senhaProvisoria = last
      ? { geradaPor: (await credentials.findLoginByUserId(last.issuedBy)) ?? '(usuário removido)', em: last.issuedAt }
      : null;
    return { id: user.id, login, profiles, permissions: await authorizer.permissionsOf({ userId }), senhaProvisoria };
  };
}
