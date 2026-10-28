// Auxiliares dos testes de integração com a fila de aprovação: login de um usuário FICTÍCIO e aprovação, pela
// API, do pedido gerado por uma gravação (resposta 202). Quem aprova é sempre OUTRO usuário (K06).
import assert from 'node:assert/strict';

/** Cookie de sessão de um usuário fictício (senha gerada no teste). */
export async function loginCookie(base, login, password) {
  const response = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ login, password }),
  });
  assert.equal(response.status, 204, `login de ${login}`);
  return response.headers.getSetCookie()[0].split(';')[0];
}

/**
 * A gravação virou pedido (202)? Aprova com os cookies dados (cada um decide as etapas que pode) até o pedido ficar
 * aprovado e devolve o detalhe final do pedido.
 * @param {string} base
 * @param {Response} sent resposta da gravação
 * @param {string[]} approverCookies sessões de quem aprova (ex.: admin2)
 */
export async function approveSent(base, sent, approverCookies) {
  assert.equal(sent.status, 202, 'a gravação deveria virar pedido de aprovação');
  const { aprovacao } = await sent.json();
  for (let round = 0; round < approverCookies.length + 1; round += 1) {
    for (const cookie of approverCookies) {
      const view = await fetch(`${base}/api/aprovacoes/${aprovacao}`, { headers: { cookie } });
      if (view.status !== 200) continue;
      const detail = await view.json();
      if (detail.situacao === 'aprovada') return detail;
      if (!detail.podeDecidir) continue;
      const decided = await fetch(`${base}/api/aprovacoes/${aprovacao}/decisao`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base, cookie },
        body: JSON.stringify({ decisao: 'aprovar', versao: detail.versao }),
      });
      assert.equal(decided.status, 200, `aprovação: ${await decided.clone().text()}`);
      const after = await decided.json();
      if (after.situacao === 'aprovada') return after;
    }
  }

  throw new Error('O pedido não foi aprovado com as sessões informadas.');
}
