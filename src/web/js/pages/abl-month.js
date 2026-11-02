// ABL do mês (E4, plano da E4, seções 3 a 6): os lançamentos do rateio por área — número OPS, valores de cada participante
// (base, após gross-up, negociado) e o comunicado de cada cliente — e o formulário de um lançamento novo: grupos marcados,
// participantes (vacância e "Outros" desmarcados, DA-21), grupo de origem quando o cliente está em mais de um, NF do cadastro
// (mudança com justificativa) e exceção de pagamento (com justificativa). Sem fila; só com o ABL do mês aberto ou em
// conferência. O servidor calcula e recusa (DA-19); a tela só mostra. DOM só com el().
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { field, select } from '../components/rows.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { requestJson } from '../api.js';
import { comMilhar } from '../compartilhado/numero-ptbr.js';

const monthText = (month) => `${month.slice(5)}/${month.slice(0, 4)}`;
const dateText = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * @param {string} month AAAA-MM
 * @param {{ navigate: Function, takeFlash: () => string|null }} context
 */
export function ablMonthPage(month, { navigate, takeFlash }) {
  const title = el('h1', {}, [`ABL — ${monthText(month)}`]);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando os lançamentos do mês…')]);
  const path = `/abl/meses/${encodeURIComponent(month)}`;
  const back = () =>
    el('a', { href: `/competencias/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button' }, ['Voltar à competência']);

  (async () => {
    const { status: code, body: data } = await requestJson('GET', `/api/abl/meses/${encodeURIComponent(month)}/lancamentos`);
    if (code !== 200) {
      body.replaceChildren(stateView(code === 403 ? 'denied' : 'error', data?.error ?? 'Não foi possível carregar.', [back()]));
      return;
    }

    const nodes = [el('div', { class: 'pf-detail-actions' }, [back()])];
    if (!data.podeEditar) {
      nodes.push(
        el('p', { class: 'pf-d10', role: 'note' }, [
          'Só consulta: o ABL deste mês está fechado, com fechamento pendente, ou você não lança no ABL.',
        ]),
      );
    } else {
      nodes.push(await newForm());
    }

    nodes.push(el('h2', { id: 'pf-abl-lancamentos' }, ['Lançamentos do mês']));
    nodes.push(
      data.lancamentos.length
        ? el(
            'ul',
            { class: 'pf-list-cards', 'aria-labelledby': 'pf-abl-lancamentos' },
            data.lancamentos.map((l) => card(l, data.podeEditar)),
          )
        : el('p', { class: 'pf-muted' }, ['Nenhum lançamento neste mês.']),
    );
    body.replaceChildren(...nodes);
  })();

  /** Um lançamento: cabeçalho, participantes com os valores, comunicados e "Excluir". */
  function card(l, canEdit) {
    const removed = l.situacao === 'excluido';
    const children = [
      el('p', { class: 'pf-list-card-title' }, [
        `${l.numero} — ${l.descricao}`,
        ...(removed ? [' · ', el('span', { class: 'pf-status pf-status--reprovada' }, ['Excluído'])] : []),
      ]),
      el('p', { class: 'pf-muted' }, [`${dateText(l.data)} · ${l.grupos.map((g) => g.codigo).join(' + ')} · tx adm. ${l.txAdm}%`]),
      el('p', {}, [`Valor do serviço: R$ ${l.valorTotal} · Total a cobrar (com tx adm. e impostos): R$ ${l.totalFinal}`]),
      ...(removed ? [el('p', { class: 'pf-muted' }, [`Motivo da exclusão: ${l.motivoExclusao}`])] : []),
      ...(!removed && l.atual === false
        ? [
            el('p', { class: 'pf-d10', role: 'note' }, [
              'O cadastro (áreas ou NF) mudou depois deste lançamento: confira e lance de novo se for o caso.',
            ]),
          ]
        : []),
      el(
        'ul',
        {},
        l.participantes.map((p) =>
          el('li', {}, [
            el('strong', {}, [p.clienteNome]),
            ` (${p.grupoCodigo}${p.pctFixo ? `, ${p.pctFixo}% fixo` : `, ${comMilhar(p.area)} m²`}) · ${p.participacao}% · base R$ ${p.valorBase} → R$ ${p.valorFinal}`,
            p.emiteNf ? ` · NF ${p.pctImposto}%` : ' · sem NF',
            ...(p.valorNegociado ? [` · negociado: ${p.justificativaExcecao}`] : []),
            ...(p.justificativaNf ? [` · NF mudada: ${p.justificativaNf}`] : []),
          ]),
        ),
      ),
      el('details', { class: 'pf-disclosure' }, [
        el('summary', {}, ['Comunicados', el('span', { class: 'pf-visually-hidden' }, [` de ${l.numero}`])]),
        ...l.participantes.map((p) => {
          const id = `pf-abl-comunicado-${l.id}-${p.cliente}`;
          return el('div', { class: 'pf-field' }, [
            el('label', { for: id }, [`Comunicado — ${p.clienteNome}`]),
            p.comunicado
              ? el('textarea', { id, readonly: '', rows: '8' }, [p.comunicado])
              : el('p', { class: 'pf-muted', id }, ['Sem modelo do comunicado vigente no mês (veja "Cadastros do ABL").']),
          ]);
        }),
      ]),
    ];
    if (canEdit && !removed) {
      const { button, dialog } = reasonDialog({
        id: `pf-abl-excluir-${l.id}`,
        buttonLabel: 'Excluir lançamento',
        buttonClass: 'pf-button--danger pf-button--small',
        heading: `Excluir ${l.numero}?`,
        text: 'Nada é apagado: o lançamento fica como excluído, com o motivo, e o número não volta a ser usado.',
        label: 'Motivo',
        confirmLabel: 'Excluir',
        onConfirm: async (motivo) => {
          const { status: result, body: reply } = await requestJson('POST', `/api/abl/lancamentos/${encodeURIComponent(l.id)}/exclusao`, {
            motivo,
            versao: l.versao,
          });
          if (result === 200) {
            navigate(path, { notice: `${l.numero} excluído.` });
            return null;
          }

          return result === 0 ? 'Não foi possível conectar ao servidor.' : (reply?.error ?? 'Não foi possível excluir.');
        },
      });
      children.push(el('div', { class: 'pf-form-actions' }, [button, dialog]));
    }

    return el('li', { class: `pf-card pf-list-card${removed ? ' pf-list-card--removed' : ''}` }, children);
  }

  /** Formulário de um lançamento novo (recolhido). */
  async function newForm() {
    const base = await requestJson('GET', `/api/abl/meses/${encodeURIComponent(month)}/candidatos`);
    const options = base.status === 200 ? base.body : { grupos: [], txAdmPadrao: '' };
    const input = (id, value = '', attributes = {}) => el('input', { id, type: 'text', value, ...attributes });
    const descricao = input('pf-abl-descricao', '', { maxlength: '200' });
    const data = el('input', { id: 'pf-abl-data', type: 'date', value: `${month}-01`, min: `${month}-01`, max: `${month}-31` });
    const valorTotal = input('pf-abl-valor', '', { inputmode: 'decimal' });
    const txAdm = input('pf-abl-txadm', options.txAdmPadrao, { inputmode: 'decimal' });
    const groupBoxes = options.grupos.map((g) =>
      el('div', { class: 'pf-picker-option' }, [
        el('input', { id: `pf-abl-grupo-${g.id}`, type: 'checkbox', value: g.id }),
        el('label', { for: `pf-abl-grupo-${g.id}` }, [g.codigo]),
      ]),
    );
    const participantsBox = el('div', {}, [el('p', { class: 'pf-muted' }, ['Marque os grupos para ver os participantes.'])]);
    let rows = [];
    let loading = 0; // cada marcação conta; só a resposta da última monta a lista (marcar e desmarcar depressa)

    async function loadCandidates() {
      const current = ++loading;
      const marked = groupBoxes
        .map((box) => box.firstChild)
        .filter((box) => box.checked)
        .map((box) => box.value);
      if (marked.length === 0) {
        rows = [];
        participantsBox.removeAttribute('aria-busy');
        participantsBox.replaceChildren(el('p', { class: 'pf-muted' }, ['Marque os grupos para ver os participantes.']));
        return;
      }

      participantsBox.setAttribute('aria-busy', 'true');
      const { status: result, body: reply } = await requestJson(
        'GET',
        `/api/abl/meses/${encodeURIComponent(month)}/candidatos?grupos=${marked.map(encodeURIComponent).join(',')}`,
      );
      if (current !== loading) return; // chegou depois de outra marcação: descartada
      participantsBox.removeAttribute('aria-busy');
      if (result !== 200) {
        participantsBox.replaceChildren(stateView('error', reply?.error ?? 'Não foi possível carregar os participantes.'));
        return;
      }

      rows = reply.candidatos.map((c, index) => {
        const prefix = `pf-abl-p${index}`;
        const marcado = el('input', { id: `${prefix}-marcado`, type: 'checkbox', ...(c.marcado ? { checked: '' } : {}) });
        const grupo = select(
          `${prefix}-grupo`,
          c.grupos.map((g) => ({
            valor: g.grupo,
            rotulo: `${g.codigo} — ${g.pctFixo ? `${g.pctFixo}% fixo` : `${comMilhar(g.area)} m²`}`,
          })),
          c.grupos[0].grupo,
        );
        const emiteNf = el('input', { id: `${prefix}-nf`, type: 'checkbox', ...(c.emiteNf ? { checked: '' } : {}) });
        const pctImposto = input(`${prefix}-imposto`, c.pctImposto, { inputmode: 'decimal' });
        const justificativaNf = input(`${prefix}-jnf`, '', { maxlength: '500' });
        const valorNegociado = input(`${prefix}-negociado`, '', { inputmode: 'decimal' });
        const justificativaExcecao = input(`${prefix}-jexc`, '', { maxlength: '500' });
        const node = el('fieldset', { class: 'pf-row' }, [
          el('legend', {}, [c.clienteNome]),
          el('div', { class: 'pf-picker-option' }, [marcado, el('label', { for: marcado.id }, ['Participa'])]),
          ...(c.grupos.length > 1
            ? [field(grupo, 'Grupo de origem (a área usada)')]
            : [
                el('p', { class: 'pf-muted' }, [
                  c.grupos[0].pctFixo ? `${c.grupos[0].pctFixo}% fixo` : `${comMilhar(c.grupos[0].area)} m² (${c.grupos[0].codigo})`,
                ]),
              ]),
          el('p', { class: 'pf-muted' }, [c.emiteNf ? `Emite NF (${c.pctImposto}%, do cadastro)` : 'Não emite NF (do cadastro)']),
          el('details', { class: 'pf-disclosure' }, [
            el('summary', {}, [
              'Exceção de pagamento ou NF diferente',
              el('span', { class: 'pf-visually-hidden' }, [` — ${c.clienteNome}`]),
            ]),
            field(valorNegociado, 'Valor negociado (R$)'),
            field(justificativaExcecao, 'Justificativa da exceção'),
            el('div', { class: 'pf-picker-option' }, [emiteNf, el('label', { for: emiteNf.id }, ['Emite NF neste lançamento'])]),
            field(pctImposto, '% de imposto'),
            field(justificativaNf, 'Justificativa da NF diferente do cadastro'),
          ]),
        ]);
        return { c, node, marcado, grupo, emiteNf, pctImposto, justificativaNf, valorNegociado, justificativaExcecao };
      });
      participantsBox.replaceChildren(
        ...(rows.length ? rows.map((r) => r.node) : [el('p', { class: 'pf-muted' }, ['Nenhum cliente com área nos grupos marcados.'])]),
      );
    }

    for (const box of groupBoxes) box.firstChild.addEventListener('change', loadCandidates);
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Lançar']);
    const form = el('form', { class: 'pf-form', novalidate: '' }, [
      field(descricao, 'Descrição do serviço'),
      field(data, 'Data'),
      field(valorTotal, 'Valor total (R$)'),
      field(txAdm, 'Taxa adm. (%)', 'Vem do parâmetro vigente; pode ser mudada neste lançamento.'),
      el('fieldset', { class: 'pf-rows' }, [el('legend', {}, ['Grupos de referência']), ...groupBoxes]),
      el('h3', {}, ['Participantes']),
      participantsBox,
      el('p', { class: 'pf-d10', role: 'note' }, [
        'O servidor calcula: fixos, área, gross-up (tx adm. e imposto) e exceções; recusa o que não fecha.',
      ]),
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      status.clear();
      save.disabled = true;
      const payload = {
        descricao: descricao.value,
        data: data.value,
        valorTotal: valorTotal.value,
        txAdm: txAdm.value,
        grupos: groupBoxes
          .map((box) => box.firstChild)
          .filter((box) => box.checked)
          .map((box) => box.value),
        participantes: rows
          .filter((r) => r.marcado.checked)
          .map((r) => ({
            cliente: r.c.cliente,
            grupo: r.grupo.value,
            // NF e % de imposto sempre vão; o servidor compara com o cadastro e exige justificativa se mudou (revisão da E4, M4).
            emiteNf: r.emiteNf.checked,
            pctImposto: r.pctImposto.value,
            justificativaNf: r.justificativaNf.value,
            ...(r.valorNegociado.value.trim()
              ? { valorNegociado: r.valorNegociado.value, justificativaExcecao: r.justificativaExcecao.value }
              : {}),
          })),
      };
      const { status: result, body: reply } = await requestJson('POST', '/api/abl/lancamentos', payload);
      save.disabled = false;
      if (result === 200) {
        navigate(path, { notice: `Lançamento ${reply.numero} gravado.` });
        return;
      }

      status.error(result === 0 ? 'Não foi possível conectar ao servidor.' : (reply?.error ?? 'Não foi possível lançar.'));
    });
    return el('details', { class: 'pf-disclosure' }, [el('summary', {}, ['Novo lançamento']), form]);
  }

  return [title, status.node, body];
}
