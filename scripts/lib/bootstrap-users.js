// Pessoas iniciais da homologação (ou produção), criadas por COMANDO NO SERVIDOR, já ativas e sem passar pela fila (base:
// PeopleFlow b10/A14): os dois primeiros administradores. É a única exceção à dupla aprovação: sem dois administradores,
// ninguém aprovaria o primeiro acesso (quem pede não aprova). Só roda se ainda não houver administrador ativo; tudo numa
// transação; cada pessoa com a senha provisória no próprio arquivo (nunca na tela) e troca obrigatória no 1º acesso.
// Fica na trilha como "comando de inicialização no servidor".
import { randomInt, randomUUID } from 'node:crypto';
import { applyInitialAccessSeed, SYSTEM_PROFILE_KEYS } from '../../src/server/core/access/seed.js';
import { hashPassword } from '../../src/server/core/auth/password.js';
import { generateTemporaryPassword, PASSWORD_HISTORY_SIZE, TEMPORARY_PASSWORD_HOURS } from '../../src/server/core/auth/password-policy.js';
import { LOGIN_MAX_LENGTH, normalizeLogin } from '../../src/server/core/auth/authentication-service.js';
import { NOTICE_KINDS } from '../../src/server/core/auth/server-notices.js';
import { personSegregationMessage, personViolation } from '../../src/server/core/access/segregation.js';
import { LOGIN_FORMAT } from '../../src/server/core/users/user-admin-service.js';

