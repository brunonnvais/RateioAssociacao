// Pessoas iniciais da homologação (ou produção), criadas por COMANDO NO SERVIDOR, já ativas e sem passar pela fila (base:
// PeopleFlow b10/A14): os dois primeiros administradores. É a única exceção à dupla aprovação: sem dois administradores,
// ninguém aprovaria o primeiro acesso (quem pede não aprova). Só roda se ainda não houver administrador ativo; tudo numa
// transação; cada pessoa com a senha provisória no próprio arquivo (nunca na tela) e troca obrigatória no 1º acesso.
// Fica na trilha como "comando de inicialização no servidor".
import { randomInt, randomUUID } from 'node:crypto';
import { applyInitialAccessSeed } from '../../src/server/core/access/seed.js';
import { hashPassword } from '../../src/server/core/auth/password.js';
import { generateTemporaryPassword, TEMPORARY_PASSWORD_HOURS } from '../../src/server/core/auth/password-policy.js';

/** No máximo duas pessoas: os dois primeiros administradores. */
export const MAX_BOOTSTRAP_PEOPLE = 2;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {{ access: object, credentials: object, audit: { record(entry: object): Promise<object> },
 *           transaction: (work: () => Promise<void>) => Promise<void>,
 *           people: Array<{ email: string, groups: string[], file: string }>,
 *           writeSecret: (file: string, content: string) => void, reserveFiles?: (files: string[]) => { release(): void },
 *           newId?: () => string, now?: () => Date,
 *           random?: (max: number) => number }} deps
 * @returns {Promise<Array<{ email: string, groups: string[], file: string }>>}
 */
export async function bootstrapInitialUsers({
  access,
  credentials,
  audit,
  transaction,
  people,
  writeSecret,
  reserveFiles = () => ({ release() {} }),
  newId = randomUUID,
  now = () => new Date(),
  random = randomInt,
}) {
  const wanted = (people ?? []).map((person) => ({
    email: String(person.email ?? '')
      .trim()
      .toLowerCase(),
    groups: [...new Set((person.groups ?? []).map((code) => String(code).trim().toUpperCase()).filter(Boolean))],
    file: person.file,
  }));
  // Revisão da E0 (M1): com um só administrador, ninguém aprovaria o primeiro pedido (quem pede não aprova).
  if (wanted.length !== MAX_BOOTSTRAP_PEOPLE) {
    throw new Error(`Informe exatamente ${MAX_BOOTSTRAP_PEOPLE} pessoas (os dois primeiros administradores): quem pede não aprova.`);
  }

  for (const person of wanted) {
    if (!EMAIL.test(person.email) || !person.file || person.groups.length === 0) {
      throw new Error('Cada pessoa precisa de --email, --perfis e --arquivo.');
    }
  }

  if (new Set(wanted.map((person) => person.email)).size !== wanted.length) throw new Error('E-mails repetidos.');
  if (new Set(wanted.map((person) => person.file)).size !== wanted.length) throw new Error('Cada pessoa precisa do próprio arquivo.');
  if (!wanted.every((person) => person.groups.includes('ADMIN'))) throw new Error('As duas pessoas precisam estar no perfil ADMIN.');

  // perfis oficiais, com a criação na trilha (QA da E0: o histórico do perfil não começa vazio)
  if ((await access.listProfiles()).length === 0) await applyInitialAccessSeed(access, newId, { audit });
  const byCode = new Map((await access.listProfiles()).map((profile) => [profile.code, profile]));
  const unknown = wanted.flatMap((person) => person.groups).filter((code) => !byCode.has(code));
  if (unknown.length > 0) throw new Error(`Perfil inexistente: ${[...new Set(unknown)].join(', ')}.`);
  const admin = byCode.get('ADMIN');
  if ((await access.listUsers()).some((user) => user.active && user.profileIds.includes(admin.id))) {
    throw new Error('Já existe administrador ativo: os demais usuários são criados pela tela Usuários (dupla checagem).');
  }

  for (const person of wanted) {
    if (await credentials.findByLogin(person.email)) throw new Error('Um dos e-mails já tem usuário.');
  }

  // Revisão: os arquivos são reservados ANTES de gravar (existe, caminho errado, sem permissão → nada é criado); se o banco
  // falhar, a reserva é desfeita. Assim nunca fica administrador sem o arquivo da senha.
  const reservation = reserveFiles(wanted.map((person) => person.file));
  const created = [];
  const at = now();
  try {
    await transaction(async () => {
      for (const person of wanted) {
        const id = newId();
        const temporary = generateTemporaryPassword(random);
        const passwordHash = await hashPassword(temporary);
        await access.saveUser({ id, active: true, profileIds: person.groups.map((code) => byCode.get(code).id) });
        await credentials.setCredentials(id, person.email, passwordHash);
        await credentials.setPassword(id, {
          passwordHash,
          passwordHistory: [],
          passwordChangedAt: at.toISOString(),
          mustChangePassword: true,
          temporaryPasswordExpiresAt: new Date(at.getTime() + TEMPORARY_PASSWORD_HOURS * 3_600_000).toISOString(),
        });
        await audit.record({
          actorUserId: 'sistema-inicializacao',
          operation: 'create',
          entityType: 'user',
          entityId: id,
          after: { login: person.email, groups: person.groups, bootstrap: true },
          correlationId: `inicializacao-${newId()}`,
          context: { actorLogin: 'comando de inicialização no servidor', origin: 'bootstrap' },
        });
        created.push({ ...person, temporary });
      }
    });
  } catch (error) {
    reservation.release();
    throw error;
  }

  // Depois de gravar: cada senha só no arquivo da pessoa (criado sem sobrescrever outro, acesso restrito).
  for (const person of created) {
    writeSecret(
      person.file,
      `Usuário: ${person.email}\nSenha provisória (vale ${TEMPORARY_PASSWORD_HOURS} h; troca obrigatória no 1º acesso): ${person.temporary}\n`,
    );
  }

  return created.map(({ email, groups, file }) => ({ email, groups, file }));
}

