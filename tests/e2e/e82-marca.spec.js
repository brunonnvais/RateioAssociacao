// E8.2 (revisão, M1): no navegador real (Edge), com a CSP do servidor, o logo do Pulso desenha o "PULSO" na Saira 700
// embutida no SVG, e não numa fonte de reserva (o handoff do Tadeu proíbe trocar a fonte). Compara os pixels do logo servido
// com o mesmo SVG sem a fonte: se a CSP ou o navegador bloquearem a fonte, os dois ficam iguais e o teste falha.
import { test, expect } from '@playwright/test';

test('E82-MARCA-E2E o logo do login é o do Tadeu e o PULSO sai na Saira embutida', async ({ page }) => {
  await page.goto('/');
  const logo = page.locator('img.pf-login-logo');
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('src', '/img/pulso-logo.svg');
  expect(await logo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);

  const result = await page.evaluate(async () => {
    const draw = async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 520;
      canvas.height = 120;
      const context = canvas.getContext('2d');
      context.fillStyle = '#000000';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL();
    };
    const text = await (await fetch('/img/pulso-logo.svg')).text();
    const semFonte = text.replace(/<defs>[\s\S]*?<\/defs>/, '');
    return {
      temFonte: text.includes("font-family:'Saira'"),
      servido: await draw('/img/pulso-logo.svg'),
      semFonte: await draw(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(semFonte)))}`),
    };
  });

  expect(result.temFonte).toBe(true);
  expect(result.servido, 'o PULSO saiu na fonte de reserva: a Saira embutida não carregou').not.toBe(result.semFonte);
});

test('E82-MARCA-E2E o ícone da aba é o do Tadeu', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/img/pulso-icone.svg');
  const response = await page.request.get('/img/pulso-icone.svg');
  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain('points="8,32 22,32 30,14 43,50 51,32 72,32"');
});
