// Pessoas iniciais da homologação (ou produção), criadas por COMANDO NO SERVIDOR, já ativas e sem a fila (base: PeopleFlow
// b10/A14): os dois primeiros administradores — quem pede não aprova, então sem dois ninguém aprovaria o primeiro acesso.
// Única exceção à dupla aprovação; só roda se ainda não houver administrador ativo, e fica na trilha.
// A senha provisória NUNCA vai para a tela: cada pessoa tem a sua num arquivo próprio (fora do Git). A própria pessoa abre o
// arquivo na máquina, faz o 1º acesso, troca a senha e o arquivo é apagado no mesmo dia.
// Uso: node --env-file=.env scripts/criar-primeiro-admin.js \
//        --email <e-mail do 1º administrador> --perfis ADMIN --arquivo <arquivo 1> \
//        --email <e-mail do 2º administrador> --perfis ADMIN --arquivo <arquivo 2>
// Renovar a senha provisória de uma das duas pessoas que ainda não fez o 1º acesso:
//      node --env-file=.env scripts/criar-primeiro-admin.js --renovar <e-mail> --arquivo <arquivo novo>
// E9.0.1 (DA-79): recuperar a senha de um ADMINISTRADOR ATIVO que esqueceu a senha definitiva (sem --confirmar, só simula):
//      node --env-file=.env scripts/criar-primeiro-admin.js --recuperar <e-mail> --arquivo <arquivo novo> [--confirmar]
// E9.1 (DA-80): criar UM usuário (não administrador) pelo comando do servidor, sem a fila (sem --confirmar, só simula):
//      node --env-file=.env scripts/criar-primeiro-admin.js --criar-usuario <e-mail> --nome "<nome>" --perfis OPERADOR,DIRETORIA \
//        --arquivo <arquivo novo> [--confirmar]     (homologação e desenvolvimento; produção só depois da DA-76)
// O --recuperar também roda em DESENVOLVIMENTO (QA no localhost: npm run qa:recuperar); o resto, só homologação e produção.
import { closeSync, existsSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/server/config.js';
import { createPrismaClient, createPrismaContext } from '../src/server/adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from '../src/server/adapters/prisma/prisma-access-store.js';
import { createPrismaCredentialStore } from '../src/server/adapters/prisma/prisma-credential-store.js';
import { createPrismaAuditStore } from '../src/server/adapters/prisma/prisma-audit-store.js';
import { createAuditTrail } from '../src/server/core/audit/audit-trail.js';
import {
  bootstrapInitialUsers,
  createUserByServer,
  parseBootstrapArgs,
  parseCreateUserArgs,
  parseRecoverArgs,
  parseRenewArgs,
  recoverAdminPassword,
  renewBootstrapPassword,
} from './lib/bootstrap-users.js';

let people = [];
let renew = null;
let recover = null;
let createUser = null;
try {
  createUser = parseCreateUserArgs(process.argv.slice(2));
  recover = createUser ? null : parseRecoverArgs(process.argv.slice(2));
  renew = createUser || recover ? null : parseRenewArgs(process.argv.slice(2));
  if (!renew && !recover && !createUser) people = parseBootstrapArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (!renew && !recover && !createUser && people.length === 0) {
  console.error(
    'Uso: --email <e-mail> --perfis ADMIN --arquivo <senha provisória> [--email <e-mail> --perfis ADMIN --arquivo <outro arquivo>]',
  );
  process.exit(1);
}

// Cada arquivo é criado vazio antes de gravar no banco (nunca sobrescreve outro) e preenchido depois; se o banco falhar,
// os arquivos vazios são apagados. No Windows o modo 0o600 não vale: a proteção é a permissão da pasta (roteiro, seção 2).
const reserveFiles = (files) => {
  const created = [];
  try {
    for (const file of files) {
      closeSync(openSync(file, 'wx', 0o600));
      created.push(file);
    }
  } catch (error) {
    for (const file of created) unlinkSync(file);
    throw new Error(`Não foi possível criar o arquivo de senha (${error.code}); nada foi gravado.`, { cause: error });
  }

  return { release: () => created.forEach((file) => unlinkSync(file)) };
};
const writeSecret = (file, content) => writeFileSync(file, content, { mode: 0o600, flag: 'r+' });

const config = loadConfig();
// E9.1 (DA-80): a criação pelo servidor substitui a dupla aprovação só na homologação (sem segundo administrador ativo) e no
// QA do localhost; na produção, só depois de reavaliada (DA-76).
const allowed = recover
  ? ['homologacao', 'production', 'development']
  : createUser
    ? ['homologacao', 'development']
    : ['homologacao', 'production'];
if (!allowed.includes(config.environment)) {
  console.error(
    recover
      ? 'ABORTADO: a recuperação roda em homologação, produção ou desenvolvimento.'
      : createUser
        ? 'ABORTADO: a criação de usuário pelo comando do servidor roda só na homologação e em desenvolvimento (produção: DA-76).'
        : 'ABORTADO: as pessoas iniciais por comando são só para homologação ou produção.',
  );
  process.exit(1);
}

// Revisão independente da E9.0.1 (M2): em desenvolvimento, só o banco de DEV (*_dev), além da trava geral do db-guard.
if (config.environment === 'development' && !/^[a-z0-9_]+_dev$/.test(config.database.name)) {
  console.error(`ABORTADO: em desenvolvimento o comando só roda no banco de dev (*_dev); recebido '${config.database.name}'.`);
  process.exit(1);
}

// QA da E9.0.1 (Bruno, 17/11/2026): em desenvolvimento, o arquivo da senha só dentro de .qa/ e ignorado pelo Git.
// E9.0.2: o módulo de QA é carregado SÓ aqui, sob demanda — ele não vai para a imagem do pacote (Dockerfile), e um import no
// topo derrubava o comando inteiro na homologação (tests/unit/e9-0-2-imagem-imports.test.js).
if (config.environment === 'development' && (recover || createUser)) {
  try {
    const { assertDevRecoveryFile } = await import('./lib/qa-credentials.js'); // pulso:somente-dev
    const root = fileURLToPath(new URL('../', import.meta.url));
    if (recover) recover = { ...recover, file: assertDevRecoveryFile({ root, file: recover.file }) };
    if (createUser) createUser = { ...createUser, file: assertDevRecoveryFile({ root, file: createUser.file }) };
  } catch (error) {
    console.error('ABORTADO:', error.message);
    process.exit(1);
  }
}

const prisma = createPrismaClient(config);
try {
  const context = createPrismaContext(prisma);
  const stores = {
    access: createPrismaAccessStore(context),
    credentials: createPrismaCredentialStore(context),
    audit: createAuditTrail({ store: createPrismaAuditStore(context) }),
    transaction: context.transaction,
  };
  if (createUser) {
    await createUserCommand(stores);
  } else if (recover) {
    await recoverPassword(stores);
  } else if (renew) {
    const renewed = await renewBootstrapPassword({ ...stores, ...renew, reserveFiles, writeSecret });
    console.log(`Renovada: ${renewed.email}. Senha provisória nova (24 h) gravada em ${renewed.file}; a anterior deixou de valer.`);
    console.log('A pessoa abre o arquivo na máquina, faz o 1º acesso, troca a senha, e o arquivo é apagado no mesmo dia.');
  } else {
    await createPeople(stores);
  }
} catch (error) {
  console.error(recover ? 'Não recuperado:' : renew ? 'Não renovado:' : 'Não criado:', error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

async function createPeople(stores) {
  const created = await bootstrapInitialUsers({
    ...stores,
    people,
    reserveFiles,
    writeSecret,
  });
  for (const person of created) {
    console.log(`Criado: ${person.email} (perfis ${person.groups.join(', ')}). Senha provisória gravada em ${person.file}.`);
  }

  console.log('Cada pessoa abre o próprio arquivo na máquina, faz o 1º acesso, troca a senha, e o arquivo é apagado no mesmo dia.');
}

async function recoverPassword(stores) {
  const result = await recoverAdminPassword({
    ...stores,
    ...recover,
    reserveFiles,
    writeSecret,
    fileAvailable: (file) => !existsSync(file),
  });
  if (result.simulated) {
    console.log(`SIMULAÇÃO (nada foi gravado): ${result.email} é administrador ativo; a senha provisória (24 h) iria para ${result.file}.`);
    console.log(`${result.notified} administrador(es) ativo(s) receberiam o aviso. Para fazer de verdade, repita com --confirmar.`);
    return;
  }

  console.log(`Recuperada: ${result.email}. Senha provisória (24 h) gravada em ${result.file}; a anterior deixou de valer.`);
  console.log(`Sessões abertas derrubadas; aviso registrado para ${result.notified} administrador(es) ativo(s); trilha: server-recovery.`);
  console.log('A pessoa abre o arquivo na máquina, entra, troca a senha, e o arquivo é apagado no mesmo dia.');
}

async function createUserCommand(stores) {
  const result = await createUserByServer({
    ...stores,
    ...createUser,
    reserveFiles,
    writeSecret,
    fileAvailable: (file) => !existsSync(file),
  });
  if (result.simulated) {
    console.log(
      `SIMULAÇÃO (nada foi gravado): ${result.email} seria criado com os perfis ${result.groups.join(', ')}; a senha provisória (24 h) iria para ${result.file}.`,
    );
    console.log(`${result.notified} administrador(es) ativo(s) receberiam o aviso. Para fazer de verdade, repita com --confirmar.`);
    return;
  }

  console.log(`Criado: ${result.email} (perfis ${result.groups.join(', ')}). Senha provisória (24 h) gravada em ${result.file}.`);
  console.log(
    `Vence em ${result.expiresAt} (UTC). Aviso registrado para ${result.notified} administrador(es) ativo(s); trilha: server-create.`,
  );
  console.log('A pessoa abre o arquivo na máquina, faz o 1º acesso, troca a senha, e o arquivo é apagado no mesmo dia.');
}
