// Integração com MySQL REAL (docker compose). Exige .env preenchido e `npm run db:up`.
// Prova o isolamento: o usuário de teste trabalha no banco de teste e NÃO enxerga o banco de desenvolvimento.
// O driver mysql2 é usado só aqui (teste); o acesso a dados da aplicação está pendente do padrão da casa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import { assertDatabaseMatchesEnvironment } from '../../src/server/db-guard.js';

const env = process.env;
const testDatabase = env.PULSO_TEST_DB_NAME ?? 'pulso_test';

function required(name) {
  if (!env[name]) {
    throw new Error(`Variável ${name} ausente: copie .env.example para .env e preencha (ver db/README.md).`);
  }

  return env[name];
}

async function connectAsTestUser() {
  assertDatabaseMatchesEnvironment('test', testDatabase);
  return mysql.createConnection({
    host: env.PULSO_DB_HOST ?? '127.0.0.1',
    port: Number(env.PULSO_DB_PORT ?? 3320),
    user: required('PULSO_TEST_DB_USER'),
    password: required('PULSO_TEST_DB_PASSWORD'),
    database: testDatabase,
  });
}

test('usuário de teste cria, grava e lê no banco de teste (MySQL 8.4)', async () => {
  const connection = await connectAsTestUser();
  try {
    const [[version]] = await connection.query('SELECT VERSION() AS v');
    assert.match(version.v, /^8\.4\./);
    await connection.query('CREATE TEMPORARY TABLE ra_fundacao (id INT PRIMARY KEY, texto VARCHAR(20))');
    await connection.query('INSERT INTO ra_fundacao VALUES (1, ?)', ['ação ç ã']);
    const [rows] = await connection.query('SELECT texto FROM ra_fundacao');
    assert.equal(rows[0].texto, 'ação ç ã');
  } finally {
    await connection.end();
  }
});

test('usuário de teste NÃO acessa o banco de desenvolvimento', async () => {
  const connection = await connectAsTestUser();
  try {
    const developmentDatabase = env.PULSO_DB_NAME ?? 'pulso_dev';
    await assert.rejects(
      () => connection.query(`SELECT 1 FROM \`${developmentDatabase}\`.information_schema_x`),
      (error) => {
        // 1044 = acesso negado ao banco; 1142/1146 também indicam que não há como ler o banco de desenvolvimento.
        return [1044, 1142, 1146].includes(error.errno);
      },
    );
    const [databases] = await connection.query('SHOW DATABASES');
    assert.ok(!databases.some((d) => d.Database === developmentDatabase), 'o banco de desenvolvimento não deveria ser visível');
  } finally {
    await connection.end();
  }
});
