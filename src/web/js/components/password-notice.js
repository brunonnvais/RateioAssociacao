// E9 (revisão técnica de 07/11/2026, 1.1): aviso aos administradores (quem pode gerar senha provisória) na tela inicial — as
// senhas provisórias geradas nos últimos dias, com quem gerou. Quem gerou viu a senha de outra pessoa; os outros administradores
// ficam sabendo. Sem dado sensível: só os logins e a data (a senha nunca sai do momento da geração).
import { el } from '../dom.js';
import { requestJson } from '../api.js';

const when = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** @param {{ permissions?: string[] }|null} user */
export function passwordIssuanceNotice(user) {
  const box = el('section', { class: 'pf-block', 'aria-labelledby': 'pf-aviso-senhas-titulo', hidden: '' });
  if (!user?.permissions?.includes('users:edit')) return box;
  requestJson('GET', '/api/usuarios/senhas-provisorias-recentes').then(({ status, body }) => {
    if (status !== 200 || !Array.isArray(body?.itens) || body.itens.length === 0) return;
    box.replaceChildren(
      el('h2', { id: 'pf-aviso-senhas-titulo' }, ['Senhas provisórias geradas nos últimos 30 dias']),
      el('p', { class: 'pf-muted' }, [
        'Quem gera vê a senha da outra pessoa. Confira se cada geração foi pedida; quem gerou não decide os pedidos feitos com o usuário dessa pessoa por 30 dias.',
      ]),
      el(
        'ul',
        { class: 'pf-list-cards' },
        body.itens.map((item) =>
          el('li', { class: 'pf-card pf-list-card' }, [
            el('p', {}, [el('strong', {}, [item.usuario]), ` · gerada por ${item.porVoce ? 'você' : item.geradaPor} em ${when(item.em)}`]),
          ]),
        ),
      ),
    );
    box.hidden = false;
  });
  return box;
}
