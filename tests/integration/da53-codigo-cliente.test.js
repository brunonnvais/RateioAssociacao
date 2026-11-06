// DA-53 no MySQL 8.4 real (banco descartável pulso_test_*): o código próprio do cliente é dado em sequência na criação, não muda
// numa alteração e o banco recusa mudá-lo por SQL direto (trigger). O preenchimento da migration 20261030180000 (clientes
// que já existiam) segue a ordem atual do cadastro: o mesmo UPDATE da migration, numa cópia da tabela com dados. Só CLI-xx.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestDatabase } from '../helpers/test-database.js';
import { createPrismaContext } from '../../src/server/adapters/prisma/prisma-context.js';
import { createPrismaRegistryStore } from '../../src/server/adapters/prisma/prisma-e1-stores.js';

let database;
before(async () => {
  database = await createTestDatabase();
});
after(async () => {
  await database?.drop();
});

const client = (id, shortName) => ({
  id,
  shortName,
  legalName: null,
  cnpj: null,
  active: true,
  version: 1,
  grupos: [],
  fiscal: [],
  codigos: [],
  aliases: [],
});

test('DA53-IT-001 código em sequência na criação; a alteração não o muda; o trigger recusa UPDATE do código', async () => {
  const store = createPrismaRegistryStore(createPrismaContext(database.prisma));
  for (const [id, nome] of [
    ['c3', 'CLI-03'],
    ['c1', 'CLI-01'],
    ['c2', 'CLI-02'],
  ]) {
    await store.saveClient(client(id, nome), null);
  }

  assert.deepEqual(
    (await store.listClients()).map((c) => [c.shortName, c.codigo]).sort((a, b) => a[1] - b[1]),
    [
      ['CLI-03', 1],
      ['CLI-01', 2],
      ['CLI-02', 3],
    ],
  );
  await store.saveClient({ ...client('c3', 'AAA renomeado'), codigo: 99, version: 2 }, 1);
  assert.deepEqual([(await store.getClient('c3')).shortName, (await store.getClient('c3')).codigo], ['AAA renomeado', 1]);

  const sql = await database.sql();
  try {
    await assert.rejects(sql.query("UPDATE clientes SET codigo = 50 WHERE id = 'c3'"), /clientes\.codigo e imutavel/);
    await assert.rejects(
      sql.query("INSERT INTO clientes (id, codigo, short_name, active, version) VALUES ('c9', 1, 'CLI-09', 1, 1)"),
      /Duplicate/,
    );
  } finally {
    await sql.end();
  }
});

test('DA53-IT-002 o preenchimento da migration dá os códigos pela ordem atual do cadastro (nome curto), não pela de inclusão', async () => {
  const migration = readFileSync(
    new URL('../../prisma/migrations/20261030180000_da53_codigo_cliente/migration.sql', import.meta.url),
    'utf8',
  );
  const backfill = migration.match(/UPDATE `clientes`[\s\S]*?;/)[0].replaceAll('`clientes`', '`clientes_copia`');
  const sql = await database.sql();
  try {
    // Cópia com a mesma coluna (e collation) do nome curto, como estava antes da migration: sem código.
    await sql.query('CREATE TABLE clientes_copia AS SELECT id, short_name FROM clientes WHERE 1 = 0');
    await sql.query('ALTER TABLE clientes_copia ADD COLUMN codigo INTEGER NULL');
    await sql.query("INSERT INTO clientes_copia (id, short_name) VALUES ('z', 'CLI-02'), ('a', 'CLI-10'), ('m', 'CLI-01')");
    await sql.query(backfill);
    const [rows] = await sql.query('SELECT short_name, codigo FROM clientes_copia ORDER BY codigo');
    assert.deepEqual(
      rows.map((r) => [r.short_name, r.codigo]),
      [
        ['CLI-01', 1],
        ['CLI-02', 2],
        ['CLI-10', 3],
      ],
    );
  } finally {
    await sql.query('DROP TABLE IF EXISTS clientes_copia');
    await sql.end();
  }
});
