// Demonstrativos do mês (E6, plano, tela 14; DA-34): por rateio — as prévias (sem número), pedir a emissão (vai para a fila;
// quem pede não aprova), os documentos emitidos com o número, a versão e o hash, baixar e reemitir (com motivo, pela fila). Os
// arquivos vêm do servidor exatamente como foram guardados.
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { requestJson } from '../api.js';

const monthText = (month) => `${month.slice(5)}/${month.slice(0, 4)}`;
const SENT = 'Enviado para aprovação. Os documentos são gerados e numerados quando o gestor aprovar.';
const SENT_REISSUE = 'Enviado para aprovação. O documento só é reemitido depois de aprovado.';
const when = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/** @param {string} month AAAA-MM @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function documentsPage(month, { navigate, takeFlash }) {
  const title = el('h1', {}, [`Demonstrativos — ${monthText(month)}`]);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando os demonstrativos…')]);
  const back = () =>
    el('a', { href: `/competencias/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button' }, ['Voltar à competência']);
  const api = (path) => `/api/demonstrativos/${encodeURIComponent(month)}${path}`;

  /** 202 leva ao pedido na fila; outro código mostra a mensagem do servidor. */
  async function send(path, payload, notice = SENT) {
    status.clear();
    const { status: code, body: answer } = await requestJson('POST', path, payload);
    if (code === 202) {
      navigate(`/aprovacoes/${encodeURIComponent(answer.aprovacao)}`, { notice });
      return null;
    }

    return code === 0 ? 'Não foi possível conectar ao servidor.' : (answer?.error ?? 'Não foi possível concluir agora.');
  }

  requestJson('GET', api('')).then(({ status: code, body: data }) => {
    if (code !== 200) {
      body.replaceChildren(stateView(code === 403 ? 'denied' : 'error', data?.error ?? 'Não foi possível carregar.', [back()]));
      return;
    }

    const sections = data.rateios.map((entry) => {
      const id = `pf-demonstrativos-${entry.rateio}`;
      const emitted = data.documentos.filter((d) => d.rateio === entry.rateio);
      const children = [el('h2', { id }, [entry.rotulo])];
      if (!entry.emitivel) {
        children.push(el('p', { class: 'pf-muted' }, [entry.motivo]));
      } else {
        children.push(
          el('p', {}, [
            el('a', { href: api(`/${entry.rateio}/excel`), download: '' }, ['Baixar o Excel interno (todos os clientes, uso interno)']),
          ]),
          el('h3', {}, ['Prévias (sem número)']),
          el(
            'ul',
            {},
            entry.previas.map((p) =>
              el('li', {}, [
                el('a', { href: api(`/${entry.rateio}/previa/${encodeURIComponent(p.id)}`), download: '' }, [`Prévia — ${p.cliente}`]),
              ]),
            ),
          ),
        );
        const vigentes = emitted.filter((d) => d.situacao === 'VIGENTE');
        if (data.podeEmitir && vigentes.length === 0) {
          const emit = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Pedir a emissão']);
          emit.addEventListener('click', async () => {
            emit.disabled = true;
            const message = await send(api(`/${entry.rateio}/emissao`), {});
            emit.disabled = false;
            if (message) status.error(message);
          });
          children.push(el('div', { class: 'pf-form-actions' }, [emit]));
        }
      }

      if (emitted.length > 0) {
        children.push(
          el('h3', {}, ['Documentos emitidos']),
          el(
            'ul',
            { class: 'pf-list-cards' },
            emitted.map((d) => {
              const label = `${d.numero}${d.versao > 1 ? `/v${d.versao}` : ''}`;
              const item = el('li', { class: `pf-card pf-list-card${d.situacao === 'VIGENTE' ? '' : ' pf-list-card--removed'}` }, [
                el('p', { class: 'pf-list-card-title' }, [`${label} — ${d.cliente}`]),
                el('p', { class: 'pf-muted' }, [
                  `${d.situacao === 'VIGENTE' ? 'Vigente' : 'Substituído'} · emitido em ${when(d.emitidoEm)}${d.aprovadoPor ? ` · aprovado por ${d.aprovadoPor}` : ''}`,
                ]),
                ...(d.desatualizado
                  ? [
                      el('p', { class: 'pf-d10', role: 'note' }, [
                        'Desatualizado: o mês foi reaberto e recalculado depois desta emissão. Confira e reemita, se for o caso.',
                      ]),
                    ]
                  : []),
                ...(d.motivo ? [el('p', { class: 'pf-muted' }, [`Motivo da reemissão: ${d.motivo}`])] : []),
                el('p', { class: 'pf-muted' }, [`SHA-256: ${d.sha256}`]),
                el('p', {}, [
                  el('a', { href: `/api/demonstrativos/arquivos/${encodeURIComponent(d.id)}`, download: '' }, [`Baixar ${d.arquivo}`]),
                ]),
              ]);
              if (data.podeEmitir && d.situacao === 'VIGENTE') {
                const reissue = reasonDialog({
                  id: `pf-reemitir-${d.id}`,
                  buttonLabel: 'Reemitir',
                  buttonClass: 'pf-button--cancel pf-button--small',
                  heading: `Reemitir o documento ${label}?`,
                  text: 'Gera uma nova versão do mesmo número; a atual fica como substituída. Vai para aprovação do gestor.',
                  label: 'Motivo da reemissão',
                  confirmLabel: 'Enviar para aprovação',
                  onConfirm: (motivo) =>
                    send(`/api/demonstrativos/arquivos/${encodeURIComponent(d.id)}/reemissao`, { motivo }, SENT_REISSUE),
                });
                item.append(el('div', { class: 'pf-form-actions' }, [reissue.button, reissue.dialog]));
              }

              return item;
            }),
          ),
        );
      }

      return el('section', { class: 'pf-block', 'aria-labelledby': id }, children);
    });
    body.replaceChildren(el('div', { class: 'pf-detail-actions' }, [back()]), ...sections);
  });

  return [title, status.node, body];
}
