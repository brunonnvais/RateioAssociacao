// Cadastros do G3 (E2, plano da E2, seção 3): linhas do espelho da fatura ENEL, categorias de custo e relógios. Só a
// estrutura; os valores são do mês. O PAPEL de cada item é o que o cálculo usa (nunca o nome). Criar e editar viram pedido
// de aprovação (o gestor decide, DA-41) e a tela leva ao pedido. DA-49: cada alteração é uma vigência nova (a partir de um
// mês, com justificativa); a vigência ainda não usada em mês fechado do G3 pode ser cancelada.
import { el } from '../dom.js';
import { approvalRule } from '../components/approval-rule.js';
import { EXEMPLOS } from '../components/exemplos.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { field, monthInput, periodText, select } from '../components/rows.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { requestJson } from '../api.js';
import { comMilhar } from '../compartilhado/numero-ptbr.js';
import { faltasParaArea } from '../abl-area-vazia.js';

const SENT = 'Enviado para aprovação. O cadastro só muda depois de aprovado (acompanhe em "Aprovações").';
const SENT_CANCEL = 'Enviado para aprovação. A vigência só é cancelada depois de aprovada (acompanhe em "Aprovações").';
const NO_ROLE = { valor: '', rotulo: 'Nenhum' };
const labelOf = (options, value, empty = '—') => options.find((option) => option.valor === (value ?? ''))?.rotulo ?? empty;

const MODEL_TYPE_OPTIONS = [
  { valor: 'REALIZADO', rotulo: 'Serviço realizado' },
  { valor: 'PROGRAMADO', rotulo: 'Serviço programado (aviso prévio)' },
];
const modelTypeLabel = (tipo) => MODEL_TYPE_OPTIONS.find((o) => o.valor === tipo)?.rotulo ?? 'Serviço realizado';

