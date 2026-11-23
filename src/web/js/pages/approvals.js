// "Aprovações" (dupla aprovação, K06; base: PeopleFlow b1): "Para eu decidir" e "Minhas solicitações" no grid padrão, e o
// detalhe do pedido com Aprovar/Reprovar. Sem regra de negócio: quem pode decidir, quem pediu não aprova e o motivo
// obrigatório são do servidor (a tela só não mostra o que ele diz que a pessoa não pode fazer).
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { createGrid } from '../components/grid.js';
import { requestJson } from '../api.js';

const LISTS = Object.freeze({
  decidir: { path: '/aprovacoes', label: 'Para eu decidir', empty: 'Nenhum pedido esperando a sua decisão.' },
  minhas: { path: '/aprovacoes/minhas', label: 'Minhas solicitações', empty: 'Você ainda não enviou nenhuma alteração para aprovação.' },
});

/** Abas das listas (links: cada lista tem o próprio endereço); quem não aprova só tem "Minhas solicitações". */
function tabs(current, keys) {
  const links = keys.map((key) => {
    const { path, label } = LISTS[key];
    return el('a', { href: path, 'data-link': '', class: 'pf-tab', ...(key === current ? { 'aria-current': 'page' } : {}) }, [label]);
  });
  return el('nav', { class: 'pf-tabs', 'aria-label': 'Listas de aprovação' }, links);
}

/**
 * E9.2 (defeito do Pedro, 19/11/2026): quem não decide nenhum pedido (nenhuma permissão "aprovar") abre "Aprovações" e vê
 * direto as próprias solicitações com a situação de cada uma, com um aviso claro. Só a tela: a API continua decidindo o
 * que cada um vê ("Para eu decidir" volta vazio para quem não aprova).
 */
const approvesSomething = (user) => (user?.permissions ?? []).some((permission) => permission.endsWith(':approve'));

/** E9.4.1 (DA-83): o aviso da autoaprovação da homologação (na lista e no pedido). */
const ENVIRONMENT_WAIT_MS = 5_000;

export const SELF_APPROVAL_TITLE = 'Aprovação pelo próprio solicitante (homologação)';
const selfApprovalNotice = (text) =>
  el('p', { class: 'pf-d10 pf-self-approval', role: 'note' }, [el('strong', {}, [SELF_APPROVAL_TITLE]), `: ${text}`]);

/**
 * @param {'decidir'|'minhas'} requested
 * @param {{ user?: { permissions?: string[] }, environment?: Promise<{ autoaprovacao?: boolean }|null>, takeFlash?: Function }} [context]
 */
export function approvalsPage(requested, context = {}) {
  // E9.4.1: com a autoaprovação da homologação ligada, quem pediu decide os próprios pedidos (a API diz o que cada um pode).
  // A lista é montada uma vez só, depois da resposta do ambiente (revisão, M2); sem resposta em 5 s, vale a regra normal.
  const content = el('div', {}, [stateView('loading', 'Carregando…')]);
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), ENVIRONMENT_WAIT_MS));
  Promise.race([Promise.resolve(context.environment).catch(() => null), timeout]).then((environment) => {
    if (content.isConnected) content.replaceChildren(...listView(requested, context, environment?.autoaprovacao === true));
  });
  return [
    el('h1', {}, ['Aprovações']),
    // E9.4: o aviso de quem chega de outra tela (ex.: "Carga enviada para aprovação").
    createStatusRegion({ notice: context.takeFlash?.() ?? null }).node,
    content,
  ];
}

function listView(requested, context, selfApproval) {
  const approver = selfApproval || approvesSomething(context.user);
  const list = approver ? requested : 'minhas';
  return [
    selfApproval
      ? selfApprovalNotice(
          'em geral, você pode aprovar os pedidos que você mesmo fez, em "Para eu decidir" (não os que afetam o seu próprio acesso). Cada decisão assim fica marcada no pedido e na trilha. Na produção, outra pessoa decide.',
        )
      : el('p', { class: 'pf-muted' }, [
          'Toda alteração passa por aprovação antes de valer. Quem pediu não pode aprovar o próprio pedido.',
        ]),
    ...(approver
      ? []
      : [
          el('p', { class: 'pf-d10', role: 'note' }, [
            'Você não aprova pedidos. Aqui ficam as alterações que você enviou e a situação de cada uma (pendente, aprovada ou reprovada).',
          ]),
        ]),
    tabs(list, approver ? Object.keys(LISTS) : ['minhas']),
    createGrid({
      endpoint: `/api/aprovacoes/${list}`,
      exportEndpoint: `/api/aprovacoes/${list}/exportar.csv`,
      label: { decidir: 'pedidos para decidir', minhas: 'minhas solicitações' }[list],
      singular: { decidir: 'pedido', minhas: 'solicitação' }[list],
      gender: list === 'minhas' ? 'f' : 'm',
      emptyText: LISTS[list].empty,
      rowAction: (item) =>
        el(
          'a',
          { href: `/aprovacoes/${encodeURIComponent(item.id)}`, 'data-link': '', class: 'pf-button pf-button--view pf-button--small' },
          ['Abrir', el('span', { class: 'pf-visually-hidden' }, [` ${item.oque}`])],
        ),
    }),
  ];
}

