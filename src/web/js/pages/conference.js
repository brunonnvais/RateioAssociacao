// Painel de conferência do mês (E6, plano 3.8 — aqui vale o prompt): um cartão por rateio, com a luz (o pior sinal) e os
// sinais, ERRO primeiro. ERRO bloqueia o fechamento; ALERTA e INFO não. O servidor refaz o cálculo do mês e decide os sinais
// (rateio fechado: confere pela foto do fechamento); a tela só mostra.
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { requestJson } from '../api.js';

const monthText = (month) => `${month.slice(5)}/${month.slice(0, 4)}`;
const LIGHTS = Object.freeze({ vermelho: 'Erro: o fechamento fica bloqueado', amarelo: 'Alerta: confira', verde: 'Tudo certo' });
const LEVELS = Object.freeze({ ERRO: 'Erro', ALERTA: 'Alerta', INFO: 'Info' });

/** @param {string} month AAAA-MM */
export function conferencePage(month) {
  const title = el('h1', {}, [`Conferência — ${monthText(month)}`]);
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Conferindo o mês…')]);
  const back = el('a', { href: `/competencias/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button' }, [
    'Voltar à competência',
  ]);

  requestJson('GET', `/api/competencias/${encodeURIComponent(month)}/conferencia`).then(({ status: code, body: data }) => {
    if (code !== 200) {
      body.replaceChildren(stateView(code === 403 ? 'denied' : 'error', data?.error ?? 'Não foi possível conferir o mês.', [back]));
      return;
    }

    body.replaceChildren(
      el('div', { class: 'pf-detail-actions' }, [back]),
      el('p', { class: 'pf-muted' }, ['Erro bloqueia o pedido e a aprovação do fechamento; alerta e info não bloqueiam.']),
      ...data.rateios.map((card) => {
        const id = `pf-conferencia-${card.rateio}`;
        return el('section', { class: 'pf-block', 'aria-labelledby': id }, [
          el('h2', { id }, [card.rotulo]),
          // Rateio fechado: vale a foto do fechamento (QA da E6); o alerta, se houver, é só para conferir.
          el('p', {}, [
            el('span', { class: `pf-status pf-status--${card.fechado ? (card.luz === 'verde' ? 'verde' : 'amarelo') : card.luz}` }, [
              card.fechado ? (card.luz === 'verde' ? 'Fechado' : 'Fechado · alerta: confira') : LIGHTS[card.luz],
            ]),
          ]),
          card.sinais.length === 0
            ? el('p', { class: 'pf-muted' }, ['Nenhum sinal.'])
            : el(
                'ul',
                {},
                card.sinais.map((s) => el('li', {}, [el('strong', {}, [`${LEVELS[s.nivel]}: `]), s.texto])),
              ),
        ]);
      }),
    );
  });

  return [title, body];
}