/** Os campos de cada tipo: [chave do corpo, rótulo, controle a partir do valor atual]. */
function fieldsOf(type, options, clients, item, prefix, start, nextOrder) {
  const text = (key, value, attributes = {}) => el('input', { id: `${prefix}-${key}`, type: 'text', value: value ?? '', ...attributes });
  const check = (key, checked) => el('input', { id: `${prefix}-${key}`, type: 'checkbox', ...(checked ? { checked: '' } : {}) });
  const common = [
    ['nome', 'Nome', text('nome', item?.nome, { maxlength: '80' })],
    // QA da E4 na tela, defeito 6: no item novo, a ordem já vem com o próximo número da lista.
    ['ordem', 'Ordem na lista', text('ordem', item?.ordem ?? nextOrder, { inputmode: 'numeric', maxlength: '3' })],
  ];
  const vigencia = [
    ['inicio', 'Vale a partir de (mês)', monthInput(`${prefix}-inicio`, start)],
    [
      'justificativa',
      'Justificativa',
      el('textarea', { id: `${prefix}-justificativa`, maxlength: '500', rows: '2', placeholder: EXEMPLOS.cadastro }),
    ],
  ];
  const active = ['ativo', 'Ativo', check('ativo', item ? item.ativo : true)];
  if (type === 'areas') {
    // E4 (ABL): o par cliente × grupo identifica a área; área m² OU % fixo (DA-21); "marcado por padrão" no lançamento.
    return [
      ['cliente', 'Cliente', select(`${prefix}-cliente`, clients, item?.cliente ?? '', 'Escolha o cliente')],
      ['grupo', 'Grupo', select(`${prefix}-grupo`, options.grupos, item?.grupo ?? '', 'Escolha o grupo')],
      ['area', 'Área (m² ABL)', text('area', item?.area, { inputmode: 'decimal' })],
      ['pctFixo', '% fixo (no lugar da área)', text('pctFixo', item?.pctFixo, { inputmode: 'decimal' })],
      ['marcadoPorPadrao', 'Entra marcado no lançamento', check('marcadoPorPadrao', item ? item.marcadoPorPadrao : true)],
      ['ordem', 'Ordem na lista', text('ordem', item?.ordem ?? nextOrder ?? 1, { inputmode: 'numeric', maxlength: '3' })],
      active,
      ...vigencia,
    ];
  }

  if (type === 'modelos') {
    return [
      ...common,
      // NSI-28 (SIGA v39.51): um modelo ativo por tipo — o do serviço realizado e o do programado (aviso prévio).
      ['tipo', 'Tipo do comunicado', select(`${prefix}-tipo`, MODEL_TYPE_OPTIONS, item?.tipo ?? 'REALIZADO')],
      [
        'texto',
        'Texto (campos: {{cliente}}, {{area}}, {{participacao}}, {{valor}}, {{numOps}}, {{data}}, {{mesAno}}, {{descricao}})',
        el('textarea', { id: `${prefix}-texto`, maxlength: '4000', rows: '10' }, [item?.texto ?? '']),
      ],
      active,
      ...vigencia,
    ];
  }

  if (type === 'linhas') {
    return [
      ...common,
      ['unidade', 'Unidade da quantidade', select(`${prefix}-unidade`, options.unidadesLinha, item?.unidade ?? 'kWh')],
      ['papel', 'Papel na tarifa', select(`${prefix}-papel`, [NO_ROLE, ...options.papeisLinha], item?.papel ?? '')],
      active,
      ...vigencia,
    ];
  }

  if (type === 'categorias' && options.semPapeis) {
    // E3 (G1+G2): sem "entra em A"; a descrição é o texto da categoria no demonstrativo do cliente. DA-23: o papel da manutenção
    // G1/G2 (o lançamento aplica o %).
    return [
      ...common,
      [
        'descricaoCliente',
        'Descrição para o cliente (demonstrativo)',
        text('descricaoCliente', item?.descricaoCliente, { maxlength: '80' }),
      ],
      ...(options.papeisCategoria
        ? [['papel', 'Papel no cálculo', select(`${prefix}-papel`, [NO_ROLE, ...options.papeisCategoria], item?.papel ?? '')]]
        : []),
      active,
      ...vigencia,
    ];
  }

  if (type === 'categorias') {
    return [
      ...common,
      ['entraEmA', 'Entra em A (custo da conta)', check('entraEmA', item?.entraEmA)],
      ['papel', 'Papel no cálculo', select(`${prefix}-papel`, [NO_ROLE, ...options.papeisCategoria], item?.papel ?? '')],
      active,
      ...vigencia,
    ];
  }

  return [
    ...common,
    ['unidade', 'Unidade', select(`${prefix}-unidade`, options.unidadesRelogio, item?.unidade ?? '', 'Escolha')],
    ['destino', 'Destino do valor', select(`${prefix}-destino`, options.destinosRelogio, item?.destino ?? '', 'Escolha')],
    ['cliente', 'Cliente (destino "um cliente")', select(`${prefix}-cliente`, clients, item?.cliente ?? '', 'Escolha o cliente')],
    [
      'distribuicao',
      'Tabela de divisão (destino "tabela")',
      select(`${prefix}-distribuicao`, options.distribuicoes, item?.distribuicao ?? '', 'Escolha'),
    ],
    active,
    ...vigencia,
  ];
}

/** Item 14: o aviso das listas vazias da área do ABL, com os links para resolver. */
function emptyListsNote(text) {
  const link = (href, label) => el('a', { href, 'data-link': '' }, [label]);
  return el('p', { class: 'pf-d10', role: 'note' }, [
    text,
    ' ',
    link('/carga-siga', 'Abrir a Carga do SIGA'),
    ' · ',
    link('/clientes', 'Clientes'),
    ' · ',
    link('/grupos', 'Grupos'),
  ]);
}

/** Lê os campos para o corpo da API (checkbox → booleano; select vazio → null). */
function readFields(fields) {
  return Object.fromEntries(
    fields.map(([key, , control]) => [
      key,
      control.type === 'checkbox' ? control.checked : control.value === '' && key !== 'nome' ? null : control.value,
    ]),
  );
}

