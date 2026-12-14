// Competências (E1, plano 2.4; DA-32): o mês tem um estado POR RATEIO. ABERTO → EM CONFERÊNCIA é direto (trilha); voltar
// para lançamento pede motivo; o fechamento vira pedido para o gestor (DA-41); fechado é definitivo (DA-69). Ajustes
// manuais (DA-42) só com o rateio aberto ou em conferência; excluir pede motivo e nada some da trilha.
import { el } from '../dom.js';
import { EXEMPLOS } from '../components/exemplos.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { field, monthInput, select } from '../components/rows.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { requestJson } from '../api.js';
import { setBusy } from '../components/busy.js';

const SENT = 'Enviado para aprovação. O estado só muda depois de aprovado (acompanhe em "Aprovações").';
const back = () => el('a', { href: '/competencias', 'data-link': '', class: 'pf-back-link' }, ['‹ Voltar às competências']);
const STATE_TONES = Object.freeze({ ABERTO: 'pendente', EM_CONFERENCIA: 'aguardando', FECHADO: 'aprovada' });
const stateBadge = (entry) =>
  el('span', { class: `pf-status pf-status--${STATE_TONES[entry.estado] ?? 'pendente'}` }, [entry.estadoRotulo]);
const monthPath = (mes) => `/competencias/${encodeURIComponent(mes)}`;

// ------------------------------------------------------------------------------------------------------------- lista