/** No máximo duas pessoas: os dois primeiros administradores. */
export const MAX_BOOTSTRAP_PEOPLE = 2;
/** E9.1: tamanho máximo do nome no comando de criação (fica só na trilha). */
export const NAME_MAX_LENGTH = 100;
/** E9.1 (revisão, M1): módulos de administração de acesso — um perfil com qualquer permissão neles não sai pelo comando. */
const ACCESS_ADMIN_MODULES = new Set(['users', 'access-profiles', 'approvals-access']);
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
        // E9.1 (DA-80): também quem foi criado pelo comando de criação no servidor e ainda não fez o 1º acesso
        (entry) => entry.operation === 'create' && (entry.after?.bootstrap === true || entry.after?.createdByServer === true),
      )
    : false;
  // Mesma mensagem para "não existe" e "não foi criado pelo comando": o comando só renova as pessoas iniciais.
  if (!user || !createdByCommand)
    throw new Error('Este e-mail não é de uma pessoa criada por comando no servidor (inicial ou --criar-usuario).');
  if (user.active !== true) throw new Error('A pessoa está inativa: nada foi renovado.');
  if (account.mustChangePassword !== true) {
    // E9.0.1: o sistema não tem "esqueci a senha" (DA-29); a mensagem indica os caminhos que existem.
    throw new Error(
      'A pessoa já tem senha definitiva: se for administrador, use --recuperar (roteiro, passo 7); senão, outro administrador gera a senha provisória na tela Usuários. Nada foi renovado.',
    );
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

/**
 * E9.0.1 (DA-79): recupera a senha de um ADMINISTRADOR ATIVO pelo comando do servidor — para quem esqueceu a senha definitiva
 * (sem "esqueci a senha", DA-29) sem criar as travas de decisão da geração pela tela (ninguém viu a senha: nada em
 * password_issuances). Senha provisória de 24 h num arquivo NOVO, troca obrigatória, sessões derrubadas, hash anterior no
 * histórico, trilha (origin 'server-recovery') e um aviso a cada administrador ativo, tudo na mesma transação.
 * Sem `confirm`, só simula: confere tudo e devolve o que faria, sem gravar nada nem criar o arquivo.
 * @param {{ access: object, credentials: object, audit: { record(entry: object): Promise<object> },
 *           transaction: (work: () => Promise<void>) => Promise<void>, email: string, file: string, confirm?: boolean,
 *           writeSecret: (file: string, content: string) => void, reserveFiles?: (files: string[]) => { release(): void },
 *           fileAvailable?: (file: string) => boolean, newId?: () => string, now?: () => Date,
 *           random?: (max: number) => number }} deps
 * @returns {Promise<{ email: string, file: string, simulated: boolean, expiresAt: string|null, notified: number }>}
 */
export async function recoverAdminPassword({
  access,
  credentials,
  audit,
  transaction,
  email,
  file,
  confirm = false,
  writeSecret,
  reserveFiles = () => ({ release() {} }),
  fileAvailable = () => true,
  newId = randomUUID,
  now = () => new Date(),
  random = randomInt,
}) {
  const login = String(email ?? '')
    .trim()
    .toLowerCase();
  if (!EMAIL.test(login) || !file) throw new Error('Informe --recuperar <e-mail> e --arquivo <arquivo novo da senha>.');

  const admins = await activeAdminIds(access);
  const account = await credentials.findByLogin(login);
  const userId = account?.userId ?? null;
  // Mesma mensagem para "não existe", "inativo" e "não é administrador": o comando não revela quem existe.
  if (!userId || !admins.includes(userId)) throw new Error('Este e-mail não é de um administrador ativo: nada foi recuperado.');
  if (!fileAvailable(file)) throw new Error(`O arquivo ${file} já existe: escolha um nome novo. Nada foi recuperado.`);

  if (!confirm) return { email: login, file, simulated: true, expiresAt: null, notified: admins.length };

  const reservation = reserveFiles([file]);
  const temporary = generateTemporaryPassword(random);
  const at = now();
  const expiresAt = new Date(at.getTime() + TEMPORARY_PASSWORD_HOURS * 3_600_000).toISOString();
  let notified = 0;
  try {
    await transaction(async () => {
      // de novo, dentro da transação: a pessoa pode ter saído do ADMIN ou sido inativada entre a conferência e a gravação
      const recipients = await activeAdminIds(access);
      const current = await credentials.findByLogin(login);
      if (!current || current.userId !== userId || !recipients.includes(userId)) {
        throw new Error('Este e-mail não é de um administrador ativo: nada foi recuperado.');
      }

      const passwordHash = await hashPassword(temporary);
      await credentials.setPassword(userId, {
        passwordHash,
        // o hash anterior entra no histórico (a pessoa não volta a uma senha recente), como na geração pela tela
        passwordHistory: current.passwordHash
          ? [current.passwordHash, ...(current.passwordHistory ?? [])].slice(0, PASSWORD_HISTORY_SIZE - 1)
          : [],
        passwordChangedAt: null,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: expiresAt,
      });
      await credentials.bumpSessionVersion(userId); // todas as sessões abertas caem
      await audit.record({
        actorUserId: 'sistema-recuperacao',
        operation: 'update',
        entityType: 'user',
        entityId: userId,
        before: { passwordState: current.mustChangePassword ? 'temporary' : 'final' },
        after: {
          passwordState: 'temporary',
          temporaryPasswordExpiresAt: expiresAt,
          password: 'provisória gerada pelo comando de recuperação no servidor',
        },
        correlationId: `recuperacao-${newId()}`,
        context: { actorLogin: 'comando de recuperação no servidor', origin: 'server-recovery', exception: 'DA-79' },
      });
      for (const recipientId of recipients) {
        await credentials.recordRecoveryNotice({
          id: newId(),
          recipientId,
          recoveredId: userId,
          recoveredLogin: login,
          recoveredAt: at.toISOString(),
        });
      }

      notified = recipients.length;
    });
  } catch (error) {
    reservation.release();
    throw error;
  }

  try {
    writeSecret(
      file,
      `Usuário: ${login}\nSenha provisória (vale ${TEMPORARY_PASSWORD_HOURS} h; troca obrigatória no 1º acesso): ${temporary}\n`,
    );
  } catch (error) {
    // Revisão independente da E9.0.1 (M1): o banco já foi alterado e ninguém conhece a senha nova — dizer isso com clareza.
    throw new Error(
      `O BANCO JÁ FOI ALTERADO (a senha anterior não vale mais), mas a senha nova não pôde ser gravada em ${file} (${error.code ?? error.message}). Rode --recuperar de novo com OUTRO nome de arquivo.`,
      { cause: error },
    );
  }

  return { email: login, file, simulated: false, expiresAt, notified };
}

/**
 * E9.1 (DA-80): cria UM usuário pelo comando do servidor (TI), já ativo, sem a fila — na homologação, sem segundo administrador
 * ativo, ninguém aprovaria o pedido (quem pede não aprova). Senha provisória de 24 h num arquivo NOVO, troca obrigatória; nada
 * em password_issuances (ninguém viu a senha na tela); trilha com origin 'server-create' e um aviso a cada administrador ativo,
 * tudo na mesma transação. Recusa perfil inexistente ou inativo, o perfil ADMIN (administrador continua pela tela, com a dupla
 * checagem) e a soma de perfis que a segregação barra (DA-41). Sem `confirm`, só simula: confere tudo e não grava nada.
 * O nome fica só na trilha (o cadastro de usuários identifica a pessoa pelo e-mail).
 * @param {{ access: object, credentials: object, audit: { record(entry: object): Promise<object> },
 *           transaction: (work: () => Promise<void>) => Promise<void>, email: string, name: string, groups: string[],
 *           file: string, confirm?: boolean, writeSecret: (file: string, content: string) => void,
 *           reserveFiles?: (files: string[]) => { release(): void }, fileAvailable?: (file: string) => boolean,
 *           newId?: () => string, now?: () => Date, random?: (max: number) => number }} deps
 * @returns {Promise<{ email: string, name: string, groups: string[], file: string, simulated: boolean, expiresAt: string|null, notified: number }>}
 */
export async function createUserByServer({
  access,
  credentials,
  audit,
  transaction,
  email,
  name,
  groups,
  file,
  confirm = false,
  writeSecret,
  reserveFiles = () => ({ release() {} }),
  fileAvailable = () => true,
  newId = randomUUID,
  now = () => new Date(),
  random = randomInt,
}) {
  const login = normalizeLogin(email);
  const fullName = String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  const codes = [...new Set((groups ?? []).map((code) => String(code).trim().toUpperCase()).filter(Boolean))];
  if (login.length > LOGIN_MAX_LENGTH || !LOGIN_FORMAT.test(login)) throw new Error('E-mail inválido: nada foi criado.');
  if (fullName.length === 0 || fullName.length > NAME_MAX_LENGTH) {
    throw new Error(`Informe o nome (até ${NAME_MAX_LENGTH} caracteres): nada foi criado.`);
  }

  if (!file || codes.length === 0) throw new Error('Informe --perfis e --arquivo: nada foi criado.');

  const profiles = await access.listProfiles();
  const byCode = new Map(profiles.map((profile) => [profile.code, profile]));
  const unknown = codes.filter((code) => byCode.get(code)?.active !== true);
  if (unknown.length > 0) throw new Error(`Perfil inexistente ou inativo: ${unknown.join(', ')}. Nada foi criado.`);
  if (codes.some((code) => byCode.get(code).systemKey === SYSTEM_PROFILE_KEYS.admin)) {
    throw new Error('Administrador não é criado por este comando: use a tela Usuários (dupla checagem). Nada foi criado.');
  }

  const profileIds = codes.map((code) => byCode.get(code).id);
  // Revisão da E9.1 (M1): nenhum perfil que administre acesso (usuários, perfis, aprovações de acesso), seja qual for o nome.
  const accessAdmin = (await access.findGrants(profileIds)).find((grant) => ACCESS_ADMIN_MODULES.has(grant.module));
  if (accessAdmin) {
    const code = profiles.find((profile) => profile.id === accessAdmin.profileId)?.code ?? '?';
    throw new Error(`O perfil ${code} administra acesso (${accessAdmin.module}): use a tela Usuários (dupla checagem). Nada foi criado.`);
  }

  const violation = await personViolation(access, profileIds);
  if (violation) throw new Error(`${personSegregationMessage(violation, login)} Nada foi criado.`);
  if (await credentials.isLoginTaken(login)) throw new Error('Já existe um usuário com este e-mail: nada foi criado.');
  const admins = await activeAdminIds(access);
  if (admins.length === 0) throw new Error('Não há administrador ativo: use o comando inicial (dois administradores). Nada foi criado.');
  if (!fileAvailable(file)) throw new Error(`O arquivo ${file} já existe: escolha um nome novo. Nada foi criado.`);

  if (!confirm) return { email: login, name: fullName, groups: codes, file, simulated: true, expiresAt: null, notified: admins.length };

  const reservation = reserveFiles([file]);
  const temporary = generateTemporaryPassword(random);
  const at = now();
  const expiresAt = new Date(at.getTime() + TEMPORARY_PASSWORD_HOURS * 3_600_000).toISOString();
  const id = newId();
  let notified = 0;
  try {
    await transaction(async () => {
      // de novo, dentro da transação: outro caminho pode ter criado o mesmo e-mail ou mudado os administradores
      if (await credentials.isLoginTaken(login)) throw new Error('Já existe um usuário com este e-mail: nada foi criado.');
      const recipients = await activeAdminIds(access);
      if (recipients.length === 0) throw new Error('Não há administrador ativo: nada foi criado.');
      const passwordHash = await hashPassword(temporary);
      await access.saveUser({ id, active: true, profileIds });
      await credentials.setCredentials(id, login, passwordHash);
      await credentials.setPassword(id, {
        passwordHash,
        passwordHistory: [],
        passwordChangedAt: null,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: expiresAt,
      });
      await audit.record({
        actorUserId: 'sistema-criacao',
        operation: 'create',
        entityType: 'user',
        entityId: id,
        after: { login, nome: fullName, profiles: [...codes].sort(), active: true, createdByServer: true },
        correlationId: `criacao-servidor-${newId()}`,
        context: { actorLogin: 'comando de criação no servidor (TI)', origin: 'server-create', exception: 'DA-80' },
      });
      for (const recipientId of recipients) {
        await credentials.recordRecoveryNotice({
          id: newId(),
          kind: NOTICE_KINDS.userCreated,
          recipientId,
          recoveredId: id,
          recoveredLogin: login,
          recoveredAt: at.toISOString(),
        });
      }

      notified = recipients.length;
    });
  } catch (error) {
    reservation.release();
    throw error;
  }

  try {
    writeSecret(
      file,
      `Usuário: ${login}\nSenha provisória (vale ${TEMPORARY_PASSWORD_HOURS} h; troca obrigatória no 1º acesso): ${temporary}\n`,
    );
  } catch (error) {
    throw new Error(
      `O USUÁRIO FOI CRIADO, mas a senha não pôde ser gravada em ${file} (${error.code ?? error.message}). Gere uma nova com --renovar ${login} --arquivo <outro arquivo>.`,
      { cause: error },
    );
  }

  return { email: login, name: fullName, groups: codes, file, simulated: false, expiresAt, notified };
}

/** "--criar-usuario <e-mail> --nome <nome> --perfis A,B --arquivo <arquivo> [--confirmar]". Devolve null se não for a criação. */
export function parseCreateUserArgs(argv) {
  if (argv[0] !== '--criar-usuario') return null;
  const [, email, nameFlag, name, groupsFlag, groups, fileFlag, file, ...rest] = argv;
  const confirm = rest.length === 1 && rest[0] === '--confirmar';
  const value = (text) => Boolean(text) && !text.startsWith('--');
  if (
    !value(email) ||
    nameFlag !== '--nome' ||
    !value(name) ||
    groupsFlag !== '--perfis' ||
    !value(groups) ||
    fileFlag !== '--arquivo' ||
    !value(file) ||
    (rest.length > 0 && !confirm)
  ) {
    throw new Error(
      'Uso da criação: --criar-usuario <e-mail> --nome "<nome>" --perfis PERFIL1,PERFIL2 --arquivo <arquivo novo da senha> [--confirmar] (sem --confirmar, só simula).',
    );
  }

  return { email, name, groups: groups.split(','), file, confirm };
}

/** Usuários ativos no perfil ADMIN ativo (pela identidade técnica do perfil, nunca pelo código visível). */
async function activeAdminIds(access) {
  const admin = (await access.listProfiles()).find((profile) => profile.systemKey === SYSTEM_PROFILE_KEYS.admin);
  if (!admin || admin.active !== true) return [];
  return (await access.listUsers()).filter((user) => user.active === true && user.profileIds.includes(admin.id)).map((user) => user.id);
}

/** "--recuperar <e-mail> --arquivo <arquivo> [--confirmar]". Devolve null se não for a recuperação. */
export function parseRecoverArgs(argv) {
  if (argv[0] !== '--recuperar') return null;
  const [, email, flag, file, ...rest] = argv;
  const confirm = rest.length === 1 && rest[0] === '--confirmar';
  if (!email || email.startsWith('--') || flag !== '--arquivo' || !file || file.startsWith('--') || (rest.length > 0 && !confirm)) {
    throw new Error(
      'Uso da recuperação: --recuperar <e-mail> --arquivo <arquivo novo da senha> [--confirmar] (sem --confirmar, só simula).',
    );
  }

  return { email, file, confirm };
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
