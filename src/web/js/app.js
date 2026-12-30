// Casca da aplicação (JavaScript puro, sem framework). Navegação por URL com History API:
// links reais (copiáveis, abrem em nova aba), voltar/avançar e refresh mantêm a tela (lições B9–B11 do protótipo).
// Base: PeopleFlow v21. Sessão: login próprio. Sem sessão, telas protegidas levam ao login; a proteção real dos dados é no servidor.
import { el } from './dom.js';
import { rememberEnvironment } from './components/approval-rule.js';
import { stateView } from './components/state.js';
import { createStatusRegion } from './components/form-status.js';
import { passwordIssuanceNotice } from './components/password-notice.js';
import { recoveryNoticeBox } from './components/recovery-notice.js';
import { documentTitle, LOGIN_PATH, resolveRoute } from './routes.js';
import { fetchCurrentUser, logout, SESSION_CHECK_EVENT, SESSION_ENDED_EVENT } from './api.js';
import { loginPage } from './pages/login.js';
import { profilesPage, profileDetailPage, profileFormPage } from './pages/profiles.js';
import { cargaSigaPage } from './pages/carga-siga.js';
import { projetoDetailPage, projetoImportarPage, projetoNewPage, projetoReunioesPage, projetosPage } from './pages/projetos.js';
import { approvalDetailPage, approvalsPage } from './pages/approvals.js';
import { changePasswordPage } from './pages/account.js';
import { userDetailPage, userNewPage, usersPage } from './pages/users.js';
import { groupsPage } from './pages/groups.js';
import { clientDetailPage, clientEditPage, clientNewPage, clientsPage } from './pages/clients.js';
import { parameterDetailPage, parametersPage } from './pages/parameters.js';
import { competenceDetailPage, competencesPage } from './pages/competences.js';
import { ablSetupPage, g1g2SetupPage, g3SetupPage } from './pages/g3-setup.js';
import { ablMonthPage } from './pages/abl-month.js';
import { g1g2MonthPage } from './pages/g1g2-month.js';
import { geradorMonthPage } from './pages/gerador-month.js';
import { lixoMonthPage } from './pages/lixo-month.js';
import { conferencePage } from './pages/conference.js';
import { documentsPage } from './pages/documents.js';
import { g3MonthPage } from './pages/g3-month.js';

let currentUser = null;
let returnTo = '/';
// Enquanto a sessão não foi verificada no servidor, a navegação só atualiza o endereço: a primeira tela é desenhada
// quando a verificação termina, com o endereço ATUAL (um clique feito nesse intervalo não é desfeito — lição B10).
let sessionChecked = false;
let flash = null; // aviso de uma tela para a próxima (ex.: "alteração gravada"), consumido uma vez

const pages = {
  home: (_route, context) => [
    el('h1', {}, ['Pulso']),
    createStatusRegion({ notice: context.takeFlash() }).node,
    el('p', {}, ['Rateios do Centro Logístico VSA Anhanguera (Grupo Serbom).']),
    el('p', { class: 'pf-muted' }, [
      'Energia G3, Energia G1+G2, rateio por área (ABL), gerador e lixo orgânico: cadastros com vigência, entradas e cálculo do mês, painel de conferência e demonstrativos em PDF e Excel, a partir de Competências.',
    ]),
    passwordIssuanceNotice(context.user), // E9 (revisão de 07/11/2026, 1.1): só para quem gera senha provisória
  ],
  profiles: (_route, context) => profilesPage(context),
  profileNew: (_route, context) => profileFormPage(context),
  profileDetail: (route, context) => profileDetailPage(route.params.id, context),
  approvals: (_route, context) => approvalsPage('decidir', context),
  approvalsMine: (_route, context) => approvalsPage('minhas', context),
  approvalDetail: (route, context) => approvalDetailPage(route.params.id, context),
  users: (_route, context) => usersPage(context),
  userNew: (_route, context) => userNewPage(context),
  userDetail: (route, context) => userDetailPage(route.params.id, context),
  clients: (_route, context) => clientsPage(context),
  clientNew: (_route, context) => clientNewPage(context),
  clientEdit: (route, context) => clientEditPage(route.params.id, context),
  clientDetail: (route, context) => clientDetailPage(route.params.id, context),
  groups: (_route, context) => groupsPage(context),
  cargaSiga: (_route, context) => cargaSigaPage(context),
  parameters: (_route, context) => parametersPage(context),
  parameterDetail: (route, context) => parameterDetailPage(route.params.chave, context),
  competences: (_route, context) => competencesPage(context),
  competenceDetail: (route, context) => competenceDetailPage(route.params.mes, context),
  g3Setup: (_route, context) => g3SetupPage(context),
  g3Month: (route, context) => g3MonthPage(route.params.mes, context),
  g1g2Setup: (_route, context) => g1g2SetupPage(context),
  ablSetup: (_route, context) => ablSetupPage(context),
  ablMonth: (route, context) => ablMonthPage(route.params.mes, context),
  g1g2Month: (route, context) => g1g2MonthPage(route.params.mes, context),
  geradorMonth: (route, context) => geradorMonthPage(route.params.mes, context),
  lixoMonth: (route, context) => lixoMonthPage(route.params.mes, context),
  conference: (route) => conferencePage(route.params.mes),
  documents: (route, context) => documentsPage(route.params.mes, context),
  projetos: (_route, context) => projetosPage(context),
  projetoNew: (_route, context) => projetoNewPage(context),
  projetoDetail: (route, context) => projetoDetailPage(route.params.id, context),
  projetoReunioes: () => projetoReunioesPage(),
  projetoImportar: (_route, context) => projetoImportarPage(context),
  changePassword: (_route, context) => changePasswordPage(context),
  login: (_route, context) => loginPage({ onSuccess: () => start(returnTo, { focus: true }), notice: context.takeFlash() }),
  notFound: () => [
    el('h1', {}, ['Página não encontrada']),
    stateView('notFound', 'O endereço acessado não existe.', [el('a', { href: '/', 'data-link': '' }, ['Voltar ao início'])]),
  ],
};