/** Formulário de um item (novo ou editar), com o lugar do erro de cada campo. */
function itemForm({ type, options, clients, item, prefix, start, nextOrder, submitLabel, onSubmit, onCancel }) {
  const fields = fieldsOf(type, options, clients, item, prefix, start, nextOrder);
  const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, [submitLabel]);
  const nodes = fields.map(([, label, control]) => {
    control.setAttribute('aria-describedby', `${control.id}-erro`);
    const error = el('p', { id: `${control.id}-erro`, class: 'pf-field-error', hidden: '' });
    if (control.type === 'checkbox')
      return el('div', { class: 'pf-picker-option' }, [control, el('label', { for: control.id }, [label]), error]);
    const node = field(control, label);
    node.append(error);
    return node;
  });
  const note = el('p', { class: 'pf-d10', role: 'note' }, [
    'A vigência anterior termina no mês de antes. Mês já fechado do G3 não muda. Vai para aprovação do gestor; ',
    approvalRule(),
    '.',
  ]);
  const actions = el('div', { class: 'pf-form-actions' }, [save]);
  if (onCancel) {
    const cancel = el('button', { type: 'button', class: 'pf-button pf-button--cancel' }, ['Cancelar']);
    cancel.addEventListener('click', onCancel);
    actions.prepend(cancel);
  }

  const form = el('form', { class: 'pf-form', novalidate: '' }, [...nodes, note, actions]);
  const inputs = Object.fromEntries(fields.map(([key, , control]) => [key, control]));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    for (const control of Object.values(inputs)) control.removeAttribute('aria-invalid');
    for (const error of form.querySelectorAll('.pf-field-error')) error.hidden = true;
    save.disabled = true;
    await onSubmit(readFields(fields), inputs);
    save.disabled = false;
  });
  return { form, first: fields[0][2] };
}

/** Campos comparados entre vigências, com o rótulo da tela ("Mudou: ordem, papel"). */
const CHANGE_FIELDS = Object.freeze({
  linhas: [
    ['nome', 'nome'],
    ['ordem', 'ordem'],
    ['ativo', 'situação'],
    ['unidade', 'unidade'],
    ['papel', 'papel'],
  ],
  categorias: [
    ['nome', 'nome'],
    ['ordem', 'ordem'],
    ['ativo', 'situação'],
    ['entraEmA', 'entra em A'],
    ['papel', 'papel'],
  ],
  relogios: [
    ['nome', 'nome'],
    ['ordem', 'ordem'],
    ['ativo', 'situação'],
    ['unidade', 'unidade'],
    ['destino', 'destino'],
    ['cliente', 'cliente'],
    ['distribuicao', 'tabela de divisão'],
  ],
});

const SECTIONS = Object.freeze([
  {
    type: 'linhas',
    title: 'Linhas do espelho da fatura ENEL',
    newLabel: 'Nova linha do espelho',
    hint: 'Todas as linhas somam R$ na tarifa. O papel diz de onde vem o kWh que divide a tarifa (ponta e fora ponta).',
    describe: (line, options) => [
      `Unidade: ${labelOf(options.unidadesLinha, line.unidade)}`,
      `Papel: ${labelOf(options.papeisLinha, line.papel, 'nenhum')}`,
    ],
  },
  {
    type: 'categorias',
    title: 'Categorias de custo do G3',
    newLabel: 'Nova categoria de custo',
    hint: 'A = soma das categorias que entram em A. A manutenção 85% G3 sai da base de um cliente; a manutenção designada é cobrada só do cliente designado.',
    describe: (category, options) => [
      category.entraEmA ? 'Entra em A' : 'Fora de A',
      `Papel: ${labelOf(options.papeisCategoria, category.papel, 'nenhum')}`,
    ],
  },
  {
    type: 'relogios',
    title: 'Relógios internos',
    newLabel: 'Novo relógio',
    hint: 'kWh = leitura × fator (parâmetro "Fator dos relógios") ou kWh direto. O valor (kWh × tarifa) vai para o destino; os cobrados formam B.',
    describe: (meter, options) => [
      `Unidade: ${labelOf(options.unidadesRelogio, meter.unidade)}`,
      `Destino: ${
        meter.destino === 'CLIENTE'
          ? (meter.clienteNome ?? '—')
          : meter.destino === 'DISTRIBUICAO'
            ? labelOf(options.distribuicoes, meter.distribuicao)
            : labelOf(options.destinosRelogio, meter.destino)
      }`,
    ],
  },
]);