function changesList(changes) {
  if (changes.length === 0) return el('p', { class: 'pf-muted' }, ['Sem mudança nos campos da tela.']);
  const isCreation = changes.every((change) => change.antes === null);
  const list = el('dl', { class: 'pf-history-changes' });
  for (const change of changes) {
    list.append(
      el('dt', {}, [change.campo]),
      isCreation
        ? el('dd', {}, [change.depois])
        : el('dd', { class: 'pf-history-change' }, [
            el('span', { class: 'pf-history-from' }, [el('span', { class: 'pf-history-label' }, ['de ']), change.antes]),
            el('span', { class: 'pf-history-arrow', 'aria-hidden': 'true' }, [' → ']),
            el('span', { class: 'pf-history-to' }, [el('span', { class: 'pf-history-label' }, ['para ']), change.depois]),
          ]),
    );
  }

  return el('div', {}, [...(isCreation ? [el('p', { class: 'pf-history-note' }, ['Valores iniciais:'])] : []), list]);
}

/** Situação com marcador colorido e o texto (a cor nunca sozinha). */
const statusBadge = (tone, text) => el('span', { class: `pf-status pf-status--${tone}` }, [text]);

/** Onde abrir o registro alterado depois de aprovado. */
const TARGETS = Object.freeze({
  'access-profiles': ['/perfis', 'Abrir o perfil'],
  users: ['/usuarios', 'Abrir o usuário'],
});

