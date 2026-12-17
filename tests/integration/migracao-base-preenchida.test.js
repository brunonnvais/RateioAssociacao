// DA-50 — migration preserva dados: a partir da E7, toda migration tem teste sobre base preenchida. Genérico (vale sozinho
// para as migrations novas): uma base de REFERÊNCIA com todas as migrations, preenchida pela API com todos os rateios
// (popular-base.js); para cada migration M (da E4 em diante), um banco novo no estado ANTERIOR a M recebe os dados da
// referência (só as tabelas e colunas que existiam), M e as seguintes são aplicadas, e nenhuma linha nem valor das colunas
// antigas pode mudar. Bancos descartáveis pulso_test_* (trava de banco).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { createTestDatabase } from '../helpers/test-database.js';
import { createPrismaContext, databaseUrl } from '../../src/server/adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from '../../src/server/adapters/prisma/prisma-access-store.js';
import { createPrismaCredentialStore } from '../../src/server/adapters/prisma/prisma-credential-store.js';
import { assertDatabaseMatchesEnvironment } from '../../src/server/db-guard.js';
import { composeApp } from '../../src/server/composition.js';
import { createLogger } from '../../src/server/logger.js';
import { seedFictitiousUsers } from '../../scripts/lib/fictitious-users.js';
import { approveSent, loginCookie } from '../helpers/approval-http.js';
import { populateAllRateios } from '../helpers/popular-base.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const prismaCli = join(root, 'node_modules', 'prisma', 'build', 'index.js');
const MIGRATIONS = readdirSync(join(root, 'prisma', 'migrations'))
  .filter((name) => /^\d{14}_/.test(name))
  .sort();
const FIRST_TESTED = '20261030180000_da53_codigo_cliente'; // da E4 em diante (as anteriores não tinham dado real a guardar)
/**
 * Exceções JUSTIFICADAS (revisão da E7). Uma migration que precise apagar tabela ou coluna (ou trocar o nome) entra aqui com o
 * motivo, depois de copiar os dados para o lugar novo; uma tabela que a base preenchida não tem como encher, também.
 */
const DROP_ALLOWED = new Set([]);
const EMPTY_ALLOWED = new Set([]);

const triggersOf = async (sql, schema) => {
  const [rows] = await sql.query('SELECT TRIGGER_NAME AS t FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY 1', [schema]);
  return rows.map((row) => row.t);
};

let reference;
let credentials;