const main = document.getElementById('conteudo');
const userArea = document.querySelector('.pf-user');
const sidebarUser = document.querySelector('.pf-sidebar-user'); // nome completo no topo do menu do celular

function renderUser() {
  sidebarUser.textContent = currentUser ? currentUser.login : '';
  // Itens de menu por permissão: só para a interface; a API protege de verdade (403).
  const permissions = new Set(currentUser?.permissions ?? []);
  for (const link of document.querySelectorAll('.pf-nav a[data-permission]')) {
    link.hidden = !link.dataset.permission.split('|').some((permission) => permissions.has(permission));
  }

  // Troca de senha obrigatória (provisória ou 90 dias): o servidor recusa o resto (403); o menu some.
  const locked = Boolean(currentUser?.trocaDeSenha);
  for (const link of document.querySelectorAll('.pf-nav a')) {
    if (locked) link.hidden = true;
    else if (!link.dataset.permission) link.hidden = false;
  }

  if (!currentUser) {
    userArea.replaceChildren();
    return;
  }

  const logoutButton = el('button', { type: 'button', class: 'pf-header-action' }, ['Sair']);
  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    if (!(await logout())) {
      // Sem confirmação do servidor a sessão pode continuar ativa: não finge que saiu.
      logoutButton.disabled = false;
      main.querySelector('.pf-logout-error')?.remove();
      const notice = stateView('error', 'Não foi possível sair agora. Tente novamente.');
      notice.classList.add('pf-logout-error');
      main.prepend(notice);
      return;
    }

    currentUser = null;
    returnTo = '/';
    navigate(LOGIN_PATH, { replace: true });
  });
  userArea.replaceChildren(el('span', { class: 'pf-user-name' }, [currentUser.login]), logoutButton);
}

