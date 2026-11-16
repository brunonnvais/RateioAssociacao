// Banco MySQL DESCARTÁVEL para testes de integração: pulso_test_<aleatório>, criado pelo usuário de TESTE, migrations aplicadas
// com `prisma migrate deploy` (mesmo fluxo da casa) e apagado ao final. Nunca usa o banco de Development (trava de banco).
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { assertDatabaseMatchesEnvironment } from '../../src/server/db-guard.js';
import { createPrismaClient, databaseUrl } from '../../src/server/adapters/prisma/prisma-context.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const prismaCli = fileURLToPath(new URL('../../node_modules/prisma/build/index.js', import.meta.url));

function required(name) {
  if (!process.env[name]) {
    throw new Error(`Variável ${name} ausente: copie .env.example para .env e preencha (ver db/README.md).`);
  }

  return process.env[name];
}

function testUser() {
  return {
    host: process.env.PULSO_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.PULSO_DB_PORT ?? 3320),
    user: required('PULSO_TEST_DB_USER'),
    password: required('PULSO_TEST_DB_PASSWORD'),
  };
}

export async function createTestDatabase() {
  const name = `pulso_test_${randomBytes(6).toString('hex')}`;
  assertDatabaseMatchesEnvironment('test', name);
  const credentials = testUser();
  const admin = await mysql.createConnection(credentials);
  await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin`);

  const database = { ...credentials, name };
  try {
    // DATABASE_URL só neste processo filho; o .env de Development nunca é usado (a variável explícita prevalece).
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: databaseUrl(database) },
      stdio: 'pipe',
    });
  } catch (error) {
    await admin.query(`DROP DATABASE IF EXISTS \`${name}\``); // não deixa banco descartável órfão
    throw error;
  } finally {
    await admin.end();
  }

  const prisma = createPrismaClient({ environment: 'test', database });
  return {
    name,
    prisma,
    /** URL do banco descartável (só para ferramentas do Prisma no teste, ex.: migrate diff; nunca impressa). */
    url: databaseUrl(database),
    /** Conexão SQL direta (para provar proteções no banco, ex.: triggers). */
    sql: () => mysql.createConnection({ ...credentials, database: name }),
    async drop() {
      await prisma.$disconnect();
      const connection = await mysql.createConnection(credentials);
      await connection.query(`DROP DATABASE IF EXISTS \`${name}\``);
      await connection.end();
    },
  };
}
