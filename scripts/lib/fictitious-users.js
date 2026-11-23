// Usuários FICTÍCIOS de desenvolvimento, um por perfil oficial (dois ADMIN: quem pede não aprova), e o seed que os grava.
// Usado pelo `npm run db:seed:dev` (banco de Development) e pelos testes (bancos descartáveis pulso_test_*). Nenhum dado real.
import { applyInitialAccessSeed, INITIAL_GRANTS, INITIAL_PROFILES } from '../../src/server/core/access/seed.js';
import { hashPassword } from '../../src/server/core/auth/password.js';

export const FICTITIOUS_USERS = Object.freeze([
  Object.freeze({ login: 'admin.ficticio', profile: 'ADMIN' }),
  // Mudança de usuários e perfis é aprovada por OUTRA pessoa com "Aprovações de acesso × aprovar" (K06).
  Object.freeze({ login: 'admin2.ficticio', profile: 'ADMIN' }),
  Object.freeze({ login: 'operador.ficticio', profile: 'OPERADOR' }),
  Object.freeze({ login: 'aprovador.ficticio', profile: 'APROVADOR' }),
  Object.freeze({ login: 'financeiro.ficticio', profile: 'FINANCEIRO' }),
  Object.freeze({ login: 'diretoria.ficticio', profile: 'DIRETORIA' }),
]);

/**
 * E9.0.1 (Bruno, 17/11/2026): usuários de QA no localhost, um por perfil oficial (dois ADMIN), com login em formato de e-mail
 * no domínio reservado exemplo.test (nunca entrega). SÓ no banco de Development (npm run db:seed:dev); os testes continuam
 * com os .ficticio. As credenciais vão para .qa/credenciais-qa.txt (fora do Git), nunca para a tela.
 */
export const QA_USERS = Object.freeze([
  Object.freeze({ login: 'qa.admin@exemplo.test', profile: 'ADMIN' }),
  Object.freeze({ login: 'qa.admin2@exemplo.test', profile: 'ADMIN' }),
  Object.freeze({ login: 'qa.operador@exemplo.test', profile: 'OPERADOR' }),
  Object.freeze({ login: 'qa.aprovador@exemplo.test', profile: 'APROVADOR' }),
  Object.freeze({ login: 'qa.financeiro@exemplo.test', profile: 'FINANCEIRO' }),
  Object.freeze({ login: 'qa.diretoria@exemplo.test', profile: 'DIRETORIA' }),
  // E9.4.1 (DA-83): a combinação do usuário-chave da homologação (OPERADOR + DIRETORIA), para o QA da autoaprovação.
  Object.freeze({ login: 'qa.operador.diretoria@exemplo.test', profile: Object.freeze(['OPERADOR', 'DIRETORIA']) }),
]);

/**
 * Cria os perfis oficiais (se o banco ainda não tiver perfis) e os usuários fictícios. Idempotente: rodar de novo só
 * redefine a senha e o perfil de cada um. A senha nunca é registrada nem devolvida.
 * SOMENTE DESENVOLVIMENTO/TESTE: num banco já semeado, acrescenta as permissões iniciais que faltarem (as entregas novas
 * trazem módulos novos). Pode devolver uma permissão retirada à mão do perfil oficial — por isso não é usado em produção.
 * @param {{ access: object, credentials: object, password: string, newId: () => string, log?: (line: string) => void,
 *           audit?: { record(entry: object): Promise<object> } | null }} deps
 */
export async function seedFictitiousUsers({
  access,
  credentials,
  password,
  newId,
  log = () => {},
  audit = null,
  users = FICTITIOUS_USERS,
}) {
  const passwordHash = await hashPassword(password); // aplica a política mínima (12+ caracteres)

  if ((await access.listProfiles()).length === 0) {
    await applyInitialAccessSeed(access, newId, { audit }); // com audit, a criação dos perfis vai para a trilha (QA da E0)
    log(`Perfis oficiais criados (${INITIAL_PROFILES.map((profile) => profile.code).join(', ')}).`);
  }

  for (const official of INITIAL_PROFILES) {
    if (!(await access.listProfiles()).some((profile) => profile.systemKey === official.systemKey)) {
      await access.insertProfile({ id: newId(), ...official, active: true, version: 1 });
      log(`Perfil oficial criado: ${official.code} (${official.name}).`);
    }
  }

  const profiles = await access.listProfiles();
  // Perfil oficial pela identidade técnica (systemKey), nunca pelo código visível.
  const officialId = new Map(
    INITIAL_PROFILES.map(({ code, systemKey }) => [code, profiles.find((profile) => profile.systemKey === systemKey)?.id]),
  );
  const existingGrants = new Set((await access.listGrants()).map((grant) => `${grant.profileId}|${grant.module}|${grant.action}`));
  for (const grant of INITIAL_GRANTS) {
    const profileId = officialId.get(grant.profile);
    if (profileId && !existingGrants.has(`${profileId}|${grant.module}|${grant.action}`)) {
      await access.addGrant({ profileId, module: grant.module, action: grant.action });
      log(`Permissão inicial acrescentada: ${grant.profile} × ${grant.module} × ${grant.action} (${grant.origin})`);
    }
  }

  for (const { login, profile } of users) {
    const existing = await credentials.findByLogin(login);
    const userId = existing?.userId ?? newId();
    // E9.2: `profile` pode ser uma lista (pessoa com mais de um perfil, como o Pedro: OPERADOR + DIRETORIA).
    const codes = [profile].flat();
    await access.saveUser({ id: userId, active: true, profileIds: codes.map((code) => officialId.get(code)) });
    await credentials.setCredentials(userId, login, passwordHash);
    log(`${existing ? 'Atualizado' : 'Criado'}: ${login} (${codes.join(' + ')})`);
  }

  // Conferência final (QA da E2, item 2): a matriz dos perfis oficiais tem TODAS as permissões iniciais (E0+E1+E2, DA-45).
  const granted = new Set((await access.listGrants()).map((grant) => `${grant.profileId}|${grant.module}|${grant.action}`));
  const missing = INITIAL_GRANTS.filter((grant) => !granted.has(`${officialId.get(grant.profile)}|${grant.module}|${grant.action}`));
  if (missing.length > 0) {
    throw new Error(`Matriz incompleta depois da semente: ${missing.map((g) => `${g.profile} × ${g.module} × ${g.action}`).join('; ')}`);
  }

  log(
    `Matriz conferida: ${INITIAL_GRANTS.length} permissões iniciais nos ${INITIAL_PROFILES.length} perfis oficiais; ${users.length} usuários fictícios.`,
  );
}