/** @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function competencesPage({ navigate, takeFlash }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const list = el('div', {}, [stateView('loading', 'Carregando as competências…')]);

  function openForm() {
    const month = monthInput('pf-competencia-mes');
    const error = el('p', { id: `${month.id}-erro`, class: 'pf-field-error', hidden: '' });
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Abrir mês']);
    const form = el('form', { class: 'pf-form', novalidate: '', 'aria-labelledby': 'pf-competencia-abrir-titulo' }, [
      el('h2', { id: 'pf-competencia-abrir-titulo' }, ['Abrir mês']),
      el('div', { class: 'pf-field' }, [
        el('label', { for: month.id }, ['Mês de competência']),
        el('p', { class: 'pf-field-hint' }, ['Abre os 5 rateios do mês. Só abre o mês seguinte ao último (ou o primeiro).']),
        month,
        error,
      ]),
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      status.clear();
      // Teste do Pedro (12/12), item 17: sinal de carregamento enquanto o mês é aberto (os 5 rateios).
      setBusy(save, true, 'Abrindo o mês…');
      const { status: code, body } = await requestJson('POST', '/api/competencias', { mes: month.value });
      setBusy(save, false);
      if (code === 200) return navigate(monthPath(body.mes), { notice: 'Mês aberto. Os 5 rateios começam em "Aberto".' });
      status.fieldErrors({
        errors: body?.erros ?? [],
        inputs: { mes: month },
        idOf: () => month.id,
        fallback: code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível abrir o mês.'),
      });
      return undefined;
    });
    return el('div', { class: 'pf-block' }, [form]);
  }

  (async () => {
    const { status: code, body } = await requestJson('GET', '/api/competencias');
    if (code !== 200) {
      list.replaceChildren(stateView(code === 403 ? 'denied' : 'error', body?.error ?? 'Não foi possível carregar as competências.'));
      return;
    }

    const cards = body.itens.map((c) =>
      el('li', { class: 'pf-card pf-list-card' }, [
        el('p', { class: 'pf-list-card-title' }, [el('a', { href: monthPath(c.mes), 'data-link': '' }, [`Competência ${c.rotulo}`])]),
        el(
          'ul',
          { class: 'pf-state-list' },
          c.rateios.map((r) => el('li', {}, [el('span', {}, [r.rateioRotulo]), stateBadge(r)])),
        ),
      ]),
    );
    list.replaceChildren(
      el('section', { class: 'pf-block' }, [
        el('h2', {}, ['Meses']),
        cards.length === 0 ? stateView('empty', 'Nenhum mês aberto ainda.') : el('ul', { class: 'pf-list-cards' }, cards),
      ]),
      ...(body.podeEditar ? [openForm()] : []),
    );
  })();

  return [
    el('h1', {}, ['Competências']),
    el('p', { class: 'pf-muted' }, [
      'Cada mês tem os 5 rateios, cada um com o seu estado: Aberto → Em conferência → Fechado. Mês fechado é definitivo: um erro achado depois se corrige com um ajuste no mês seguinte.',
    ]),
    status.node,
    list,
  ];
}

// ------------------------------------------------------------------------------------------------------------- detalhe

/** @param {string} month @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function competenceDetailPage(month, { navigate, takeFlash, user }) {
  const title = el('h1', {}, ['Competência']);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando o mês…')]);
  const reload = (notice) => navigate(monthPath(month), { notice });
  const api = (rateio, action) => `/api/competencias/${encodeURIComponent(month)}/${encodeURIComponent(rateio)}/${action}`;

  /** Resposta de uma ação: 202 leva ao pedido; 200 recarrega com o aviso; erro: devolve a mensagem (o diálogo mostra). */
  async function act(method, path, payload, notice) {
    status.clear();
    const { status: code, body: answer } = await requestJson(method, path, payload);
    if (code === 202) {
      navigate(`/aprovacoes/${encodeURIComponent(answer.aprovacao)}`, { notice: SENT });
      return null;
    }

    if (code === 200) {
      reload(notice);
      return null;
    }

    return code === 0 ? 'Não foi possível conectar ao servidor.' : (answer?.error ?? 'Não foi possível concluir agora.');
  }

  /** Mesma ação, sem diálogo: o erro vai para a região de status da tela. */
  async function actDirect(button, method, path, payload, notice) {
    button.disabled = true;
    const message = await act(method, path, payload, notice);
    button.disabled = false;
    if (message) status.error(message);
  }

  /** Confirmação "nenhum lançamento neste mês" para pedir o fechamento de um rateio sem lançamentos (ABL). */
  function emptyCloseDialog(entry, opener) {
    const id = `pf-fechar-vazio-${entry.rateio}`;
    const error = el('p', { class: 'pf-field-error', hidden: '' });
    const confirm = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Fechar sem lançamentos']);
    const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
    const form = el('form', { method: 'dialog', novalidate: '' }, [
      el('h2', { id: `${id}-titulo` }, [`${entry.rateioRotulo}: nenhum lançamento neste mês`]),
      el('p', {}, [
        'Não há lançamento ativo neste mês. Confirme para pedir o fechamento assim mesmo; o gestor vê a confirmação no pedido.',
      ]),
      error,
      el('div', { class: 'pf-dialog-actions' }, [cancel, confirm]),
    ]);
    const dialog = el('dialog', { class: 'pf-dialog', 'aria-labelledby': `${id}-titulo` }, [form]);
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => opener.focus());
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      confirm.disabled = true;
      const message = await act('POST', api(entry.rateio, 'fechamento'), { confirmarSemLancamentos: true }, '');
      confirm.disabled = false;
      if (message) {
        error.textContent = message;
        error.hidden = false;
        return;
      }

      dialog.close();
    });
    return {
      dialog,
      open: () => {
        error.hidden = true;
        dialog.showModal();
        confirm.focus();
      },
    };
  }

  function stateActions(data, entry) {
    if (!data.podeEditar) return [];
    const nodes = [];
    if (entry.estado === 'ABERTO') {
      const send = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Enviar para conferência']);
      send.addEventListener('click', () =>
        actDirect(send, 'POST', api(entry.rateio, 'conferencia'), {}, `${entry.rateioRotulo}: em conferência.`),
      );
      nodes.push(send);
    } else if (entry.estado === 'EM_CONFERENCIA') {
      const backToOpen = reasonDialog({
        id: `pf-voltar-${entry.rateio}`,
        buttonLabel: 'Voltar para lançamento',
        buttonClass: 'pf-button--cancel',
        heading: `Voltar ${entry.rateioRotulo} para lançamento?`,
        text: 'O rateio volta a "Aberto" para corrigir os lançamentos. O motivo fica na trilha.',
        label: 'Motivo',
        confirmLabel: 'Voltar para lançamento',
        onConfirm: (motivo) => act('POST', api(entry.rateio, 'voltar'), { motivo }, `${entry.rateioRotulo}: de volta ao lançamento.`),
      });
      const close = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Pedir fechamento']);
      const empty = emptyCloseDialog(entry, close);
      close.addEventListener('click', async () => {
        close.disabled = true;
        status.clear();
        const { status: code, body: answer } = await requestJson('POST', api(entry.rateio, 'fechamento'), {});
        close.disabled = false;
        if (code === 202) navigate(`/aprovacoes/${encodeURIComponent(answer.aprovacao)}`, { notice: SENT });
        // ABL sem lançamento (QA da E4, defeito 5): só com a confirmação explícita.
        else if (code === 409 && answer?.codigo === 'abl-no-entries') empty.open();
        else status.error(code === 0 ? 'Não foi possível conectar ao servidor.' : (answer?.error ?? 'Não foi possível concluir agora.'));
      });
      nodes.push(backToOpen.button, backToOpen.dialog, close, empty.dialog);
    } else if (entry.estado === 'FECHADO') {
      // DA-69: mês fechado é definitivo; o erro achado depois vira ajuste no mês seguinte, com a referência a este mês.
      nodes.push(
        el('p', { class: 'pf-muted' }, [
          'Fechado e definitivo. Para corrigir, lance um ajuste no mês seguinte, com a referência a este mês.',
        ]),
      );
    }

    return nodes;
  }

  function adjustmentItem(data, entry, adjustment) {
    const item = el('li', { class: `pf-card pf-list-card${adjustment.excluido ? ' pf-list-card--removed' : ''}` }, [
      el('p', { class: 'pf-list-card-title' }, [el('strong', {}, [adjustment.cliente]), ' · ', adjustment.valor]),
      el('p', {}, [`Justificativa: ${adjustment.justificativa}`]),
      ...(adjustment.mesReferencia ? [el('p', {}, [`Corrige o mês ${adjustment.mesReferencia}`])] : []),
      el('p', { class: 'pf-muted' }, [adjustment.mostrar ? 'Aparece no demonstrativo' : 'Não aparece no demonstrativo']),
      // Revisão de 07/11/2026 (1.2): um ajuste lançado antes num rateio que não usa ajuste (o ABL) não muda nenhum valor.
      ...(entry.tiposAjuste.length === 0 ? [el('p', {}, [el('strong', {}, ['Não aplicado ao valor: este rateio não usa ajuste.'])])] : []),
    ]);
    if (adjustment.excluido) {
      item.append(el('p', { class: 'pf-muted' }, [`Excluído. Motivo: ${adjustment.motivoExclusao}`]));
    } else if (data.podeAjustar && entry.estado !== 'FECHADO') {
      const remove = reasonDialog({
        id: `pf-excluir-${adjustment.id}`,
        buttonLabel: 'Excluir ajuste',
        buttonClass: 'pf-button--danger pf-button--small',
        heading: `Excluir o ajuste de ${adjustment.cliente} (${adjustment.valor})?`,
        text: 'O ajuste deixa de valer, mas continua registrado com o motivo (nada se apaga da trilha).',
        label: 'Motivo da exclusão',
        placeholder: EXEMPLOS.motivo,
        confirmLabel: 'Excluir',
        onConfirm: (motivo) => act('POST', `/api/ajustes/${encodeURIComponent(adjustment.id)}/exclusao`, { motivo }, 'Ajuste excluído.'),
      });
      item.append(el('div', { class: 'pf-form-actions' }, [remove.button, remove.dialog]));
    }

    return item;
  }

  function adjustmentForm(data, entry, clients) {
    const prefix = `pf-ajuste-${entry.rateio}`;
    // QA da E6 (parte 2): só os clientes do rateio no mês (quando o servidor diz quais) e os tipos que o rateio usa.
    const allowed = entry.clientesAjuste ? new Set(entry.clientesAjuste) : null;
    const cliente = select(`${prefix}-cliente`, allowed ? clients.filter((c) => allowed.has(c.valor)) : clients, '', 'Escolha o cliente');
    const tipo = select(`${prefix}-tipo`, entry.tiposAjuste, 'VALOR');
    const valor = el('input', { id: `${prefix}-valor`, type: 'text', inputmode: 'decimal' });
    const justificativa = el('textarea', { id: `${prefix}-justificativa`, maxlength: '500', rows: '3', placeholder: EXEMPLOS.ajuste });
    // DA-69: o mês fechado não reabre; o erro dele se corrige aqui, com a referência ao mês original.
    const referencia = select(`${prefix}-referencia`, entry.mesesReferencia, '', 'Nenhum (ajuste deste mês)');
    const mostrar = el('input', { type: 'checkbox', id: `${prefix}-mostrar`, checked: '' });
    const errorOf = (control) => el('p', { id: `${control.id}-erro`, class: 'pf-field-error', hidden: '' });
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Lançar ajuste']);
    const form = el('form', { class: 'pf-form', novalidate: '' }, [
      el('div', { class: 'pf-field' }, [el('label', { for: cliente.id }, ['Cliente']), cliente, errorOf(cliente)]),
      field(tipo, 'Tipo'),
      el('div', { class: 'pf-field' }, [
        el('label', { for: valor.id }, ['Valor']),
        el('p', { class: 'pf-field-hint' }, [
          entry.tiposAjuste.length > 1
            ? 'Em R$ (negativo para crédito) ou em kWh. Ex.: -150,25'
            : 'Em R$ (negativo para crédito). Ex.: -150,25',
        ]),
        valor,
        errorOf(valor),
      ]),
      el('div', { class: 'pf-field' }, [el('label', { for: justificativa.id }, ['Justificativa']), justificativa, errorOf(justificativa)]),
      ...(entry.mesesReferencia.length > 0
        ? [
            el('div', { class: 'pf-field' }, [
              el('label', { for: referencia.id }, ['Corrige o mês (fechado)']),
              el('p', { class: 'pf-field-hint' }, ['Só para corrigir um erro achado depois do fechamento daquele mês.']),
              referencia,
              errorOf(referencia),
            ]),
          ]
        : []),
      el('div', { class: 'pf-picker-option' }, [mostrar, el('label', { for: mostrar.id }, ['Mostrar no demonstrativo'])]),
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      status.clear();
      save.disabled = true;
      const payload = {
        cliente: cliente.value,
        tipo: tipo.value,
        valor: valor.value,
        justificativa: justificativa.value,
        mesReferencia: referencia.value,
        mostrar: mostrar.checked,
      };
      const { status: code, body: answer } = await requestJson('POST', api(entry.rateio, 'ajustes'), payload);
      save.disabled = false;
      if (code === 200) return reload('Ajuste lançado e registrado na trilha.');
      const inputs = { cliente, valor, justificativa, mesReferencia: referencia };
      status.fieldErrors({
        errors: answer?.erros ?? [],
        inputs,
        idOf: (campo) => inputs[campo]?.id ?? campo,
        fallback: code === 0 ? 'Não foi possível conectar ao servidor.' : (answer?.error ?? 'Não foi possível lançar o ajuste.'),
      });
      return undefined;
    });
    // Recolhido: o mês tem 5 rateios e o formulário aberto em todos alongaria a tela (QA do celular).
    return el('details', { class: 'pf-disclosure' }, [
      el('summary', {}, [`Lançar ajuste (exceção do mês) em ${entry.rateioRotulo}`]),
      form,
    ]);
  }

  (async () => {
    const { status: code, body: data } = await requestJson('GET', `/api/competencias/${encodeURIComponent(month)}`);
    if (code !== 200) {
      const kind = code === 404 ? 'notFound' : code === 403 ? 'denied' : 'error';
      body.replaceChildren(stateView(kind, data?.error ?? 'Não foi possível carregar o mês.', [back()]));
      return;
    }

    title.textContent = `Competência ${data.rotulo}`;
    let clients = [];
    if (data.podeAjustar) {
      const answer = await requestJson('GET', '/api/clientes/opcoes');
      clients = answer.status === 200 ? answer.body.itens.map((c) => ({ valor: c.id, rotulo: c.nome })) : [];
    }

    const sections = data.rateios.map((entry) => {
      const adjustments = entry.ajustes ?? [];
      return el('section', { class: 'pf-block', 'aria-labelledby': `pf-rateio-${entry.rateio}` }, [
        el('h2', { id: `pf-rateio-${entry.rateio}` }, [entry.rateioRotulo]),
        el('p', {}, ['Estado: ', stateBadge(entry)]),
        el('div', { class: 'pf-detail-actions' }, stateActions(data, entry)),
        // E2: as entradas e o cálculo do G3 têm tela própria (a permissão é conferida de novo na API).
        ...(entry.rateio === 'G3' && user?.permissions?.includes('g3:view')
          ? [el('p', {}, [el('a', { href: `/g3/meses/${encodeURIComponent(month)}`, 'data-link': '' }, ['Abrir Energia G3 do mês'])])]
          : []),
        // E4: os lançamentos do ABL do mês.
        ...(entry.rateio === 'ABL' && user?.permissions?.includes('abl:view')
          ? [el('p', {}, [el('a', { href: `/abl/meses/${encodeURIComponent(month)}`, 'data-link': '' }, ['Abrir ABL do mês'])])]
          : []),
        // E3: o mesmo para o G1+G2.
        ...(entry.rateio === 'G1G2' && user?.permissions?.includes('g1g2:view')
          ? [el('p', {}, [el('a', { href: `/g1g2/meses/${encodeURIComponent(month)}`, 'data-link': '' }, ['Abrir Energia G1+G2 do mês'])])]
          : []),
        // E5: o gerador e o lixo do mês.
        ...(entry.rateio === 'GERADOR' && user?.permissions?.includes('gerador:view')
          ? [el('p', {}, [el('a', { href: `/gerador/meses/${encodeURIComponent(month)}`, 'data-link': '' }, ['Abrir Gerador do mês'])])]
          : []),
        ...(entry.rateio === 'LIXO' && user?.permissions?.includes('lixo:view')
          ? [el('p', {}, [el('a', { href: `/lixo/meses/${encodeURIComponent(month)}`, 'data-link': '' }, ['Abrir Lixo orgânico do mês'])])]
          : []),
        ...(entry.ajustes === null
          ? []
          : [
              el('h3', {}, ['Ajustes']),
              adjustments.length === 0
                ? el('p', { class: 'pf-muted' }, ['Nenhum ajuste.'])
                : el(
                    'ul',
                    { class: 'pf-list-cards' },
                    adjustments.map((a) => adjustmentItem(data, entry, a)),
                  ),
            ]),
        // Revisão de 07/11/2026 (1.2): sem tipo de ajuste (o ABL, até a DA-74), o rateio não tem o formulário.
        ...(data.podeAjustar && entry.estado !== 'FECHADO' && entry.tiposAjuste.length > 0 ? [adjustmentForm(data, entry, clients)] : []),
      ]);
    });
    // E6: o painel de conferência do mês (ERRO bloqueia o fechamento).
    const panel = el('a', { href: `/conferencia/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button pf-button--view' }, [
      'Painel de conferência',
    ]);
    const documents = user?.permissions?.includes('demonstrativos:view')
      ? [
          el('a', { href: `/demonstrativos/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button pf-button--view' }, [
            'Demonstrativos',
          ]),
        ]
      : [];
    body.replaceChildren(el('div', { class: 'pf-detail-actions' }, [back(), panel, ...documents]), ...sections);
  })();

  return [title, status.node, body];
}