/**
 * Renova a senha provisória (24 h, arquivo novo) de UMA das pessoas criadas pelo comando inicial, só se
 * ela ainda não fez o 1º acesso (sem e-mail do TI não há reenvio, e o comando não roda de novo). Não cria usuário nem muda
 * perfis; quem já tem senha definitiva é recusado. Trilha sem a senha. Sessão aberta com a antiga cai.
 * @param {{ access: object, credentials: object, audit: { record(entry: object): Promise<object>, list(filter: object): Promise<object[]> },
 *           transaction: (work: () => Promise<void>) => Promise<void>, email: string, file: string,
 *           writeSecret: (file: string, content: string) => void, reserveFiles?: (files: string[]) => { release(): void },
 *           newId?: () => string, now?: () => Date, random?: (max: number) => number }} deps
 * @returns {Promise<{ email: string, file: string, expiresAt: string }>}
 */
export async function renewBootstrapPassword({
  access,
  credentials,
  audit,
  transaction,
  email,
  file,
  writeSecret,
  reserveFiles = () => ({ release() {} }),
  newId = randomUUID,
  now = () => new Date(),
  random = randomInt,
}) {
  const login = String(email ?? '')
    .trim()
    .toLowerCase();
  if (!EMAIL.test(login) || !file) throw new Error('Informe --renovar <e-mail> e --arquivo <arquivo novo da senha>.');
  const account = await credentials.findByLogin(login);
  const userId = account?.userId ?? account?.id ?? null;
  const user = userId ? await access.getUser(userId) : null;
  const createdByCommand = userId
    ? (await audit.list({ entityType: 'user', entityId: userId })).some(
        (entry) => entry.operation === 'create' && entry.after?.bootstrap === true,
      )
    : false;
  // Mesma mensagem para "não existe" e "não foi criado pelo comando": o comando só renova as pessoas iniciais.
  if (!user || !createdByCommand) throw new Error('Este e-mail não é de uma das pessoas criadas pelo comando inicial.');
  if (user.active !== true) throw new Error('A pessoa está inativa: nada foi renovado.');
  if (account.mustChangePassword !== true) {
    throw new Error('A pessoa já tem senha definitiva: ela usa "Esqueci a senha" na tela de entrada. Nada foi renovado.');
  }

  const reservation = reserveFiles([file]);
  const temporary = generateTemporaryPassword(random);
  const at = now();
  const expiresAt = new Date(at.getTime() + TEMPORARY_PASSWORD_HOURS * 3_600_000).toISOString();
  try {
    await transaction(async () => {
      const current = await credentials.findByLogin(login); // de novo, dentro da transação (corrida com o 1º acesso)
      if (current?.mustChangePassword !== true) throw new Error('A pessoa acabou de definir a senha: nada foi renovado.');
      const passwordHash = await hashPassword(temporary);
      await credentials.setPassword(userId, {
        passwordHash,
        passwordHistory: [],
        passwordChangedAt: at.toISOString(),
        mustChangePassword: true,
        temporaryPasswordExpiresAt: expiresAt,
      });
      await credentials.bumpSessionVersion(userId);
      await audit.record({
        actorUserId: 'sistema-inicializacao',
        operation: 'update',
        entityType: 'user',
        entityId: userId,
        before: { mustChangePassword: true, temporaryPasswordExpiresAt: current.temporaryPasswordExpiresAt ?? null },
        after: { mustChangePassword: true, temporaryPasswordExpiresAt: expiresAt, password: 'provisória renovada pelo comando inicial' },
        correlationId: `inicializacao-renovar-${newId()}`,
        context: { actorLogin: 'comando de inicialização no servidor', origin: 'bootstrap-renew', exception: 'U-1' },
      });
    });
  } catch (error) {
    reservation.release();
    throw error;
  }

  writeSecret(
    file,
    `Usuário: ${login}\nSenha provisória (vale ${TEMPORARY_PASSWORD_HOURS} h; troca obrigatória no 1º acesso): ${temporary}\n`,
  );
  return { email: login, file, expiresAt };
}

