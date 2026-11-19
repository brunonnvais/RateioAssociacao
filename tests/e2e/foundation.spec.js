// E2E com navegador real (Playwright + Microsoft Edge instalado). UM clique = UM clique; sem retry.
// Cenários portados do protótipo como CRITÉRIOS (não código): título por tela, URL como estado,
// voltar/avançar/refresh, "não encontrado" útil, celular sem rolagem horizontal, alvos de toque, sem erro de console.
import { test, expect } from '@playwright/test';
import { resolveRoute } from '../../src/web/js/routes.js';

const consoleErrors = new WeakMap();

// O 404 do próprio documento numa rota de página inexistente é esperado (o navegador o registra no console).
// Qualquer outro recurso com erro (CSS, JS, imagem, rota existente) continua sendo falha.
function isExpectedNotFoundDocument(page, message) {
  const resourceUrl = message.location().url;
  if (!message.text().includes('status of 404') || !resourceUrl || resourceUrl !== page.url()) {
    return false;
  }

  return resolveRoute(new URL(resourceUrl).pathname).page === 'notFound';
}

// 401 esperados do login próprio: verificar a sessão sem estar logado e tentativa de login recusada.
// Qualquer outro 401 (ou em outro endereço) continua sendo falha.
function isExpectedUnauthorized(message) {
  const resourceUrl = message.location().url;
  if (!message.text().includes('status of 401') || !resourceUrl) {
    return false;
  }

  return ['/api/usuarios/me', '/api/login'].includes(new URL(resourceUrl).pathname);
}

test.beforeEach(async ({ page }) => {
  const errors = [];
  consoleErrors.set(page, errors);
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !isExpectedNotFoundDocument(page, message) &&
      !isExpectedUnauthorized(message) &&
      errors.push(message.text()),
  );
  page.on('pageerror', (error) => errors.push(error.message));
});

test.afterEach(async ({ page }) => {
  expect(consoleErrors.get(page), 'erros de console/página').toEqual([]);
});

