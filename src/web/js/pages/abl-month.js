// ABL do mês (E4, plano da E4, seções 3 a 6): os lançamentos do rateio por área — número OPS, valores de cada participante
// (base, após gross-up, negociado) e o comunicado de cada cliente — e o formulário de um lançamento novo: grupos marcados,
// participantes (vacância e "Outros" desmarcados, DA-21), grupo de origem quando o cliente está em mais de um, NF do cadastro
// (mudança com justificativa) e exceção de pagamento (com justificativa). Lançar e excluir sem fila; ALTERAR vai pela fila,
// com justificativa (DA-53). Só com o ABL do mês aberto ou em conferência. O servidor calcula e recusa (DA-19); a tela
// só mostra. DOM só com el().
import { el } from '../dom.js';
import { approvalRule } from '../components/approval-rule.js';
import { EXEMPLOS } from '../components/exemplos.js';
import { whereHint } from '../components/where-hint.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { field, select } from '../components/rows.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { requestJson } from '../api.js';
import { comMilhar } from '../compartilhado/numero-ptbr.js';
import { mailtoLink } from '../mailto.js';
import { groupLabel } from '../group-label.js';
import { impostoSugerido } from '../imposto-sugerido.js';

const monthText = (month) => `${month.slice(5)}/${month.slice(0, 4)}`;
const dateText = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * @param {string} month AAAA-MM
 * @param {{ navigate: Function, takeFlash: () => string|null }} context
 */
