// Esqueleto da tela "rateio do mês" (E5: gerador e lixo), no padrão das telas do G3 e do G1+G2: seções recolhíveis, cada uma
// gravada inteira (sem fila, só com o rateio do mês aberto ou em conferência); erro de um campo abre a seção, marca o campo e
// leva o foco a ele; e o bloco "Cálculo" (calcular = nova versão, resumo, avisos, clientes e a foto do fechamento). O servidor
// decide, calcula e formata — a tela só mostra.
import { el } from '../dom.js';
import { stateView } from './state.js';
import { createStatusRegion } from './form-status.js';
import { field } from './rows.js';
import { requestJson } from '../api.js';

const monthText = (month) => `${month.slice(5)}/${month.slice(0, 4)}`;
const SAVED = 'Seção gravada. Ela entra no próximo cálculo do mês.';
export const when = (iso) =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/**
 * @param {{ month: string, key: string, title: string, navigate: Function, takeFlash: () => string|null, readOnlyText: string,
 *           sections(ctx: object): HTMLElement[], calcPairs(calc: object): Array<[string, string]>,
 *           calcBlocks?(calc: object): HTMLElement[], lineDetail(line: object): string }} options
 *   sections recebe { data, editable, section, fieldOf, input }; key é o prefixo da API e da rota ("gerador", "lixo").
 */
