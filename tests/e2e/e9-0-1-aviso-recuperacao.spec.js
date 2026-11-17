// E9.0.1 (DA-79): o aviso de senha de administrador recuperada pelo comando do servidor aparece no alto de qualquer tela, até
// a pessoa clicar em "Entendi"; depois não volta (nem recarregando). O comando em si é testado na integração e no
// pacote:testar; aqui o aviso é gravado direto no banco de TESTE (pulso_test_e2e), para o usuário FICTÍCIO admin2.
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createPrismaClient, createPrismaContext } from '../../src/server/adapters/prisma/prisma-context.js';
import { createPrismaCredentialStore } from '../../src/server/adapters/prisma/prisma-credential-store.js';
import { e2eDatabase } from './e2e-database.js';

const RECOVERED = 'qa.recuperado@exemplo.test';

async function recordNotice(login) {
  const prisma = createPrismaClient({ environment: 'test', database: e2eDatabase() });
  try {
    const credentials = createPrismaCredentialStore(createPrismaContext(prisma));
    const recipient = await credentials.findByLogin(login);
    await credentials.recordRecoveryNotice({
      id: randomUUID(),
      recipientId: recipient.userId,
      recoveredId: randomUUID(),
      recoveredLogin: RECOVERED,
      recoveredAt: new Date('2026-11-17T15:30:00.000Z').toISOString(),
    });
  } finally {
    await prisma.$disconnect();
  }
}

test('E9.0.1-AVISO-001: o aviso de senha recuperada aparece em qualquer tela até "Entendi" e não volta', async ({ page }) => {
  await recordNotice('admin2.ficticio');
  await page.goto('/login');
  await page.getByLabel('Usuário (e-mail corporativo)').fill('admin2.ficticio');
  await page.getByLabel('Senha', { exact: true }).fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  const notice = page.getByRole('status').filter({ hasText: 'Senha de administrador recuperada' });
  await expect(notice).toContainText(`A senha de ${RECOVERED} foi recuperada pelo comando do servidor em 17/11/2026`);

  // outra tela: o aviso continua no alto
  await page.goto('/usuarios');
  await expect(notice).toBeVisible();

  await notice.getByRole('button', { name: 'Entendi' }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Usuários' })).toBeVisible();
  await expect(page.getByText('Senha de administrador recuperada')).toHaveCount(0);
});