/** "--renovar <e-mail> --arquivo <arquivo>" (só esses dois, nessa ordem). Devolve null se não for a renovação. */
export function parseRenewArgs(argv) {
  if (argv[0] !== '--renovar') return null;
  const [, email, flag, file, ...rest] = argv;
  if (!email || email.startsWith('--') || flag !== '--arquivo' || !file || file.startsWith('--') || rest.length > 0) {
    throw new Error('Uso da renovação: --renovar <e-mail> --arquivo <arquivo novo da senha>.');
  }

  return { email, file };
}

/**
 * Argumentos do comando: pares --email/--perfis/--arquivo, na ordem (uma pessoa por trio). --perfis sem valor = ADMIN
 * só na primeira pessoa (compatível com o uso de antes).
 * @param {string[]} argv
 */
export function parseBootstrapArgs(argv) {
  const people = [];
  let current = null;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    // Revisão: nada fora de ordem nem desconhecido (um --perfis antes do --email daria ADMIN sem querer).
    if (!['--email', '--perfis', '--arquivo'].includes(flag)) throw new Error(`Argumento desconhecido: ${flag}`);
    if (value === undefined || value.startsWith('--')) throw new Error(`Falta o valor de ${flag}.`);
    if (flag === '--email') {
      current = { email: value, groups: null, file: null };
      people.push(current);
    } else if (!current) {
      throw new Error(`${flag} precisa vir depois do --email da pessoa.`);
    } else if (flag === '--perfis') {
      current.groups = value.split(',');
    } else {
      current.file = value;
    }

    index += 1;
  }

  return people.map((person, position) => ({ ...person, groups: person.groups ?? (position === 0 ? ['ADMIN'] : []) }));
}