export function ablMonthPage(month, { navigate, takeFlash, user }) {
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

  /**
   * C4 (E9.1): "Abrir no e-mail" — link mailto: com os contatos cadastrados do cliente (quem não vê contatos abre sem
   * destinatário), o assunto e o comunicado; abre no programa de e-mail da pessoa, que anexa o PDF e envia. Nada é enviado
   * pelo Pulso (DA-29). Os contatos são lidos quando "Comunicados" é aberto (load). Link longo demais (mais de ~1.800
   * caracteres codificados): o mailto: leva só destinatários e assunto, e "Copiar comunicado" põe o texto na área de
   * transferência para colar no corpo (Bruno, 18/11/2026).
   */
  function openInEmail(l, p, textarea) {
    const subject = `Rateio ABL ${monthText(month)} — ${l.numero} — ${p.clienteNome}`;
    const status = el('p', { class: 'pf-field-hint', role: 'status', 'aria-live': 'polite' });
    const link = el('a', { class: 'pf-button pf-button--small', href: '#' }, [
      'Abrir no e-mail',
      el('span', { class: 'pf-visually-hidden' }, [` — ${p.clienteNome}`]),
    ]);
    const copy = el('button', { type: 'button', class: 'pf-button pf-button--small' }, [
      'Copiar comunicado',
      el('span', { class: 'pf-visually-hidden' }, [` — ${p.clienteNome}`]),
    ]);
    copy.addEventListener('click', async () => {
      let copied;
      try {
        await navigator.clipboard.writeText(p.comunicado);
        copied = true;
      } catch {
        // sem a API (ou sem permissão): seleciona o texto do campo e usa a cópia do navegador
        textarea.focus();
        textarea.select();
        copied = document.execCommand?.('copy') === true;
      }

      status.textContent = copied
        ? 'Comunicado copiado: cole no corpo do e-mail (Ctrl+V).'
        : 'Não foi possível copiar: selecione o texto do campo acima e copie (Ctrl+C).';
    });
    const show = (mail) => {
      link.setAttribute('href', mail.href);
      copy.hidden = mail.withBody;
      status.textContent = [
        mail.recipients > 0
          ? `${mail.recipients} contato(s) do cadastro no "Para".`
          : 'Sem contato cadastrado (ou sem acesso aos contatos): preencha o "Para" no e-mail.',
        ...(mail.withBody ? [] : ['Comunicado longo: o e-mail abre só com o assunto; use "Copiar comunicado" e cole no corpo.']),
        'Anexe o PDF do demonstrativo antes de enviar.',
      ].join(' ');
    };
    show(mailtoLink({ subject, body: p.comunicado }));
    const load = async () => {
      let to = [];
      const { status: code, body: client } = await requestJson('GET', `/api/clientes/${encodeURIComponent(p.cliente)}`);
      if (code === 200 && Array.isArray(client?.contatos)) to = client.contatos.map((contact) => contact.email);
      show(mailtoLink({ to, subject, body: p.comunicado }));
    };
    return { nodes: [el('div', { class: 'pf-form-actions' }, [link, copy]), status], load };
  }

  /** Os comunicados do lançamento; com "Abrir no e-mail" (C4), cujos contatos carregam ao abrir, uma vez. */
  function communiques(l, removed) {
    const emails = [];
    const box = el('details', { class: 'pf-disclosure' }, [
      el('summary', {}, ['Comunicados', el('span', { class: 'pf-visually-hidden' }, [` de ${l.numero}`])]),
      ...l.participantes.map((p) => {
        const id = `pf-abl-comunicado-${l.id}-${p.cliente}`;
        const text = p.comunicado ? el('textarea', { id, readonly: '', rows: '8' }, [p.comunicado]) : null;
        const email = p.comunicado && !removed ? openInEmail(l, p, text) : null;
        if (email) emails.push(email);
        return el('div', { class: 'pf-field' }, [
          el('label', { for: id }, [`Comunicado — ${p.clienteNome}`]),
          text ?? el('p', { class: 'pf-muted', id }, ['Sem modelo do comunicado vigente no mês (veja "Cadastros do ABL").']),
          ...(email ? email.nodes : []),
        ]);
      }),
    ]);
    let loaded = false;
    box.addEventListener('toggle', () => {
      if (!box.open || loaded) return;
      loaded = true;
      for (const email of emails) email.load();
    });
    return box;
  }

  /** Um lançamento: cabeçalho, participantes com os valores, comunicados e "Excluir". */
  function card(l, canEdit) {
    const removed = l.situacao === 'excluido';
    const children = [
      el('p', { class: 'pf-list-card-title' }, [
        `${l.numero} — ${l.descricao}`,
        ...(removed ? [' · ', el('span', { class: 'pf-status pf-status--reprovada' }, ['Excluído'])] : []),
      ]),
      el('p', { class: 'pf-muted' }, [`${dateText(l.data)} · ${l.grupos.map(groupLabel).join(' + ')} · tx adm. ${l.txAdm}%`]),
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
            ` (${groupLabel({ nome: p.grupoNome, codigo: p.grupoCodigo })}${p.pctFixo ? `, ${p.pctFixo}% fixo` : `, ${comMilhar(p.area)} m²`}) · ${p.participacao}% · base R$ ${p.valorBase} → R$ ${p.valorFinal}`,
            p.emiteNf ? ` · NF ${p.pctImposto}%` : ' · sem NF',
            ...(p.valorNegociado ? [` · negociado: ${p.justificativaExcecao}`] : []),
            ...(p.justificativaNf ? [` · NF mudada: ${p.justificativaNf}`] : []),
          ]),
        ),
      ),
      communiques(l, removed),
    ];
    if (canEdit && !removed) {
      // DA-53: alterar sem excluir e relançar; o formulário (com os candidatos do mês) carrega ao abrir.
      const edit = el('details', { class: 'pf-disclosure' }, [
        el('summary', {}, ['Alterar lançamento', el('span', { class: 'pf-visually-hidden' }, [` ${l.numero}`])]),
      ]);
      let loaded = false;
      edit.addEventListener('toggle', async () => {
        if (!edit.open || loaded) return;
        loaded = true;
        const placeholder = stateView('loading', 'Carregando o formulário…');
        edit.append(placeholder);
        placeholder.replaceWith(await lancamentoForm(l));
      });
      children.push(edit);
      const { button, dialog } = reasonDialog({
        id: `pf-abl-excluir-${l.id}`,
        buttonLabel: 'Excluir lançamento',
        buttonClass: 'pf-button--danger pf-button--small',
        heading: `Excluir ${l.numero}?`,
        text: 'Nada é apagado: o lançamento fica como excluído, com o motivo, e o número não volta a ser usado.',
        label: 'Motivo',
        placeholder: EXEMPLOS.motivo,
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
  const newForm = () => lancamentoForm();

  /**
   * Formulário do lançamento: novo (POST, sem fila) ou alteração de um existente (DA-53: PUT pela fila, com justificativa),
   * já preenchido. No erro de um campo, o foco vai a ele — inclusive a justificativa do cliente com erro, abrindo a linha.
   * @param {object|null} existing o lançamento da lista (alteração) ou null (novo)
   */
  async function lancamentoForm(existing = null) {
    const ids = existing ? `pf-abl-e${existing.id}` : 'pf-abl';
    const formStatus = existing ? createStatusRegion() : status;
    const base = await requestJson('GET', `/api/abl/meses/${encodeURIComponent(month)}/candidatos`);
    const options = base.status === 200 ? base.body : { grupos: [], txAdmPadrao: '' };
    const input = (id, value = '', attributes = {}) => el('input', { id, type: 'text', value, ...attributes });
    const descricao = input(`${ids}-descricao`, existing?.descricao ?? '', { maxlength: '200' });
    const data = el('input', {
      id: `${ids}-data`,
      type: 'date',
      value: existing?.data ?? `${month}-01`,
      min: `${month}-01`,
      max: `${month}-31`,
    });
    const valorTotal = input(`${ids}-valor`, existing?.valorTotal ?? '', { inputmode: 'decimal' });
    const txAdm = input(`${ids}-txadm`, existing?.txAdm ?? options.txAdmPadrao, { inputmode: 'decimal' });
    const justificativa = existing ? input(`${ids}-justificativa`, '', { maxlength: '500', placeholder: EXEMPLOS.alteracaoAbl }) : null;
    const marked = new Set((existing?.grupos ?? []).map((g) => g.id));
    // Revisão da E6 (M3): na alteração, o grupo do lançamento que ficou inativo continua na lista (marcado), senão os
    // participantes dele sumiriam do pedido sem a pessoa tirar.
    const inactiveOwn = (existing?.grupos ?? [])
      .filter((g) => !options.grupos.some((o) => o.id === g.id))
      .map((g) => ({ id: g.id, codigo: g.codigo, nome: `${groupLabel(g)} (inativo)` }));
    const groupBoxes = [...options.grupos, ...inactiveOwn].map((g) =>
      el('div', { class: 'pf-picker-option' }, [
        el('input', { id: `${ids}-grupo-${g.id}`, type: 'checkbox', value: g.id, ...(marked.has(g.id) ? { checked: '' } : {}) }),
        el('label', { for: `${ids}-grupo-${g.id}` }, [groupLabel(g)]),
      ]),
    );
    // Na alteração, a primeira lista de candidatos marca e preenche quem já participa; depois, vale o que a pessoa mexer.
    let prefill = existing ? new Map(existing.participantes.map((p) => [p.cliente, p])) : null;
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

      const previous = prefill;
      prefill = null;
      rows = reply.candidatos.map((c, index) => {
        const prefix = `${ids}-p${index}`;
        const was = previous?.get(c.cliente) ?? null;
        const checked = previous ? Boolean(was) : c.marcado;
        const marcado = el('input', { id: `${prefix}-marcado`, type: 'checkbox', ...(checked ? { checked: '' } : {}) });
        const grupo = select(
          `${prefix}-grupo`,
          c.grupos.map((g) => ({
            valor: g.grupo,
            rotulo: `${groupLabel(g)} — ${g.pctFixo ? `${g.pctFixo}% fixo` : `${comMilhar(g.area)} m²`}`,
          })),
          was && c.grupos.some((g) => g.grupo === was.grupo) ? was.grupo : c.grupos[0].grupo,
        );
        const nf = was ? was.emiteNf : c.emiteNf;
        const emiteNf = el('input', { id: `${prefix}-nf`, type: 'checkbox', ...(nf ? { checked: '' } : {}) });
        const pctImposto = input(`${prefix}-imposto`, was?.emiteNf ? (was.pctImposto ?? '') : c.pctImposto, { inputmode: 'decimal' });
        // Item 18: marcar NF com o % vazio sugere o imposto padrão do mês (parâmetro); o que foi digitado fica.
        emiteNf.addEventListener('change', () => {
          pctImposto.value = impostoSugerido({ checked: emiteNf.checked, current: pctImposto.value, padrao: reply.impostoPadrao });
        });
        const justificativaNf = input(`${prefix}-jnf`, was?.justificativaNf ?? '', { maxlength: '500', placeholder: EXEMPLOS.nfAbl });
        const valorNegociado = input(`${prefix}-negociado`, was?.valorNegociado ?? '', { inputmode: 'decimal' });
        const justificativaExcecao = input(`${prefix}-jexc`, was?.justificativaExcecao ?? '', {
          maxlength: '500',
          placeholder: EXEMPLOS.excecaoAbl,
        });
        const exception = el('details', { class: 'pf-disclosure', ...(was?.valorNegociado || was?.justificativaNf ? { open: '' } : {}) }, [
          el('summary', {}, ['Exceção de pagamento ou NF diferente', el('span', { class: 'pf-visually-hidden' }, [` — ${c.clienteNome}`])]),
          field(valorNegociado, 'Valor negociado (R$)'),
          field(justificativaExcecao, 'Justificativa da exceção'),
          el('div', { class: 'pf-picker-option' }, [emiteNf, el('label', { for: emiteNf.id }, ['Emite NF neste lançamento'])]),
          field(pctImposto, '% de imposto'),
          field(justificativaNf, 'Justificativa da NF diferente do cadastro'),
        ]);
        const node = el('fieldset', { class: 'pf-row' }, [
          el('legend', {}, [c.clienteNome]),
          el('div', { class: 'pf-picker-option' }, [marcado, el('label', { for: marcado.id }, ['Participa'])]),
          ...(c.grupos.length > 1
            ? [field(grupo, 'Grupo de origem (a área usada)')]
            : [
                el('p', { class: 'pf-muted' }, [
                  c.grupos[0].pctFixo ? `${c.grupos[0].pctFixo}% fixo` : `${comMilhar(c.grupos[0].area)} m² (${groupLabel(c.grupos[0])})`,
                ]),
              ]),
          el('p', { class: 'pf-muted' }, [c.emiteNf ? `Emite NF (${c.pctImposto}%, do cadastro)` : 'Não emite NF (do cadastro)']),
          exception,
        ]);
        return { c, node, exception, marcado, grupo, emiteNf, pctImposto, justificativaNf, valorNegociado, justificativaExcecao };
      });
      participantsBox.replaceChildren(
        ...(rows.length ? rows.map((r) => r.node) : [el('p', { class: 'pf-muted' }, ['Nenhum cliente com área nos grupos marcados.'])]),
      );
    }

    for (const box of groupBoxes) box.firstChild.addEventListener('change', loadCandidates);
    if (existing) await loadCandidates();
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, [
      existing ? 'Enviar a alteração para aprovação' : 'Lançar',
    ]);
    const form = el('form', { class: 'pf-form', novalidate: '' }, [
      ...(existing ? [formStatus.node] : []),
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
      ...(existing
        ? [
            field(justificativa, 'Justificativa da alteração', [
              'A alteração vai para aprovação (',
              approvalRule(),
              '); até lá, o lançamento fica como está.',
            ]),
          ]
        : []),
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    const sent = () => rows.filter((r) => r.marcado.checked);
    /** Campo do erro do servidor: "descricao" ou "participantes.N.campo" (N = posição entre os participantes enviados). */
    function controlOf(campo) {
      const top = { descricao, data, valorTotal, txAdm, justificativa, grupos: groupBoxes[0]?.firstChild };
      if (top[campo]) return top[campo];
      const match = /^participantes\.(\d+)\.(\w+)$/.exec(campo ?? '');
      const row = match ? sent()[Number(match[1])] : null;
      if (!row) return null;
      const control = { cliente: row.marcado, grupo: row.grupo }[match[2]] ?? row[match[2]] ?? null;
      if (control && row.exception.contains(control)) row.exception.open = true;
      return control;
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      formStatus.clear();
      for (const control of form.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid');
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
        participantes: sent().map((r) => ({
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
      const { status: result, body: reply } = existing
        ? await requestJson('PUT', `/api/abl/lancamentos/${encodeURIComponent(existing.id)}`, {
            ...payload,
            justificativa: justificativa.value,
            versao: existing.versao,
          })
        : await requestJson('POST', '/api/abl/lancamentos', payload);
      save.disabled = false;
      if (result === 200 && existing) {
        if (reply.semMudanca) formStatus.error('Nada mudou no lançamento: não há o que enviar.');
        else navigate(path, { notice: `${existing.numero} alterado.` });
        return;
      }

      if (result === 200) {
        navigate(path, { notice: `Lançamento ${reply.numero} gravado.` });
        return;
      }

      if (result === 202) {
        // QA da E6 (parte 2): um link para o pedido, em vez do código dele.
        navigate(path, {
          notice: [
            `Alteração de ${existing.numero} enviada para aprovação. `,
            el('a', { href: `/aprovacoes/${encodeURIComponent(reply.aprovacao)}`, 'data-link': '' }, ['Ver o pedido']),
          ],
        });
        return;
      }

      const control = result === 400 && reply?.campo ? controlOf(reply.campo) : null;
      if (control) {
        formStatus.fieldErrors({
          errors: [{ campo: reply.campo, mensagem: reply.error }],
          inputs: { [reply.campo]: control },
          idOf: () => control.id,
          fallback: reply.error,
        });
        return;
      }

      const fallback = existing ? 'Não foi possível enviar a alteração.' : 'Não foi possível lançar.';
      formStatus.error(result === 0 ? 'Não foi possível conectar ao servidor.' : (reply?.error ?? fallback));
    });
    if (existing) return form;
    return el('details', { class: 'pf-disclosure' }, [el('summary', {}, ['Novo lançamento']), form]);
  }

  return [
    title,
    whereHint(
      [
        {
          text: 'Se o cliente emite NF e o % de imposto ficam no cadastro do cliente (Clientes → o cliente → Fiscal, com vigência). Neste mês, cada lançamento pode usar outra regra em "Exceção de pagamento ou NF diferente".',
          href: '/clientes',
          link: 'Abrir os clientes',
          permission: 'clients:view',
        },
      ],
      user,
    ),
    status.node,
    body,
  ];
}