function render() {
  const route = resolveRoute(window.location.pathname);

  // Sem sessão, só telas públicas; com sessão, a tela de login leva ao início.
  if (!currentUser && !route.public) {
    // Só caminho interno ("/x", nunca "//outro-site"): o retorno após o login não sai do sistema.
    // A query string vai junto (ex.: filtros de uma lista copiada como link).
    returnTo = /^\/(?!\/)/.test(window.location.pathname) ? window.location.pathname + window.location.search : '/';
    window.history.replaceState({}, '', LOGIN_PATH);
    return render();
  }

  if (currentUser && route.public) {
    window.history.replaceState({}, '', '/');
    return render();
  }

  // Com troca de senha obrigatória, toda tela leva à troca (o servidor já recusa as outras chamadas).
  if (currentUser?.trocaDeSenha && route.page !== 'changePassword') {
    window.history.replaceState({}, '', '/trocar-senha');
    return render();
  }

  document.body.dataset.layout = route.public ? 'login' : 'app';
  const context = {
    user: currentUser,
    // Resposta de /api/ambiente (promessa; null sem resposta).
    environment: showEnvironment(),
    // refreshUser: depois de gravar algo que pode mudar as permissões do próprio usuário (ex.: a matriz de um perfil que
    // ele tem), relê /api/usuarios/me antes de desenhar a próxima tela: o menu acompanha o que o servidor já aplica.
    navigate: async (href, { notice, refreshUser = false } = {}) => {
      if (refreshUser) {
        try {
          currentUser = await fetchCurrentUser();
        } catch {
          // Sem resposta do servidor: mantém o menu atual; a API continua decidindo (403) a cada ação.
        }
      }

      flash = notice ?? null;
      navigate(href);
    },
    takeFlash: () => {
      const message = flash;
      flash = null;
      return message;
    },
  };
  // E9.0.1 (DA-79): aviso de senha de administrador recuperada, no alto de qualquer tela até a pessoa confirmar.
  const recovery =
    currentUser && !route.public && !currentUser.trocaDeSenha
      ? recoveryNoticeBox(currentUser, (id) => {
          if (currentUser) currentUser = { ...currentUser, avisos: (currentUser.avisos ?? []).filter((notice) => notice.id !== id) };
        })
      : null;
  main.replaceChildren(...(recovery ? [recovery] : []), ...pages[route.page](route, context));
  document.title = documentTitle(route);
  renderUser();
  for (const link of document.querySelectorAll('.pf-nav a')) {
    // Telas internas de uma seção (ex.: detalhe do colaborador) marcam o item da seção.
    if (link.getAttribute('href') === route.path || link.getAttribute('href') === route.section) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }

  if (route.page === 'login') {
    document.getElementById('pf-login')?.focus();
  }
}

// Menu lateral (padrão da casa): no celular recolhe e abre pelo botão do Header; em telas largas fica sempre visível.
const menuButton = document.querySelector('.pf-menu-button');
const sidebar = document.getElementById('pf-sidebar');
const backdrop = document.querySelector('.pf-backdrop'); // só aparece no celular (CSS)

function setMenuOpen(open) {
  sidebar.dataset.open = String(open);
  backdrop.hidden = !open;
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
}

menuButton.addEventListener('click', () => setMenuOpen(sidebar.dataset.open !== 'true'));

// Tocar no fundo escurecido fecha o menu e devolve o foco ao botão (como o Esc). O pointerdown/mousedown no fundo não
// pode levar o foco para o body (ação padrão do navegador), seja qual for a ordem dos eventos de toque do aparelho.
// Após toque ou clique o navegador não desenha o anel de foco (:focus-visible), mas o foco está no botão.
for (const type of ['pointerdown', 'mousedown']) {
  backdrop.addEventListener(type, (event) => event.preventDefault());
}

backdrop.addEventListener('click', () => {
  setMenuOpen(false);
  menuButton.focus();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebar.dataset.open === 'true') {
    setMenuOpen(false);
    menuButton.focus();
  }
});

/**
 * focus: move o foco para o conteúdo (navegação dentro do app); na abertura da página o foco fica no início do documento.
 * closeMenu: navegar fecha o menu do celular; a primeira tela (start) não fecha — quem tocou em "Abrir menu" enquanto a
 * sessão era verificada não vê o menu fechar sozinho.
 */
function navigate(href, { replace = false, focus = true, closeMenu = true } = {}) {
  if (href !== window.location.pathname + window.location.search) {
    window.history[replace ? 'replaceState' : 'pushState']({}, '', href);
  }

  if (!sessionChecked) {
    return; // start() desenha a tela do endereço atual quando a sessão for conhecida
  }

  if (closeMenu) setMenuOpen(false);
  render();
  refreshSession(); // em segundo plano: se a sessão mudou por fora, o menu acompanha (QA da E6, item 5)
  if (focus && document.body.dataset.layout === 'app') {
    main.focus();
  }
}

// Intercepta só links internos marcados; o resto segue o comportamento normal do navegador.
document.addEventListener('click', (event) => {
  const link = event.target instanceof Element ? event.target.closest('a[data-link]') : null;
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }

  event.preventDefault();
  navigate(link.getAttribute('href'));
});

window.addEventListener('popstate', () => {
  if (!sessionChecked) return;
  render();
  refreshSession(); // voltar e avançar também são navegação interna
});

