// E9.0.1 (DA-79): aviso único a cada administrador quando a senha de um administrador é recuperada pelo comando do servidor.
// Aparece no alto de qualquer tela até a pessoa confirmar ("Entendi"); a confirmação vai para o servidor e o aviso não volta.
// Só login e data (nenhuma senha). DOM com el(), nunca innerHTML.
import { el } from '../dom.js';
import { requestJson } from '../api.js';

const when = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * @param {{ avisos?: Array<{ id: string, tipo: string, login: string, em: string }> }|null} user
 * @param {(id: string) => void} onSeen — tira o aviso do usuário em memória (não reaparece na próxima tela)
 * @returns {HTMLElement|null}
 */
export function recoveryNoticeBox(user, onSeen) {
  const notices = (user?.avisos ?? []).filter((notice) => notice.tipo === 'senha-recuperada');
  if (notices.length === 0) return null;

  const box = el('section', { class: 'pf-block pf-recovery-notice', role: 'status', 'aria-labelledby': 'pf-aviso-recuperacao-titulo' });
  const list = el('ul', { class: 'pf-list-cards' });
  const removeIfEmpty = () => {
    if (list.children.length === 0) box.remove();
  };

  for (const notice of notices) {
    const status = el('p', { class: 'pf-muted', hidden: '' });
    const button = el('button', { type: 'button', class: 'pf-button' }, ['Entendi']);
    const item = el('li', { class: 'pf-card pf-list-card' }, [
      el('p', {}, [`A senha de ${notice.login} foi recuperada pelo comando do servidor em ${when(notice.em)}.`]),
      button,
      status,
    ]);
    button.addEventListener('click', async () => {
      button.disabled = true;
      // requestJson já devolve status 0 em falha de rede; o try/catch cobre qualquer outra exceção (o botão nunca fica preso).
      let code;
      try {
        ({ status: code } = await requestJson('POST', `/api/avisos/recuperacao/${encodeURIComponent(notice.id)}/visto`));
      } catch {
        code = 0;
      }

      if (code === 204 || code === 404) {
        onSeen(notice.id); // 404: já confirmado (outra aba)
        item.remove();
        removeIfEmpty();
        return;
      }

      button.disabled = false;
      status.textContent = 'Não foi possível confirmar agora. Tente novamente.';
      status.hidden = false;
    });
    list.append(item);
  }

  box.append(
    el('h2', { id: 'pf-aviso-recuperacao-titulo' }, ['Senha de administrador recuperada']),
    el('p', { class: 'pf-muted' }, ['Se você não sabia desta recuperação, avise o TI.']),
    list,
  );
  return box;
}