/** Login pela tela, com o usuário fictício criado no setup global (senha aleatória da execução, nunca no Git). */
async function signIn(page) {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill(process.env.PULSO_E2E_LOGIN);
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** O 503 simulado no teste aparece no console do navegador; só ele é retirado da lista de erros. */
function ignoreSimulated503(page) {
  const errors = consoleErrors.get(page);
  for (let index = errors.length - 1; index >= 0; index -= 1) {
    if (errors[index].includes('status of 503')) errors.splice(index, 1);
  }
}

test.describe('login próprio (F-01/F-03)', () => {
  test('falha do servidor no "Sair" (503): a tela NÃO finge que saiu — mantém a sessão e avisa', async ({ page }) => {
    await signIn(page);
    await page.route('**/api/logout', (route) => route.fulfill({ status: 503, body: 'Service Unavailable' }));
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page.getByRole('alert')).toHaveText('Não foi possível sair agora. Tente novamente.');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: 'Sair' })).toBeEnabled();
    ignoreSimulated503(page);

    await page.unroute('**/api/logout');
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('falha do servidor no "Acessar" (503): mensagem genérica, sem entrar', async ({ page }) => {
    await page.route('**/api/login', (route) => route.fulfill({ status: 503, body: 'Service Unavailable' }));
    await page.goto('/login');
    await page.getByLabel('Usuário').fill(process.env.PULSO_E2E_LOGIN);
    await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
    await page.getByRole('button', { name: 'Acessar' }).click();
    await expect(page.getByRole('alert')).toHaveText('Não foi possível entrar. Tente novamente.');
    await expect(page).toHaveURL(/\/login$/);
    ignoreSimulated503(page);
  });

  test('sem sessão, tela protegida leva ao login; após entrar, volta à tela pedida', async ({ page }) => {
    await page.goto('/aprovacoes');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page).toHaveTitle('Entrar · Pulso');
    await expect(page.locator('.pf-header')).toBeHidden();
    await page.getByLabel('Usuário').fill(process.env.PULSO_E2E_LOGIN);
    await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
    await page.getByRole('button', { name: 'Acessar' }).click();
    await expect(page).toHaveURL(/\/aprovacoes$/);
    await expect(page.locator('.pf-user-name')).toHaveText(process.env.PULSO_E2E_LOGIN);
  });

  test('senha errada: mensagem genérica, senha apagada e foco no campo de senha; nenhum cookie de sessão', async ({ page, context }) => {
    await page.goto('/login');
    await page.getByLabel('Usuário').fill(process.env.PULSO_E2E_LOGIN);
    await page.getByLabel('Senha').fill(`${process.env.PULSO_E2E_PASSWORD}x`);
    await page.getByRole('button', { name: 'Acessar' }).click();
    await expect(page.getByRole('alert')).toHaveText('Usuário ou senha inválidos.');
    await expect(page.getByLabel('Senha')).toHaveValue('');
    await expect(page.getByLabel('Senha')).toBeFocused();
    expect((await context.cookies()).some((cookie) => cookie.name === '__Host-pulso_session')).toBe(false);
  });

  test('cookie de sessão HttpOnly, Secure e SameSite=Strict; o JavaScript da página não o lê', async ({ page, context }) => {
    await signIn(page);
    const cookie = (await context.cookies()).find((c) => c.name === '__Host-pulso_session');
    expect({ httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite }).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
    });
    expect(await page.evaluate(() => document.cookie.includes('pulso_session'))).toBe(false);
  });

  test('sessão sobrevive ao refresh; Sair encerra e protege as telas de novo', async ({ page }) => {
    await signIn(page);
    await page.reload();
    await expect(page.locator('h1')).toHaveText('Pulso');
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('celular 390×844: tela de login sem rolagem horizontal e com alvos de toque de 44 px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    const small = await page.$$eval(
      '.pf-login-form input, .pf-login-form button',
      (targets) => targets.filter((target) => target.getBoundingClientRect().height < 44).length,
    );
    expect(small).toBe(0);
  });

  test('login com a identidade visual (padrão TI Serbom, paleta "Pátio"): página Marinho, card com borda #3A5578, "Acessar" em Azul doca com texto branco e o logo', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.locator('h1')).toHaveText('Entrar');
    const style = await page.evaluate(() => {
      const css = (selector, property) => getComputedStyle(document.querySelector(selector))[property];
      return {
        page: css('body', 'backgroundColor'),
        card: css('.pf-login-card', 'backgroundColor'),
        cardBorder: css('.pf-login-card', 'borderTop'),
        button: css('.pf-button--login', 'backgroundColor'),
        buttonText: css('.pf-button--login', 'color'),
        logoLoaded: document.querySelector('.pf-login-logo').naturalWidth > 0,
      };
    });
    expect(style).toEqual({
      page: 'rgb(15, 27, 45)',
      card: 'rgb(30, 30, 30)',
      cardBorder: '1px solid rgb(58, 85, 120)',
      button: 'rgb(29, 78, 137)',
      buttonText: 'rgb(255, 255, 255)',
      logoLoaded: true,
    });
  });
});

