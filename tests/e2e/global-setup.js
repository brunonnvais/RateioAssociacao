// Prepara o banco do E2E (pulso_test_e2e — banco de TESTE descartável, nunca Development): migrations do Prisma, perfis
// oficiais e os usuários FICTÍCIOS de scripts/lib/fictitious-users.js (admin, admin2, operador, aprovador, financeiro,
// diretoria) com senha aleatória gerada a cada execução (nada no Git). A fila, os usuários e os perfis recomeçam a cada
// execução; a trilha de auditoria é append-only e fica.
// O servidor do Playwright conecta só na primeira consulta, então a ordem entre este setup e o servidor não importa.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { assertDatabaseMatchesEnvironment } from '../../src/server/db-guard.js';
import { createPrismaClient, createPrismaContext, databaseUrl } from '../../src/server/adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from '../../src/server/adapters/prisma/prisma-access-store.js';
import { createPrismaCredentialStore } from '../../src/server/adapters/prisma/prisma-credential-store.js';
import { FICTITIOUS_USERS, seedFictitiousUsers } from '../../scripts/lib/fictitious-users.js';
import { E2E_DATABASE, e2eDatabase } from './e2e-database.js';

export default async function globalSetup() {
  assertDatabaseMatchesEnvironment('test', E2E_DATABASE);
  const database = e2eDatabase();
  const admin = await mysql.createConnection({
    host: database.host,
    port: database.port,
    user: database.user,
    password: database.password,
  });
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${E2E_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin`);
  await admin.end();

  execFileSync(
    process.execPath,
    [fileURLToPath(new URL('../../node_modules/prisma/build/index.js', import.meta.url)), 'migrate', 'deploy'],
    {
      cwd: fileURLToPath(new URL('../../', import.meta.url)),
      env: { ...process.env, DATABASE_URL: databaseUrl(database) },
      stdio: 'pipe',
    },
  );

  const prisma = createPrismaClient({ environment: 'test', database });
  try {
    // A fila recomeça a cada execução (pedido pendente antigo trava o registro: uma pendência por registro).
    // E1: cadastros, parâmetros e competências também recomeçam (filhas antes das mães).
    const e1Tables = ['ajustes', 'competencia_rateios', 'competencias', 'distribuicao_itens', 'distribuicoes', 'parametro_valores'];
    const e2Tables = [
      'demonstrativos',
      'gerador_ocorrencias',
      'gerador_meses',
      'lixo_meses',
      'abl_participantes',
      'abl_lancamentos',
      'abl_modelos',
      'abl_areas',
      'fotos_fechamento',
      'calculo_linhas',
      'calculos',
      'g1g2_consumos',
      'g1g2_meses',
      'g3_camaras',
      'g3_consumos',
      'leituras_relogio',
      'custos_mes',
      'g3_espelho_enel',
      'g3_meses',
      'g3_relogios',
      'categorias_custo',
      'g3_linhas_espelho',
    ];
    const registry = ['cliente_contatos', 'cliente_aliases', 'cliente_codigos', 'cliente_fiscal', 'cliente_grupos', 'clientes', 'grupos'];
    for (const table of [
      'approval_requests',
      ...e2Tables,
      ...e1Tables,
      ...registry,
      'avisos_recuperacao_senha', // E9.0.1 (DA-79): os avisos são dos usuários que recomeçam
      'user_profiles',
      'profile_grants',
      'users',
      'profiles',
    ]) {
      await prisma.$executeRawUnsafe(`DELETE FROM \`${table}\``);
    }

    const context = createPrismaContext(prisma);
    const password = `E2e-${randomBytes(12).toString('base64url')}`;
    await seedFictitiousUsers({
      access: createPrismaAccessStore(context),
      credentials: createPrismaCredentialStore(context),
      password,
      newId: randomUUID,
      // E9.2: uma pessoa com dois perfis (OPERADOR + DIRETORIA), como o Pedro na homologação; só no banco do E2E.
      users: [...FICTITIOUS_USERS, { login: 'operador.diretoria.ficticio', profile: ['OPERADOR', 'DIRETORIA'] }],
    });
    process.env.PULSO_E2E_LOGIN = 'operador.ficticio';
    process.env.PULSO_E2E_PASSWORD = password;
  } finally {
    await prisma.$disconnect();
  }
}