// QA da E6 (item 5): o cookie da sessão é um só — entrar com outra pessoa (em outra aba, ou pela API) deixava o menu da
// pessoa anterior na tela. O app relê quem está logado ao voltar para a aba, a cada navegação interna e quando uma chamada
// recebe 403: outra pessoa (ou ninguém) redesenha a tela; a mesma pessoa só atualiza o menu (as permissões podem ter
// mudado). Uma leitura por vez. A API continua decidindo (403) a cada ação.
let sessionRefresh = null;
function refreshSession() {
  if (!sessionChecked || !currentUser) return Promise.resolve();
  sessionRefresh ??= (async () => {
    try {
      const fresh = await fetchCurrentUser();
      if (!fresh) {
        endSession(); // 401 na releitura: o mesmo tratador único das outras chamadas
        return;
      }

      const changed = fresh.login !== currentUser?.login;
      currentUser = fresh;
      if (changed) render();
      else renderUser();
    } catch {
      // sem resposta do servidor: fica como está
    } finally {
      sessionRefresh = null;
    }
  })();
  return sessionRefresh;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshSession();
});
window.addEventListener(SESSION_CHECK_EVENT, () => refreshSession());

/**
 * E9 (16/11/2026, decisão do Bruno): tratador ÚNICO de "a sessão acabou" (401 de qualquer chamada ou da releitura do
 * menu). Uma ação só: ir para o login, sem recarregar. Protegido contra disparo duplo: depois do primeiro, não há usuário
 * na tela e os 401 seguintes (chamadas em paralelo) não navegam de novo. Antes, um 401 recarregava a página e o outro
 * redesenhava o login, e as duas navegações corriam juntas (b5-usuarios, teste 4, em 16/11).
 */
function endSession() {
  if (!sessionChecked || !currentUser) return;
  currentUser = null;
  // Mesma regra do render(): só caminho interno volta depois do login.
  returnTo = /^\/(?!\/)/.test(window.location.pathname) ? window.location.pathname + window.location.search : '/';
  navigate(LOGIN_PATH, { replace: true, focus: false });
}
window.addEventListener(SESSION_ENDED_EVENT, () => endSession());

/**
 * Verifica a sessão no servidor e mostra a tela pedida (ou o login).
 * @param {string} [path] destino explícito (ex.: volta após o login); sem ele, o endereço ATUAL depois da verificação.
 */
/**
 * Faixa da homologação (fixa, com a versão), mostrada uma vez, antes do login. Sem resposta, nada muda. Guarda a resposta:
 * as telas leem `context.environment` (E9.4.1: a tela de Aprovações avisa da autoaprovação da homologação).
 */
let environmentReady = null;
function showEnvironment() {
  // Teste do Pedro (12/12), item 15: os avisos "quem pede não aprova" leem a mesma resposta (autoaprovação da homologação).
  environmentReady ??= rememberEnvironment(loadEnvironment());
  return environmentReady;
}

async function loadEnvironment() {
  try {
    const response = await fetch('/api/ambiente', { credentials: 'same-origin', headers: { accept: 'application/json' } });
    const info = response.ok ? await response.json() : null;
    if (!info?.faixa) return info;
    const banner = el('div', { class: 'pf-env-banner', role: 'note' }, [
      `${info.faixa} — ambiente de teste${info.versao ? ` · versão ${info.versao}` : ''}`,
    ]);
    document.body.prepend(banner);
    document.documentElement.style.setProperty('--pf-env-banner', '32px');
    return info;
  } catch {
    // Sem conexão: a tela de erro de conexão já aparece no start(). Sem cache: a próxima tela tenta de novo (revisão, B1).
    environmentReady = null;
    return null;
  }
}

async function start(path, { focus = false } = {}) {
  // A faixa e a sessão em paralelo: a faixa não atrasa a primeira tela.
  const banner = showEnvironment();
  try {
    currentUser = await fetchCurrentUser();
  } catch {
    await banner;
    document.body.dataset.layout = 'login';
    main.replaceChildren(
      stateView('error', 'Não foi possível conectar ao servidor. Verifique a conexão e recarregue a página.', [
        el('a', { href: window.location.pathname }, ['Recarregar']),
      ]),
    );
    return;
  }

  sessionChecked = true;
  const target = path ?? window.location.pathname + window.location.search;
  navigate(target === LOGIN_PATH ? '/' : target, { replace: true, focus, closeMenu: false });
  await banner;
}

start();