test.describe('com sessão', () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test('início: título, conteúdo e cabeçalhos de segurança', async ({ page }) => {
    const response = await page.goto('/');
    await expect(page).toHaveTitle('Início · Pulso');
    await expect(page.locator('h1')).toHaveText('Pulso');
    expect(response.headers()['content-security-policy']).toContain("default-src 'self'");
  });

  test('clique no menu enquanto a sessão ainda é verificada não é desfeito quando a verificação termina (B10)', async ({ page }) => {
    // Verificação de sessão lenta: o clique acontece antes de ela terminar.
    await page.route('**/api/usuarios/me', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    await page.goto('/');
    await page.locator('.pf-nav').getByRole('link', { name: 'Aprovações' }).click();
    await expect(page).toHaveURL(/\/aprovacoes$/);
    await expect(page.locator('h1')).toHaveText('Aprovações');
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/aprovacoes$/); // continua na tela escolhida depois da verificação
  });

  test('navegação por um clique, URL como estado, voltar/avançar e refresh', async ({ page }) => {
    await page.goto('/');
    await page.locator('.pf-nav').getByRole('link', { name: 'Aprovações' }).click();
    await expect(page).toHaveURL(/\/aprovacoes$/);
    await expect(page).toHaveTitle('Aprovações · Pulso');
    await expect(page.locator('.pf-nav a[aria-current="page"]')).toHaveText('Aprovações');

    await page.reload();
    await expect(page.locator('h1')).toHaveText('Aprovações');

    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('h1')).toHaveText('Pulso');
    await page.goForward();
    await expect(page.locator('h1')).toHaveText('Aprovações');
  });

  test('rota inexistente: "não encontrado" com caminho de volta, sem repetir o endereço no título', async ({ page }) => {
    const response = await page.goto('/pagina-inexistente/999');
    expect(response.status()).toBe(404);
    await expect(page).toHaveTitle('Página não encontrada · Pulso');
    await expect(page.getByText('O endereço acessado não existe.')).toBeVisible();
    await page.getByRole('link', { name: 'Voltar ao início' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('link de pular para o conteúdo funciona pelo teclado', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.locator('.pf-skip-link')).toBeFocused();
  });

  test.describe('celular 390×844', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('sem rolagem horizontal e alvos de toque de pelo menos 44px', async ({ page }) => {
      for (const path of ['/', '/aprovacoes', '/nao-existe']) {
        await page.goto(path);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        expect(overflow, `rolagem horizontal em ${path}`).toBe(false);
      }

      // Padrão da casa: no celular o menu lateral fica recolhido e abre pelo botão do Header.
      await page.goto('/');
      const menu = page.getByRole('button', { name: 'Abrir menu' });
      await expect(page.locator('.pf-nav').getByRole('link', { name: 'Aprovações' })).toBeHidden();
      await menu.tap();
      await expect(page.getByRole('button', { name: 'Fechar menu' })).toHaveAttribute('aria-expanded', 'true');
      const small = await page.$$eval(
        '.pf-nav a, .pf-brand, .pf-menu-button',
        (targets) =>
          targets.filter((target) => {
            // Itens de menu ocultos por permissão (hidden) não aparecem: não são alvo de toque.
            if (target.hidden) return false;
            const box = target.getBoundingClientRect();
            return box.height < 44 || box.width < 44;
          }).length,
      );
      expect(small).toBe(0);
      await page.locator('.pf-nav').getByRole('link', { name: 'Aprovações' }).tap();
      await expect(page).toHaveURL(/\/aprovacoes$/);
      await expect(page.locator('.pf-nav').getByRole('link', { name: 'Aprovações' })).toBeHidden();
      await expect(page.getByRole('button', { name: 'Abrir menu' })).toHaveAttribute('aria-expanded', 'false');
    });

    test('menu aberto enquanto a sessão é verificada não fecha sozinho quando a primeira tela aparece', async ({ page }) => {
      // Instabilidade do CI de 16/10: o toque em "Abrir menu" antes do fim da carga era desfeito pela primeira tela.
      let releaseSession;
      const sessionHeld = new Promise((resolve) => {
        releaseSession = resolve;
      });
      await page.route('**/api/usuarios/me', async (route) => {
        const response = await route.fetch();
        await sessionHeld;
        await route.fulfill({ response });
      });
      await page.goto('/');
      await page.getByRole('button', { name: 'Abrir menu' }).tap();
      await expect(page.getByRole('button', { name: 'Fechar menu' })).toHaveAttribute('aria-expanded', 'true');
      const sessionRead = page.waitForResponse((response) => response.url().endsWith('/api/usuarios/me'));
      releaseSession();
      await sessionRead;
      // E9.2 (CI de 19/11/2026): a interceptação sai assim que a primeira leitura passa. Antes, a releitura de /me da navegação
      // seguinte ainda passava pelo route.fetch quando o teste terminava, e o erro "Test ended" caía no teste seguinte.
      await page.unroute('**/api/usuarios/me');
      await expect(page.locator('.pf-user-name')).toBeVisible(); // a primeira tela já foi desenhada
      await expect(page.getByRole('button', { name: 'Fechar menu' })).toHaveAttribute('aria-expanded', 'true');
      await page.locator('.pf-nav').getByRole('link', { name: 'Aprovações' }).tap();
      await expect(page).toHaveURL(/\/aprovacoes$/);
      await expect(page.getByRole('button', { name: 'Abrir menu' })).toHaveAttribute('aria-expanded', 'false'); // navegar fecha
    });

    for (const width of [360, 390]) {
      test(`Header com login longo a ${width} px: menu, logo e "Sair" não encolhem nem quebram; só o nome é cortado`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto('/');
        await expect(page.locator('.pf-user-name')).toBeVisible();
        // Simula um login longo (o da sessão de teste é curto e não aperta o Header).
        await page.locator('.pf-user-name').evaluate((name) => (name.textContent = 'usuario.com.login.bem.comprido.ficticio'));
        const header = await page.evaluate(() => {
          const box = (selector) => document.querySelector(selector).getBoundingClientRect();
          const name = document.querySelector('.pf-user-name');
          return {
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            menu: box('.pf-menu-button'),
            brand: box('.pf-brand'),
            logout: box('.pf-header-action'),
            nameClipped: name.scrollWidth > name.clientWidth,
          };
        });
        expect(header.overflow).toBe(false);
        expect(header.menu.width).toBeGreaterThanOrEqual(44);
        expect(header.menu.height).toBeGreaterThanOrEqual(44);
        // Altura de uma linha só (alvo de 44 px): marca e "Sair" não quebram.
        expect(header.brand.height).toBe(44);
        expect(header.logout.height).toBe(44);
        expect(header.logout.width).toBeGreaterThanOrEqual(44);
        expect(header.nameClipped).toBe(true);
      });
    }

    test('menu aberto: fundo escurecido (overlay do guia), nome completo no topo; tocar fora fecha e devolve o foco', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('.pf-backdrop')).toBeHidden();
      await expect(page.locator('.pf-user-name')).toBeVisible(); // sessão carregada
      const login = await page.locator('.pf-user-name').textContent();
      await page.getByRole('button', { name: 'Abrir menu' }).tap();
      const backdrop = page.locator('.pf-backdrop');
      await expect(backdrop).toBeVisible();
      expect(await backdrop.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0.5)');
      await expect(page.locator('.pf-sidebar-user')).toHaveText(login);
      // Toque no conteúdo escurecido, fora da Sidebar (256 px).
      await page.touchscreen.tap(330, 400);
      await expect(page.getByRole('link', { name: 'Início' })).toBeHidden();
      await expect(backdrop).toBeHidden();
      await expect(page.getByRole('button', { name: 'Abrir menu' })).toBeFocused();
    });

    for (const how of ['toque', 'clique de mouse']) {
      test(`fechar pelo fundo escurecido (${how}): o foco volta ao botão e continua lá (não vai para o body)`, async ({ page }) => {
        await page.goto('/');
        await expect(page.locator('.pf-user-name')).toBeVisible();
        await page.getByRole('button', { name: 'Abrir menu' }).tap();
        await expect(page.locator('.pf-backdrop')).toBeVisible();
        if (how === 'toque') {
          await page.touchscreen.tap(330, 400);
        } else {
          await page.mouse.click(330, 400);
        }

        await expect(page.locator('.pf-backdrop')).toBeHidden();
        await page.waitForTimeout(300); // nada assíncrono pode tirar o foco depois
        expect(await page.evaluate(() => document.activeElement?.classList.contains('pf-menu-button'))).toBe(true);
      });
    }

    test('menu do celular fecha com Esc e devolve o foco ao botão', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Abrir menu' }).tap();
      await expect(page.getByRole('link', { name: 'Início' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('link', { name: 'Início' })).toBeHidden();
      await expect(page.getByRole('button', { name: 'Abrir menu' })).toBeFocused();
    });
  });

  test('identidade visual (padrão TI Serbom, paleta "Pátio"): página Marinho, Header 64 px, Sidebar 256 px fixa, bordas #3A5578, item ativo em Azul doca, DM Sans, logo', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/aprovacoes');
    await expect(page.locator('h1')).toHaveText('Aprovações'); // espera a verificação da sessão e o desenho da tela
    const style = await page.evaluate(() => {
      const css = (selector, property) => getComputedStyle(document.querySelector(selector))[property];
      return {
        page: css('body', 'backgroundColor'),
        header: css('.pf-header', 'backgroundColor'),
        headerHeight: css('.pf-header', 'height'),
        sidebarWidth: css('.pf-sidebar', 'width'),
        headerBorder: css('.pf-header', 'borderBottom'),
        sidebarBorder: css('.pf-sidebar', 'borderRight'),
        logoLoaded: document.querySelector('.pf-brand-logo').naturalWidth > 0,
        active: css('.pf-nav a[aria-current="page"]', 'backgroundColor'),
        activeText: css('.pf-nav a[aria-current="page"]', 'color'),
        font: css('body', 'fontFamily'),
      };
    });
    expect(style).toEqual({
      page: 'rgb(15, 27, 45)',
      header: 'rgb(28, 31, 38)',
      headerHeight: '64px',
      sidebarWidth: '256px',
      headerBorder: '1px solid rgb(58, 85, 120)',
      sidebarBorder: '1px solid rgb(58, 85, 120)',
      logoLoaded: true,
      active: 'rgb(29, 78, 137)',
      activeText: 'rgb(255, 255, 255)',
      font: '"DM Sans", "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
    });
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toBeHidden();
  });
});