/** @param {string} id @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function approvalDetailPage(id, { navigate, takeFlash }) {
  const title = el('h1', {}, ['Pedido de aprovação']);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando o pedido…')]);
  const back = () => el('a', { href: '/aprovacoes', 'data-link': '', class: 'pf-back-link' }, ['‹ Voltar às aprovações']);
  const reload = (notice) => navigate(`/aprovacoes/${encodeURIComponent(id)}`, { notice });

  async function load() {
    const { status: code, body: data } = await requestJson('GET', `/api/aprovacoes/${encodeURIComponent(id)}`);
    if (code !== 200) {
      const message =
        code === 404
          ? 'Pedido não encontrado. Só quem pediu e quem pode decidir o pedido o veem.'
          : (data?.error ?? 'Não foi possível carregar o pedido. Verifique a conexão e tente novamente.');
      body.replaceChildren(stateView(code === 404 ? 'notFound' : 'error', message, [back()]));
      return;
    }

    title.textContent = data.oQue;
    const summary = el('dl', { class: 'pf-details' });
    for (const [label, value] of [
      ['Operação', data.operacao],
      ['Situação', statusBadge(data.situacao, data.situacaoRotulo)],
      ['Pedido por', data.pedidoPor ?? '—'],
      ['Pedido em', data.pedidoEm],
      ...(data.decididoEm ? [['Decidido em', data.decididoEm]] : []),
      ...(data.motivo ? [['Motivo da reprovação', data.motivo]] : []),
    ]) {
      summary.append(el('dt', {}, [label]), el('dd', {}, [value]));
    }

    const steps = el(
      'ol',
      { class: 'pf-approval-steps' },
      data.etapas.map((step) =>
        el('li', {}, [
          el('strong', {}, [step.aprovador]),
          ': ',
          statusBadge(step.situacao, step.decisao),
          ...(step.por ? [` por ${step.por}`] : []),
          ...(step.quando ? [` em ${step.quando}`] : []),
          ...(step.autoaprovacao ? [' (aprovação pelo próprio solicitante)'] : []),
        ]),
      ),
    );

    const children = [
      el('div', { class: 'pf-detail-actions' }, [back()]),
      summary,
      el('h2', {}, ['O que muda']),
      changesList(data.mudancas),
      el('h2', {}, ['Quem aprova']),
      steps,
    ];
    if (data.eventos.length > 0) {
      children.push(
        el('h2', {}, ['Decisões']),
        el(
          'ul',
          { class: 'pf-approval-events' },
          data.eventos.map((event) =>
            el('li', {}, [
              event.oQue,
              ...(event.por ? [` — ${event.por}`] : []),
              ` em ${event.quando}`,
              ...(event.autoaprovacao ? [' (aprovação pelo próprio solicitante)'] : []),
              ...(event.motivo ? [`. Motivo: ${event.motivo}`] : []),
            ]),
          ),
        ),
      );
    }

    if (data.autoaprovacao) {
      children.push(
        selfApprovalNotice(
          'você fez este pedido e pode decidi-lo, porque a autoaprovação da homologação está ligada. Cada decisão fica marcada no pedido e na trilha. Na produção, outra pessoa decide.',
        ),
      );
    } else if (data.souSolicitante && data.situacao === 'pendente') {
      children.push(el('p', { class: 'pf-d10', role: 'note' }, ['Você pediu esta alteração: outra pessoa precisa decidir.']));
    }

    const target = TARGETS[data.modulo];
    if (target && data.registro && data.situacao === 'aprovada') {
      children.push(el('p', {}, [el('a', { href: `${target[0]}/${encodeURIComponent(data.registro)}`, 'data-link': '' }, [target[1]])]));
    }

    if (data.podeDecidir) children.push(decisionActions(data));
    body.replaceChildren(...children);
  }

  /** Decisão no pedido; 200 recarrega com o aviso, senão devolve o erro para o diálogo. */
  async function decide(payload) {
    status.clear();
    const { status: code, body: result } = await requestJson('POST', `/api/aprovacoes/${encodeURIComponent(id)}/decisao`, payload);
    if (code === 200) {
      reload(
        result.situacao === 'aprovada'
          ? 'Pedido aprovado. A alteração foi aplicada e registrada na trilha.'
          : result.situacao === 'reprovada'
            ? 'Pedido reprovado. Nada foi alterado.'
            : 'Sua aprovação foi registrada. O pedido segue para a próxima etapa.',
      );
      return { ok: true };
    }

    return { ok: false, code, field: result?.campo ?? null, error: result?.error ?? 'Não foi possível registrar agora. Tente novamente.' };
  }

  /** Aprovar (confirmação) e Reprovar (motivo obrigatório). Esc cancela e o foco volta ao botão. */
  function decisionActions(data) {
    const approve = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Aprovar']);
    const reject = el('button', { type: 'button', class: 'pf-button pf-button--danger' }, ['Reprovar']);

    const approveMessage = el('div', { class: 'pf-dialog-message' });
    const approveYes = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, ['Aprovar']);
    const approveNo = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
    const approveDialog = el('dialog', { class: 'pf-dialog', 'aria-labelledby': 'pf-aprovar-titulo' }, [
      el('h2', { id: 'pf-aprovar-titulo' }, ['Aprovar este pedido?']),
      el('p', {}, ['Se esta for a última aprovação, a alteração é aplicada agora e fica registrada na trilha com o seu nome.']),
      approveMessage,
      el('div', { class: 'pf-dialog-actions' }, [approveNo, approveYes]),
    ]);
    approve.addEventListener('click', () => {
      approveMessage.replaceChildren();
      approveDialog.showModal();
      approveNo.focus();
    });
    approveNo.addEventListener('click', () => approveDialog.close());
    approveDialog.addEventListener('close', () => approve.focus());
    approveYes.addEventListener('click', async () => {
      approveYes.disabled = true;
      const outcome = await decide({ decisao: 'aprovar', versao: data.versao });
      approveYes.disabled = false;
      if (!outcome.ok) approveMessage.replaceChildren(stateView('error', outcome.error));
    });

    const reason = el('textarea', { id: 'pf-reprovar-motivo', rows: '3', maxlength: '500', 'aria-describedby': 'pf-reprovar-motivo-erro' });
    const reasonError = el('p', { id: 'pf-reprovar-motivo-erro', class: 'pf-field-error', hidden: '' });
    const rejectMessage = el('div', { class: 'pf-dialog-message' });
    const rejectYes = el('button', { type: 'button', class: 'pf-button pf-button--danger' }, ['Reprovar']);
    const rejectNo = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
    const rejectDialog = el('dialog', { class: 'pf-dialog', 'aria-labelledby': 'pf-reprovar-titulo' }, [
      el('h2', { id: 'pf-reprovar-titulo' }, ['Reprovar este pedido?']),
      el('p', {}, ['Nada é alterado. Quem pediu vê o motivo.']),
      el('div', { class: 'pf-field' }, [el('label', { for: reason.id }, ['Motivo da reprovação']), reason, reasonError]),
      rejectMessage,
      el('div', { class: 'pf-dialog-actions' }, [rejectNo, rejectYes]),
    ]);
    const clearError = () => {
      reasonError.hidden = true;
      reason.removeAttribute('aria-invalid');
    };
    reject.addEventListener('click', () => {
      rejectMessage.replaceChildren();
      clearError();
      rejectDialog.showModal();
      reason.focus();
    });
    reason.addEventListener('input', clearError);
    rejectNo.addEventListener('click', () => rejectDialog.close());
    rejectDialog.addEventListener('close', () => reject.focus());
    rejectYes.addEventListener('click', async () => {
      rejectYes.disabled = true;
      const outcome = await decide({ decisao: 'reprovar', motivo: reason.value, versao: data.versao });
      rejectYes.disabled = false;
      if (outcome.ok) return;
      if (outcome.code === 400 && (!outcome.field || outcome.field === 'motivo')) {
        reasonError.textContent = outcome.error;
        reasonError.hidden = false;
        reason.setAttribute('aria-invalid', 'true');
        reason.focus();
      } else {
        rejectMessage.replaceChildren(stateView('error', outcome.error));
      }
    });

    return el('div', { class: 'pf-detail-actions pf-approval-actions' }, [approve, reject, approveDialog, rejectDialog]);
  }

  load();
  return [title, status.node, body];
}