before(async () => {
  reference = await createTestDatabase();
  credentials = {
    host: process.env.PULSO_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.PULSO_DB_PORT ?? 3320),
    user: process.env.PULSO_TEST_DB_USER,
    password: process.env.PULSO_TEST_DB_PASSWORD,
  };
  const password = `Senha-${randomBytes(12).toString('base64url')}`;
  const context = createPrismaContext(reference.prisma);
  await seedFictitiousUsers({
    access: createPrismaAccessStore(context),
    credentials: createPrismaCredentialStore(context),
    password,
    newId: randomUUID,
  });
  const app = composeApp({
    prisma: reference.prisma,
    logger: createLogger({ sink: () => {} }),
    config: {
      environment: 'production',
      trustProxy: 'loopback',
      auth: { jwtSecret: randomBytes(32).toString('hex'), sessionMinutes: 30, maxSessionHours: 10, publicOrigin: null },
    },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const sessions = new Map();
  const cookieOf = async (who) => {
    if (!sessions.has(who)) sessions.set(who, await loginCookie(base, `${who}.ficticio`, password));
    return sessions.get(who);
  };
  try {
    await populateAllRateios({
      get: async (path, who) => fetch(`${base}${path}`, { headers: { cookie: await cookieOf(who) } }),
      send: async (method, path, who, body = {}) =>
        fetch(`${base}${path}`, {
          method,
          headers: { 'content-type': 'application/json', origin: base, cookie: await cookieOf(who) },
          body: JSON.stringify(body),
        }),
      approve: async (sent) => approveSent(base, sent, [await cookieOf('aprovador')]),
      approveAccess: async (sent) => approveSent(base, sent, [await cookieOf('admin2')]), // perfis: outro ADMIN aprova
      adminPassword: password, // E9 (1.1): o administrador confirma a própria senha ao gerar a provisória
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // E9.1: um aviso do comando do servidor (a tabela de avisos existe antes da migration do tipo e precisa ter dado)
  const users = await createPrismaAccessStore(context).listUsers();
  await createPrismaCredentialStore(context).recordRecoveryNotice({
    id: randomUUID(),
    recipientId: users[0].id,
    recoveredId: users[1].id,
    recoveredLogin: 'aviso.ficticio@exemplo.test',
    recoveredAt: new Date('2026-11-17T12:00:00.000Z').toISOString(),
  });
});

after(async () => {
  await reference?.drop();
});

/** Aplica as migrations listadas (prisma migrate deploy numa cópia da pasta só com elas). */
function migrate(database, names) {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-migracoes-'));
  try {
    cpSync(join(root, 'prisma', 'schema.prisma'), join(dir, 'schema.prisma'));
    cpSync(join(root, 'prisma', 'migrations', 'migration_lock.toml'), join(dir, 'migrations', 'migration_lock.toml'));
    for (const name of names) cpSync(join(root, 'prisma', 'migrations', name), join(dir, 'migrations', name), { recursive: true });
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', join(dir, 'schema.prisma')], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: databaseUrl({ ...credentials, name: database }) },
      stdio: 'pipe',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const columnsOf = async (sql, schema) => {
  const [rows] = await sql.query(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, EXTRA AS extra FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME <> '_prisma_migrations' ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    [schema],
  );
  const out = new Map();
  for (const { t, c, extra } of rows) {
    if (/GENERATED/i.test(extra)) continue;
    if (!out.has(t)) out.set(t, []);
    out.get(t).push(c);
  }

  return out;
};

/** Contagem e resumo (SHA-256) das linhas de cada tabela, só nas colunas dadas, em ordem estável. */
async function fingerprint(sql, schema, tables) {
  const out = {};
  for (const [table, cols] of tables) {
    const list = cols.map((c) => `\`${c}\``).join(', ');
    const [rows] = await sql.query(`SELECT ${list} FROM \`${schema}\`.\`${table}\` ORDER BY ${list}`);
    const text = JSON.stringify(rows, (_key, value) =>
      Buffer.isBuffer(value) ? createHash('sha256').update(value).digest('hex') : typeof value === 'bigint' ? String(value) : value,
    );
    out[table] = { linhas: rows.length, resumo: createHash('sha256').update(text).digest('hex') };
  }

  return out;
}

for (const name of MIGRATIONS.slice(MIGRATIONS.indexOf(FIRST_TESTED))) {
  test(`DA-50 migration ${name}: aplicada sobre base preenchida, nenhuma linha nem valor antigo muda`, async () => {
    const index = MIGRATIONS.indexOf(name);
    const target = `pulso_test_${randomBytes(6).toString('hex')}`;
    assertDatabaseMatchesEnvironment('test', target);
    const sql = await mysql.createConnection(credentials);
    try {
      await sql.query(`CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin`);
      migrate(target, MIGRATIONS.slice(0, index));

      // Os dados da referência no estado anterior: só as tabelas e colunas que existiam antes de M.
      const before = await columnsOf(sql, target);
      const refColumns = await columnsOf(sql, reference.name);
      const copied = new Map();
      await sql.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const [table, cols] of before) {
        const common = cols.filter((c) => refColumns.get(table)?.includes(c));
        if (common.length === 0) continue;
        const list = common.map((c) => `\`${c}\``).join(', ');
        await sql.query(`INSERT INTO \`${target}\`.\`${table}\` (${list}) SELECT ${list} FROM \`${reference.name}\`.\`${table}\``);
        copied.set(table, common);
      }

      await sql.query('SET FOREIGN_KEY_CHECKS = 1');
      const was = await fingerprint(sql, target, copied);
      // Revisão da E7 (M1): cada tabela copiada tem dados (senão a migration passaria sem testar nada nela), salvo as listadas.
      const empty = Object.entries(was)
        .filter(([table, t]) => t.linhas === 0 && !EMPTY_ALLOWED.has(table))
        .map(([table]) => table);
      assert.deepEqual(empty, [], `tabelas sem dado na base preenchida (preencha em popular-base.js): ${empty.join(', ')}`);
      const triggersBefore = await triggersOf(sql, target);

      migrate(target, MIGRATIONS); // M e as seguintes

      // Revisão da E7 (A1): nenhuma tabela nem coluna do esquema anterior some (DROP e RENAME são o que a DA-50 proíbe), mesmo
      // as que a referência não tem (o esquema anterior inteiro, não só o copiado); salvo as exceções justificadas.
      const after = await columnsOf(sql, target);
      for (const [table, cols] of before) {
        if (DROP_ALLOWED.has(table)) continue;
        assert.ok(after.has(table), `a tabela ${table} sumiu depois de ${name}`);
        for (const c of cols) {
          if (DROP_ALLOWED.has(`${table}.${c}`)) continue;
          assert.ok(after.get(table).includes(c), `a coluna ${table}.${c} sumiu depois de ${name}`);
        }
      }

      // Os gatilhos que protegem os dados (trilha append-only, código do cliente, chave do perfil) continuam.
      const triggersAfter = await triggersOf(sql, target);
      for (const trigger of triggersBefore) assert.ok(triggersAfter.includes(trigger), `o gatilho ${trigger} sumiu depois de ${name}`);

      assert.deepEqual(await fingerprint(sql, target, copied), was, `dados mudaram ao aplicar ${name}`);

      // E9 (revisão de 07/11/2026, 1.1): o emissor que já estava em users.password_issued_by entra no histórico, uma linha por
      // usuário, com a hora igual ou depois da geração (validade − 24 h).
      if (name === '20261113120000_e9_historico_senha_provisoria') {
        const [issuers] = await sql.query(
          `SELECT id, password_issued_by AS por, temporary_password_expires_at AS validade FROM \`${target}\`.users WHERE password_issued_by IS NOT NULL ORDER BY id`,
        );
        const [history] = await sql.query(
          `SELECT user_id AS id, issued_by AS por, issued_at AS em FROM \`${target}\`.password_issuances ORDER BY user_id`,
        );
        assert.ok(issuers.length > 0, 'a base preenchida tem uma senha provisória gerada (popular-base.js)');
        assert.deepEqual(
          history.map(({ id, por }) => [id, por]),
          issuers.map(({ id, por }) => [id, por]),
        );
        for (const [index, row] of history.entries()) {
          if (issuers[index].validade) assert.equal(row.em.getTime(), issuers[index].validade.getTime() - 24 * 3_600_000);
        }
      }
    } finally {
      await sql.query(`DROP DATABASE IF EXISTS \`${target}\``);
      await sql.end();
    }
  });
}