export function monthPage({
  month,
  key,
  title,
  navigate,
  takeFlash,
  readOnlyText,
  sections,
  calcPairs,
  calcBlocks = () => [],
  lineDetail,
}) {
  const heading = el('h1', {}, [`${title} — ${monthText(month)}`]);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando as entradas do mês…')]);
  const path = `/${key}/meses/${encodeURIComponent(month)}`;
  const api = `/api/${key}/meses/${encodeURIComponent(month)}`;
  const back = () =>
    el('a', { href: `/competencias/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button' }, ['Voltar à competência']);

  (async () => {
    const { status: code, body: data } = await requestJson('GET', `${api}/entradas`);
    if (code !== 200) {
      const kind = code === 403 ? 'denied' : code === 404 ? 'notFound' : 'error';
      const message = code === 404 ? 'A competência deste mês não está aberta.' : (data?.error ?? 'Não foi possível carregar.');
      body.replaceChildren(stateView(kind, message, [back()]));
      return;
    }

    const editable = data.podeEditar;
    const fieldOf = (control, label, hint = null) => {
      const node = field(control, label, hint);
      const error = el('p', { id: `${control.id}-erro`, class: 'pf-field-error', hidden: '' });
      control.setAttribute('aria-describedby', [control.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
      node.append(error);
      return node;
    };
    const input = (id, value, attributes = {}) =>
      el('input', { id, type: 'text', inputmode: 'decimal', value: value ?? '', ...attributes, ...(editable ? {} : { disabled: '' }) });

    /** Seção recolhível; `payload()` monta o corpo do PUT (sem a versão); `controlOf(campo)` acha o campo do erro. */
    const section = ({ name, heading: label, saveLabel, hint, nodes, payload, controlOf, open = false }) => {
      const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, [saveLabel]);
      const form = el('form', { class: 'pf-form', novalidate: '' }, [
        el('p', { class: 'pf-muted' }, [hint]),
        ...nodes,
        ...(editable ? [el('div', { class: 'pf-form-actions' }, [save])] : []),
      ]);
      const details = el('details', { class: 'pf-disclosure', ...(open ? { open: '' } : {}) }, [el('summary', {}, [label]), form]);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.disabled) return;
        status.clear();
        for (const control of form.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid');
        for (const error of form.querySelectorAll('.pf-field-error')) error.hidden = true;
        save.disabled = true;
        const { status: result, body: reply } = await requestJson('PUT', `${api}/entradas/${name}`, { ...payload(), versao: data.versao });
        save.disabled = false;
        if (result === 200) {
          navigate(path, { notice: reply.semMudanca ? 'Nenhuma alteração para gravar.' : SAVED });
          return;
        }

        const control = result === 400 && reply?.campo ? controlOf(reply.campo) : null;
        if (control) {
          details.open = true;
          status.fieldErrors({
            errors: [{ campo: reply.campo, mensagem: reply.error }],
            inputs: { [reply.campo]: control },
            idOf: () => control.id,
            fallback: reply.error,
          });
          control.focus();
          return;
        }

        const reload = el('a', { href: path, 'data-link': '' }, ['Recarregar os dados']);
        status.error(
          result === 0 ? 'Não foi possível conectar ao servidor.' : (reply?.error ?? 'Não foi possível gravar.'),
          result === 409 ? [reload] : [],
        );
      });
      return details;
    };

    const nodes = sections({ data, editable, section, fieldOf, input });
    const calcAnswer = await requestJson('GET', `${api}/calculo`);
    const calcNode =
      calcAnswer.status === 200
        ? calculation(calcAnswer.body, editable && calcAnswer.body.podeCalcular)
        : stateView('error', calcAnswer.body?.error ?? 'Não foi possível carregar o cálculo.');
    body.replaceChildren(
      el('div', { class: 'pf-detail-actions' }, [back()]),
      ...(editable ? [] : [el('p', { class: 'pf-d10', role: 'note' }, [readOnlyText])]),
      ...nodes,
      calcNode,
    );
  })();

  /** Bloco "Cálculo": calcular (nova versão, sem fila), resumo, avisos, clientes e a foto do fechamento. */
  function calculation(data, canCalculate) {
    const id = `pf-${key}-calculo`;
    const children = [el('h2', { id }, ['Cálculo'])];
    const calc = data.calculo;
    if (canCalculate) {
      const button = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, [calc ? 'Calcular de novo' : 'Calcular']);
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        status.clear();
        button.disabled = true;
        const { status: code, body: reply } = await requestJson('POST', `${api}/calculo`, {});
        button.disabled = false;
        if (code === 200) {
          navigate(path, { notice: `Cálculo gravado (versão ${reply.calculo.versao}).` });
          return;
        }

        status.error(code === 0 ? 'Não foi possível conectar ao servidor.' : (reply?.error ?? 'Não foi possível calcular.'));
      });
      children.push(el('div', { class: 'pf-form-actions' }, [button]));
    }

    if (data.foto) {
      children.push(
        el('p', { class: 'pf-d10', role: 'note' }, [
          `Foto do fechamento: ${when(data.foto.fotografadaEm)}, `,
          data.foto.calculoVersao ? `cálculo versão ${data.foto.calculoVersao}` : 'sem cálculo',
          data.foto.calculoConfere ? ' (confere com as entradas fotografadas).' : ' (o cálculo NÃO confere com as entradas fotografadas).',
        ]),
      );
    }

    if (!calc) {
      children.push(el('p', { class: 'pf-muted' }, ['Nenhum cálculo neste mês.']));
      return el('section', { class: 'pf-block', 'aria-labelledby': id }, children);
    }

    children.push(
      el('p', {}, [`Versão ${calc.versao} · calculado em ${when(calc.calculadoEm)}`]),
      ...(calc.atual === false
        ? [
            el('p', { class: 'pf-d10', role: 'note' }, [
              'As entradas ou os parâmetros do mês mudaram depois deste cálculo: calcule de novo.',
            ]),
          ]
        : []),
      el(
        'dl',
        { class: 'pf-details' },
        calcPairs(calc).flatMap(([label, value]) => [el('dt', {}, [label]), el('dd', {}, [value])]),
      ),
      ...(calc.avisos.length
        ? [
            el('h3', {}, ['Avisos']),
            el(
              'ul',
              {},
              calc.avisos.map((a) => el('li', {}, [el('strong', {}, [a.nivel === 'INFO' ? 'Info: ' : 'Aviso: ']), a.texto])),
            ),
          ]
        : []),
      ...calcBlocks(calc),
      el('h3', {}, ['Por cliente']),
      el(
        'ul',
        { class: 'pf-list-cards' },
        calc.linhas.map((line) =>
          el('li', { class: 'pf-card pf-list-card' }, [
            el('p', { class: 'pf-list-card-title' }, [`${line.cliente} — ${line.total}`]),
            el('p', { class: 'pf-muted' }, [lineDetail(line)]),
            ...(line.componentes.length > 1
              ? [
                  el(
                    'ul',
                    {},
                    line.componentes.map((c) => el('li', {}, [`${c.rotulo}: ${c.valor}`])),
                  ),
                ]
              : []),
          ]),
        ),
      ),
      el('p', { class: 'pf-muted' }, [`Hash das entradas: ${calc.hash}`]),
    );
    return el('section', { class: 'pf-block', 'aria-labelledby': id }, children);
  }

  return [heading, status.node, body];
}