/** Tela de cadastros de cada rateio (E2: G3; E3: G1+G2): API, endereço, textos e seções. */
const PAGES = Object.freeze({
  abl: Object.freeze({
    key: 'abl',
    api: '/api/abl/cadastros',
    path: '/abl/cadastros',
    title: 'Cadastros do ABL',
    loading: 'Carregando os cadastros do ABL…',
    intro:
      'As áreas (m² ABL) de cada cliente em cada grupo — ou o % fixo no lugar da área — e o modelo do comunicado. Vacância e "Outros" não entram marcados no lançamento. Cada alteração vale a partir de um mês (vigência).',
    sections: [
      {
        type: 'areas',
        title: 'Áreas por cliente e grupo',
        newLabel: 'Nova área',
        hint: 'No lançamento, cada cliente por área paga o restante × a área dele ÷ a soma das áreas; quem tem % fixo paga total × %.',
        describe: (row) => [
          row.pctFixo ? `% fixo: ${row.pctFixo}%` : `Área: ${comMilhar(row.area)} m²`,
          row.marcadoPorPadrao ? 'Entra marcado no lançamento' : 'Não entra marcado (vacância, "Outros")',
        ],
        changes: [
          ['area', 'área'],
          ['pctFixo', '% fixo'],
          ['marcadoPorPadrao', 'marcado por padrão'],
          ['ordem', 'ordem'],
          ['ativo', 'situação'],
        ],
      },
      {
        type: 'modelos',
        title: 'Modelo do comunicado',
        newLabel: 'Novo modelo',
        // QA da E4, item 1: os campos numéricos vêm sem unidade; a unidade fica no texto do modelo.
        hint:
          'O comunicado de cada cliente sai deste texto, com os campos trocados pelos valores do lançamento. Os números vêm ' +
          'SEM unidade: escreva no texto o "%" depois de {{participacao}} (vem 12,50), o "R$" antes de {{valor}} (vem ' +
          '1.176,47) e o "m²" depois de {{area}} (vem 1.000,00). Ex.: "Participação: {{participacao}}% · Valor: R$ {{valor}}". ' +
          'Há um modelo para o serviço realizado e outro para o serviço programado (aviso prévio, assunto "COMUNICADO PRÉVIO"); ' +
          'o lançamento escolhe qual usar. {{mesAno}} vem do mês da data do lançamento (ex.: dezembro/2026).',
        describe: (row) => [`${modelTypeLabel(row.tipo)}: ${row.texto.length > 140 ? `${row.texto.slice(0, 140)}…` : row.texto}`],
        changes: [
          ['nome', 'nome'],
          ['tipo', 'tipo'],
          ['texto', 'texto'],
          ['ordem', 'ordem'],
          ['ativo', 'situação'],
        ],
      },
    ],
  }),
  g3: Object.freeze({
    key: 'g3',
    api: '/api/g3/cadastros',
    path: '/g3/cadastros',
    title: 'Cadastros do G3',
    loading: 'Carregando os cadastros do G3…',
    intro:
      'A estrutura da conta de energia do G3: as linhas do espelho da fatura, as categorias de custo e os relógios internos. Os valores são lançados em cada mês. Cada alteração vale a partir de um mês (vigência): o cálculo de cada mês usa o cadastro que valia nele.',
    sections: SECTIONS,
  }),
  g1g2: Object.freeze({
    key: 'g1g2',
    api: '/api/g1g2/cadastros',
    path: '/g1g2/cadastros',
    title: 'Cadastros do G1+G2',
    loading: 'Carregando os cadastros do G1+G2…',
    intro:
      'As categorias de custo da Energia G1+G2. A tarifa do mês é a soma das categorias que valem no mês ÷ o kWh total dos clientes. Cada alteração vale a partir de um mês (vigência).',
    sections: [
      {
        type: 'categorias',
        title: 'Categorias de custo do G1+G2',
        newLabel: 'Nova categoria de custo',
        hint: 'Todas as categorias que valem no mês somam no total. A descrição é o texto que o cliente vê no demonstrativo. A categoria com o papel "Manutenção G1/G2" é lançada com o valor total do serviço e o % do G1/G2.',
        describe: (category, options) => [
          `Descrição para o cliente: ${category.descricaoCliente ?? '—'}`,
          ...(category.papel ? [`Papel: ${labelOf(options.papeisCategoria, category.papel, 'nenhum')}`] : []),
        ],
        changes: [
          ['nome', 'nome'],
          ['ordem', 'ordem'],
          ['ativo', 'situação'],
          ['descricaoCliente', 'descrição para o cliente'],
          ['papel', 'papel'],
        ],
      },
    ],
  }),
});

