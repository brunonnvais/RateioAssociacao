// Invariantes do acesso (revisão independente da E0, M1). Toda mudança de perfis, permissões, pessoas nos perfis ou situação
// de usuários precisa deixar o sistema administrável e a fila decidível:
//   - pelo menos um usuário ativo num perfil ativo que ADMINISTRA perfis (ver + editar);
//   - pelo menos DOIS usuários ativos que podem aprovar pedidos de acesso — quem pede não aprova, então com um só a fila
//     trava para sempre (nem a correção seria aprovada).

/** Mínimo de aprovadores de acesso ativos (quem pede não aprova: com menos de dois, ninguém decide o pedido do outro). */
export const MIN_ACCESS_APPROVERS = 2;

export const LAST_ADMIN_MESSAGE = 'Pelo menos um perfil ativo precisa administrar os perfis.';
export const MIN_APPROVERS_MESSAGE = `Pelo menos ${MIN_ACCESS_APPROVERS} pessoas ativas precisam poder aprovar pedidos de acesso: quem pede não aprova, e com menos a fila de aprovação trava.`;

/**
 * Problema que a situação (já com a mudança simulada) causaria, ou null.
 * @param {{ users: { id: string, active: boolean, profileIds: string[] }[], profiles: { id: string, active: boolean }[],
 *           grants: { profileId: string, module: string, action: string }[] }} state
 * @returns {{ code: string, message: string }|null}
 */
export function accessInvariantProblem({ users, profiles, grants }) {
  const activeProfiles = new Set(profiles.filter((profile) => profile.active === true).map((profile) => profile.id));
  const has = (profileId, module, action) =>
    activeProfiles.has(profileId) && grants.some((g) => g.profileId === profileId && g.module === module && g.action === action);
  const activeUsers = users.filter((user) => user.active === true);
  const administers = (user) => user.profileIds.some((id) => has(id, 'access-profiles', 'view') && has(id, 'access-profiles', 'edit'));
  const approves = (user) => user.profileIds.some((id) => has(id, 'approvals-access', 'approve'));
  if (!activeUsers.some(administers)) return { code: 'last-administrator', message: LAST_ADMIN_MESSAGE };
  if (activeUsers.filter(approves).length < MIN_ACCESS_APPROVERS) return { code: 'min-approvers', message: MIN_APPROVERS_MESSAGE };
  return null;
}
