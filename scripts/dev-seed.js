// SOMENTE DEVELOPMENT: perfis oficiais e usuários FICTÍCIOS, um por perfil, para usar o login localmente, e o modelo do
// comunicado do ABL sugerido (só os campos, sem nome de cliente; lib/dev-comunicado.js).
// A senha vem de PULSO_DEV_USERS_PASSWORD (no .env, fora do Git) e nunca é exibida. Idempotente: rodar de novo só
// redefine a senha. Nenhum dado real. A lógica do seed está em lib/fictitious-users.js (também usada pelos testes).
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../src/server/config.js';
import { createPrismaClient, createPrismaContext } from '../src/server/adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from '../src/server/adapters/prisma/prisma-access-store.js';
import { createPrismaCredentialStore } from '../src/server/adapters/prisma/prisma-credential-store.js';
import { createPrismaAuditStore } from '../src/server/adapters/prisma/prisma-audit-store.js';
import { createAuditTrail } from '../src/server/core/audit/audit-trail.js';
import { seedFictitiousUsers } from './lib/fictitious-users.js';
import { seedComunicadoSugerido } from './lib/dev-comunicado.js';
import { createPrismaG3SetupStore } from '../src/server/adapters/prisma/prisma-g3-stores.js';

const config = loadConfig();
// NUNCA na homologação (lá não há usuários fictícios; os primeiros administradores são criados por comando:
// scripts/criar-primeiro-admin.js).
if (config.environment !== 'development') {
  console.error('ABORTADO: o seed de usuários fictícios só roda com PULSO_ENV=development.');
  process.exit(1);
}

const prisma = createPrismaClient(config);
try {
  const context = createPrismaContext(prisma);
  const audit = createAuditTrail({ store: createPrismaAuditStore(context) });
  await seedFictitiousUsers({
    access: createPrismaAccessStore(context),
    credentials: createPrismaCredentialStore(context),
    password: process.env.PULSO_DEV_USERS_PASSWORD ?? '',
    newId: randomUUID,
    log: (line) => console.log(line),
    audit,
  });
  const closedAblMonths = async () =>
    (await prisma.competenciaRateio.findMany({ where: { rateio: 'ABL', estado: 'FECHADO' }, include: { competencia: true } })).map(
      (row) => row.competencia.mes,
    );
  await seedComunicadoSugerido({
    store: createPrismaG3SetupStore(context),
    audit,
    newId: randomUUID,
    closedAblMonths,
    transaction: (work) => context.transaction(work),
    log: (line) => console.log(line),
  });
  console.log('Senha: a de PULSO_DEV_USERS_PASSWORD no seu .env (não exibida).');
} catch (error) {
  console.error('Seed não concluído:', error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