/** @param {{ navigate: Function, takeFlash: () => string|null }} context */
export const g3SetupPage = (context) => setupPage(PAGES.g3, context);
/** @param {{ navigate: Function, takeFlash: () => string|null }} context */
export const ablSetupPage = (context) => setupPage(PAGES.abl, context);
/** @param {{ navigate: Function, takeFlash: () => string|null }} context */
export const g1g2SetupPage = (context) => setupPage(PAGES.g1g2, context);

function setupPage(page, { navigate, takeFlash }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', {}, [stateView('loading', page.loading)]);

  /** Resposta de uma gravação: 202 leva ao pedido; 200 "sem mudança"; erro com campo marca o campo. */
  function answer(code, result, inputs) {
    if (code === 202) return navigate(`/aprovacoes/${encodeURIComponent(result.aprovacao)}`, { notice: SENT });
    if (code === 200) return navigate(page.path, { notice: 'Nenhuma alteração para enviar.' });
    const link =
      code === 409 && result?.aprovacao
        ? [el('a', { href: `/aprovacoes/${encodeURIComponent(result.aprovacao)}`, 'data-link': '' }, ['Ver o pedido pendente'])]
        : [];
    if (result?.erros) {
      status.fieldErrors({
        errors: result.erros,
        inputs,
        idOf: (campo) => inputs[campo]?.id ?? campo,
        fallback: result.error ?? 'Não foi possível enviar.',
      });
      // QA da E4 na tela, defeito 6: o campo com erro pode estar no formulário recolhido; abre e leva o foco a ele.
      const first = result.erros.map((item) => inputs[item.campo]).find(Boolean);
      if (first) {
        const details = first.closest('details');
        if (details) details.open = true;
        first.focus();
      }
    } else {
      status.error(code === 0 ? 'Não foi possível conectar ao servidor.' : (result?.error ?? 'Não foi possível enviar agora.'), link);
    }

    return undefined;
  }

  /**
   * DA-49: cancelar vai para a fila; aprovado, a vigência fica "cancelada" e a anterior volta a valer no período. Teste do
   * Pedro de 12/12, item 11: o botão fica no cartão do item (fora do histórico recolhido), com o período no nome. Item 20: o
   * id é do cadastro da tela (pf-g1g2-…, pf-abl-…), não sempre "pf-g3-".
   */
  const cancelControl = (section, v) => {
    const { button, dialog } = reasonDialog({
      id: `pf-${page.key}-cancelar-${v.id}`,
      buttonLabel: `Cancelar vigência (${periodText(v.inicio, v.fim)})`,
      buttonClass: 'pf-button--danger',
      heading: `Cancelar a vigência ${periodText(v.inicio, v.fim)}?`,
      text: 'Vai para aprovação do gestor. Aprovado, ela deixa de valer e a vigência anterior volta a cobrir o período. Nada é apagado: fica registrada como cancelada.',
      label: 'Justificativa',
      placeholder: EXEMPLOS.cancelarVigencia,
      confirmLabel: 'Enviar para aprovação',
      onConfirm: async (justificativa) => {
        status.clear();
        const path = `${page.api}/${section.type}/vigencias/${encodeURIComponent(v.id)}/cancelamento`;
        const { status: code, body: reply } = await requestJson('POST', path, { justificativa });
        if (code === 202) {
          navigate(`/aprovacoes/${encodeURIComponent(reply.aprovacao)}`, { notice: SENT_CANCEL });
          return null;
        }

        return code === 0 ? 'Não foi possível conectar ao servidor.' : (reply?.error ?? 'Não foi possível enviar.');
      },
    });
    return el('div', { class: 'pf-form-actions' }, [button, dialog]);
  };

  /** Item 11 (teste do Pedro, 12/12): as vigências que podem ser canceladas, com o botão à vista no cartão do item. */
  const cancelBlock = (section, item) => {
    const cancelable = item.vigencias.filter((v) => v.podeCancelar);
    if (cancelable.length === 0) return [];
    return [
      el('div', { class: 'pf-cancel-block' }, [
        el('p', { class: 'pf-muted' }, [
          'Lançou uma vigência errada? Cancele-a (vai para aprovação); a vigência anterior volta a valer no período.',
        ]),
        ...cancelable.map((v) => cancelControl(section, v)),
      ]),
    ];
  };

  /**
   * As vigências do item (a mais nova primeiro), recolhidas. Cada uma mostra TODOS os campos e o que mudou em relação à
   * vigência anterior não cancelada (QA da E2, item 5: inclusive a ordem).
   */
  const history = (section, item, options) =>
    el('details', { class: 'pf-disclosure' }, [
      el('summary', {}, [`Vigências (${item.vigencias.length})`, el('span', { class: 'pf-visually-hidden' }, [` de ${item.nome}`])]),
      el(
        'ul',
        { class: 'pf-list-cards' },
        item.vigencias.map((v, index) => {
          const canceled = v.situacao === 'cancelada';
          const previous = item.vigencias.slice(index + 1).find((older) => older.situacao !== 'cancelada' && older.inicio < v.inicio);
          const changed = previous
            ? (section.changes ?? CHANGE_FIELDS[section.type]).filter(([key]) => (v[key] ?? null) !== (previous[key] ?? null))
            : [];
          return el('li', { class: `pf-card pf-list-card${canceled ? ' pf-list-card--removed' : ''}` }, [
            el('p', {}, [
              el('strong', {}, [periodText(v.inicio, v.fim)]),
              ...(canceled ? [' · ', el('span', { class: 'pf-status pf-status--reprovada' }, ['Cancelada'])] : []),
            ]),
            el('p', { class: 'pf-muted' }, [`Nome: ${v.nome}`]),
            el('p', { class: 'pf-muted' }, [`Ordem: ${v.ordem}`]),
            el('p', { class: 'pf-muted' }, [`Situação: ${v.ativo ? 'Ativo' : 'Inativo'}`]),
            ...section.describe(v, options).map((line) => el('p', { class: 'pf-muted' }, [line])),
            ...(previous
              ? [el('p', {}, [changed.length ? `Mudou: ${changed.map(([, label]) => label).join(', ')}` : 'Sem mudança de campo'])]
              : [el('p', {}, ['Primeira vigência'])]),
            el('p', { class: 'pf-muted' }, [`Justificativa: ${v.justificativa}`]),
            ...(canceled ? [el('p', { class: 'pf-muted' }, [`Motivo do cancelamento: ${v.motivoCancelamento}`])] : []),
            ...(v.podeCancelar ? [el('p', { class: 'pf-muted' }, ['Pode ser cancelada: use o botão "Cancelar vigência" do cartão.'])] : []),
          ]);
        }),
      ),
    ]);

  (async () => {
    const { status: code, body: data } = await requestJson('GET', page.api);
    if (code !== 200) {
      body.replaceChildren(stateView(code === 403 ? 'denied' : 'error', data?.error ?? 'Não foi possível carregar os cadastros.'));
      return;
    }

    let clients = [];
    if (data.podeEditar) {
      const listed = await requestJson('GET', '/api/clientes/opcoes');
      clients = listed.status === 200 ? listed.body.itens.map((c) => ({ valor: c.id, rotulo: c.nome })) : [];
    }

    const sections = page.sections.map((section) => {
      const items = data[section.type];
      const send = (method, path) => async (values, inputs) => {
        status.clear();
        const { status: result, body: reply } = await requestJson(method, path, values);
        answer(result, reply, inputs);
      };
      // QA da E6 (parte 2): o número é a posição na lista (já ordenada pela ordem e pelo nome); a "ordem" gravada só ordena e
      // pode repetir (as áreas nascem com 1), o que numerava 1, 1, 2, 4.
      const card = (item, index) => {
        const node = el('li', { class: `pf-card pf-list-card${item.ativo ? '' : ' pf-list-card--removed'}` }, [
          el('p', { class: 'pf-list-card-title' }, [`${index + 1}. ${item.nome}`, ...(item.ativo ? [] : [' (inativo)'])]),
          ...section.describe(item, data.opcoes).map((line) => el('p', { class: 'pf-muted' }, [line])),
          el('p', { class: 'pf-muted' }, [`Vigência: ${periodText(item.inicio, item.fim)}`]),
          ...cancelBlock(section, item),
          history(section, item, data.opcoes),
        ]);
        if (!data.podeEditar) return node;
        const edit = el('button', { type: 'button', class: 'pf-button pf-button--view pf-button--small' }, [
          'Editar',
          el('span', { class: 'pf-visually-hidden' }, [` ${item.nome}`]),
        ]);
        edit.addEventListener('click', () => {
          const { form, first } = itemForm({
            type: section.type,
            options: data.opcoes,
            clients,
            item,
            prefix: `pf-${page.key}-${section.type}-${item.id}`,
            start: data.proximoInicio,
            submitLabel: 'Enviar para aprovação',
            onSubmit: (values, inputs) =>
              send('PUT', `${page.api}/${section.type}/${encodeURIComponent(item.id)}`)({ ...values, versao: item.versao }, inputs),
            onCancel: () => {
              form.replaceWith(edit);
              edit.focus();
            },
          });
          edit.replaceWith(form);
          first.focus();
        });
        node.append(edit);
        return node;
      };

      const children = [
        el('h2', { id: `pf-${page.key}-${section.type}` }, [section.title]),
        el('p', { class: 'pf-muted' }, [section.hint]),
        items.length === 0
          ? el('p', { class: 'pf-muted' }, ['Nenhum item cadastrado.'])
          : el(
              'ul',
              { class: 'pf-list-cards' },
              items.map((item, index) => card(item, index)),
            ),
      ];
      if (data.podeEditar) {
        const { form } = itemForm({
          type: section.type,
          options: data.opcoes,
          clients,
          item: null,
          prefix: `pf-${page.key}-${section.type}-novo`,
          nextOrder: items.reduce((max, item) => Math.max(max, Number(item.ordem) || 0), 0) + 1,
          start: data.proximoInicio,
          submitLabel: 'Enviar para aprovação',
          onSubmit: send('POST', `${page.api}/${section.type}`),
        });
        // Teste do Pedro (12/12), item 14: sem clientes ou grupos, a "Nova área" avisa e leva à Carga do SIGA.
        const missing = section.type === 'areas' ? faltasParaArea(clients, data.opcoes.grupos) : { texto: null };
        children.push(
          el('details', { class: 'pf-disclosure', ...(missing.texto ? { open: '' } : {}) }, [
            el('summary', {}, [section.newLabel]),
            ...(missing.texto ? [emptyListsNote(missing.texto)] : []),
            form,
          ]),
        );
      }

      return el('section', { class: 'pf-block', 'aria-labelledby': `pf-${page.key}-${section.type}` }, children);
    });
    body.replaceChildren(...sections);
  })();

  return [el('h1', {}, [page.title]), el('p', { class: 'pf-muted' }, [page.intro]), status.node, body];
}
