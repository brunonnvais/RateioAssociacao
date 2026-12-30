// Tabela de rotas (sem DOM, testável no Node). O estado navegável fica na URL. Base: PeopleFlow v21.
// public: acessível sem login. Toda outra tela exige sessão (a proteção real dos dados é sempre no servidor).
// permission: "módulo:ação" que mostra o item de menu; sem ela o item some e a API responde 403. Várias separadas por "|"
// = basta uma. Rotas com parâmetro (pattern): o id vem da URL, mas quem decide o acesso é sempre o servidor; o título da
// aba nunca repete o id.

export const APP_NAME = 'Pulso';
export const LOGIN_PATH = '/login';

const ID = '([A-Za-z0-9-]{1,64})';
const KEY = '([a-z0-9_.]{1,80})';
const MONTH = '([0-9]{4}-[0-9]{2})';

export const ROUTES = Object.freeze([
  { path: '/', title: 'Início', page: 'home' },
  // Fila de aprovação (todo usuário com sessão: cada um vê o que pode decidir e o que pediu).
  { path: '/aprovacoes', title: 'Aprovações', page: 'approvals' },
  { path: '/aprovacoes/minhas', title: 'Minhas solicitações', page: 'approvalsMine', section: '/aprovacoes' },
  { pattern: new RegExp(`^/aprovacoes/${ID}$`), title: 'Pedido de aprovação', page: 'approvalDetail', section: '/aprovacoes' },
  // E1: cadastros, parâmetros com vigência e competência (plano da E1, seção 7).
  { path: '/clientes', title: 'Clientes', page: 'clients', permission: 'clients:view' },
  { path: '/clientes/novo', title: 'Novo cliente', page: 'clientNew', section: '/clientes' },
  { pattern: new RegExp(`^/clientes/${ID}/editar$`), title: 'Editar cliente', page: 'clientEdit', section: '/clientes' },
  { pattern: new RegExp(`^/clientes/${ID}$`), title: 'Cliente', page: 'clientDetail', section: '/clientes' },
  { path: '/grupos', title: 'Grupos', page: 'groups', permission: 'clients:view' },
  // E9.4 (DA-82): carga inicial a partir do backup do SIGA (um pedido de aprovação).
  { path: '/carga-siga', title: 'Carga do SIGA', page: 'cargaSiga', permission: 'clients:create' },
  { path: '/parametros', title: 'Parâmetros', page: 'parameters', permission: 'parameters:view' },
  {
    pattern: new RegExp(`^/parametros/${KEY}$`),
    title: 'Parâmetro',
    page: 'parameterDetail',
    section: '/parametros',
    paramNames: ['chave'],
  },
  { path: '/competencias', title: 'Competências', page: 'competences', permission: 'competences:view' },
  {
    pattern: new RegExp(`^/competencias/${MONTH}$`),
    title: 'Competência',
    page: 'competenceDetail',
    section: '/competencias',
    paramNames: ['mes'],
  },
  // E2: Energia G3.
  { path: '/g3/cadastros', title: 'Cadastros do G3', page: 'g3Setup', permission: 'g3-setup:view' },
  // E4: rateio por área ABL.
  { path: '/abl/cadastros', title: 'Cadastros do ABL', page: 'ablSetup', permission: 'abl-setup:view' },
  {
    pattern: new RegExp(`^/abl/meses/${MONTH}$`),
    title: 'ABL do mês',
    page: 'ablMonth',
    section: '/competencias',
    paramNames: ['mes'],
  },
  // E6: painel de conferência do mês.
  {
    pattern: new RegExp(`^/conferencia/${MONTH}$`),
    title: 'Conferência do mês',
    page: 'conference',
    section: '/competencias',
    paramNames: ['mes'],
  },
  {
    pattern: new RegExp(`^/demonstrativos/${MONTH}$`),
    title: 'Demonstrativos do mês',
    page: 'documents',
    section: '/competencias',
    paramNames: ['mes'],
  },
  // E5: gerador e lixo orgânico (os parâmetros ficam na tela de parâmetros).
  {
    pattern: new RegExp(`^/gerador/meses/${MONTH}$`),
    title: 'Gerador do mês',
    page: 'geradorMonth',
    section: '/competencias',
    paramNames: ['mes'],
  },
  {
    pattern: new RegExp(`^/lixo/meses/${MONTH}$`),
    title: 'Lixo orgânico do mês',
    page: 'lixoMonth',
    section: '/competencias',
    paramNames: ['mes'],
  },
  // E3: Energia G1+G2.
  { path: '/g1g2/cadastros', title: 'Cadastros do G1+G2', page: 'g1g2Setup', permission: 'g1g2-setup:view' },
  {
    pattern: new RegExp(`^/g1g2/meses/${MONTH}$`),
    title: 'Energia G1+G2 do mês',
    page: 'g1g2Month',
    section: '/competencias',
    paramNames: ['mes'],
  },
  {
    pattern: new RegExp(`^/g3/meses/${MONTH}$`),
    title: 'Energia G3 do mês',
    page: 'g3Month',
    section: '/competencias',
    paramNames: ['mes'],
  },
  // NSI-36 (Fase 2): módulo PROJETOS (GEP); regras do SIGA v39.68.
  { path: '/projetos', title: 'Projetos', page: 'projetos', permission: 'projetos:view' },
  { path: '/projetos/novo', title: 'Novo projeto', page: 'projetoNew', section: '/projetos' },
  { path: '/projetos/reunioes', title: 'Pauta e relatórios dos projetos', page: 'projetoReunioes', section: '/projetos' },
  { path: '/projetos/importar', title: 'Importar a planilha GEP', page: 'projetoImportar', section: '/projetos' },
  { pattern: new RegExp(`^/projetos/${ID}$`), title: 'Projeto', page: 'projetoDetail', section: '/projetos' },
  { path: '/perfis', title: 'Perfis de acesso', page: 'profiles', permission: 'access-profiles:view' },
  { path: '/perfis/novo', title: 'Novo perfil', page: 'profileNew', section: '/perfis' },
  { pattern: new RegExp(`^/perfis/${ID}$`), title: 'Perfil de acesso', page: 'profileDetail', section: '/perfis' },
  { path: '/usuarios', title: 'Usuários', page: 'users', permission: 'users:view' },
  { path: '/usuarios/novo', title: 'Novo usuário', page: 'userNew', section: '/usuarios' },
  { pattern: new RegExp(`^/usuarios/${ID}$`), title: 'Usuário', page: 'userDetail', section: '/usuarios' },
  { path: '/trocar-senha', title: 'Trocar a senha', page: 'changePassword' },
  { path: LOGIN_PATH, title: 'Entrar', page: 'login', public: true },
]);

/** Resolve o caminho; rota desconhecida vira "não encontrado" (sem repetir o caminho no título). */
export function resolveRoute(pathname) {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const exact = ROUTES.find((route) => route.path === normalized);
  if (exact) {
    return exact;
  }

  for (const route of ROUTES) {
    const match = route.pattern?.exec(normalized);
    if (match) {
      // paramNames: nomes dos grupos do padrão, na ordem (padrão: um só, "id").
      const names = route.paramNames ?? ['id'];
      return { ...route, path: normalized, params: Object.fromEntries(names.map((name, index) => [name, match[index + 1]])) };
    }
  }

  return { path: normalized, title: 'Página não encontrada', page: 'notFound' };
}

/** Título da aba: "Tela · Pulso", sem dado sensível. */
export function documentTitle(route) {
  return `${route.title} · ${APP_NAME}`;
}
