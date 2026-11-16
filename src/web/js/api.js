// Chamadas à API do próprio servidor (mesma origem). A sessão vai no cookie HttpOnly: o JavaScript nunca vê o token.

/** Evento para o app reler quem está logado (uma chamada recebeu 403). */
export const SESSION_CHECK_EVENT = 'ra:conferir-sessao';

/**
 * E9 (16/11/2026): a sessão acabou (401). O app trata uma vez só, num tratador único (app.js, endSession): vai para o
 * login sem recarregar; os outros 401 da mesma tela (chamadas em paralelo, a releitura do menu) não navegam de novo.
 */
export const SESSION_ENDED_EVENT = 'ra:sessao-encerrada';

/**
 * b5: a sessão acabou (401: inativado, senha trocada em outro lugar, expirou) → evento SESSION_ENDED_EVENT (o app leva ao
 * login). A senha precisa ser trocada (403 "troca-de-senha": provisória ou 90 dias, inclusive no meio do uso) → recarrega,
 * uma vez só: o app relê a sessão e leva à troca de senha. As rotas da porta de entrada respondem por conta própria (a
 * tela mostra a mensagem).
 * @returns {boolean} true quando a tela vai sair (quem chamou não precisa mostrar nada)
 */
let reloading = false;
export function handleSessionSignal(path, status, body) {
  if (/^\/api\/(login|senha\b)/.test(path)) return false;
  if (status === 401) {
    window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT));
    return true;
  }

  if (status === 403 && body?.codigo === 'troca-de-senha') {
    if (!reloading) {
      reloading = true;
      window.location.reload();
    }
    return true;
  }

  // QA da E6 (item 5): 403 pode ser outra pessoa na sessão (o cookie é um só): o app relê /api/usuarios/me e redesenha o
  // menu (app.js). A tela que chamou continua mostrando a recusa.
  if (status === 403) window.dispatchEvent(new CustomEvent(SESSION_CHECK_EVENT));
  return false;
}

/** Usuário logado, ou null sem sessão. */
export async function fetchCurrentUser() {
  const response = await fetch('/api/usuarios/me', { credentials: 'same-origin', headers: { accept: 'application/json' } });
  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    throw new Error('Não foi possível verificar a sessão.');
  }

  return response.json();
}

/**
 * Login próprio. Resolve com { ok: true } ou { ok: false, message } (mensagem do servidor, sempre genérica).
 * @param {string} login
 * @param {string} password
 */
export async function login(login, password) {
  const response = await fetch('/api/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ login, password }),
  });
  if (response.status === 204) {
    return { ok: true };
  }

  const body = await response.json().catch(() => ({}));
  return { ok: false, message: body.error ?? 'Não foi possível entrar. Tente novamente.' };
}

/** Encerra a sessão no servidor. true só com a confirmação (204); falha de rede ou outro status → false (a sessão pode continuar). */
export async function logout() {
  try {
    const response = await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    return response.status === 204;
  } catch {
    return false;
  }
}

/**
 * Chamada JSON à API (mesma origem; a sessão vai no cookie). Resolve com { status, body } — inclusive em 4xx/5xx,
 * para a tela mostrar a mensagem do servidor. Falha de rede → status 0.
 * @param {string} method
 * @param {string} path
 * @param {object} [body]
 */
export async function requestJson(method, path, body, extraHeaders = {}) {
  try {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = { status: response.status, body: await response.json().catch(() => ({})) };
    handleSessionSignal(path, result.status, result.body);
    return result;
  } catch {
    return { status: 0, body: {} };
  }
}

/**
 * Envio de arquivo (F40): os BYTES do arquivo no corpo, como estão (o servidor confere a codificação de novo), e o nome
 * em X-Nome-Arquivo (encodeURIComponent: o nome é texto não confiável e pode ter acento). Resolve com { status, body }.
 * @param {string} path
 * @param {File} file
 */
export async function uploadFile(path, file, { origin = 'ficticio' } = {}) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        // b3: a planilha vai como binário; o servidor decide o formato pelos bytes, nunca pelo nome.
        'content-type': /\.xlsx$/i.test(file.name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv',
        'x-nome-arquivo': encodeURIComponent(file.name),
        'x-origem': origin, // b7: dados fictícios ou relatório do Alterdata convertido por IA (só com o registro LGPD completo)
      },
      body: await file.arrayBuffer(),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  } catch {
    return { status: 0, body: {} };
  }
}
