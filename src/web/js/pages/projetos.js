// NSI-36 (PROJETOS/GEP): telas do módulo de projetos (docs/planos/nsi36-projetos-gep.md, seção 6; regras do SIGA v39.68).
// Carteira: indicadores que filtram, filtros, quadro por fase, lista e cronograma. Ficha: campos, status manual com motivo,
// etapas, diário (anular, nunca apagar), texto para WhatsApp, arquivar/reativar e histórico. Reuniões: pauta semanal (copiar
// para WhatsApp, baixar .eml, imprimir), resumo mensal em PDF e planilha GEP. Importação da planilha com prévia.
// Toda regra (fase, avanço, status, pauta) vem pronta do servidor; quem decide o acesso é o servidor.
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { reasonDialog } from '../components/reason-dialog.js';
import { historySection } from '../components/history.js';
import { requestJson } from '../api.js';

const BASE = '/projetos';
const api = (id = '') => `/api/projetos${id ? `/${encodeURIComponent(id)}` : ''}`;
const can = (user, permission) => (user?.permissions ?? []).includes(permission);
const backToList = () => el('a', { href: BASE, 'data-link': '' }, ['Voltar aos projetos']);
const dataBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
const reais = (centavos) => {
  const abs = String(Math.abs(centavos ?? 0)).padStart(3, '0');
  return `R$ ${abs.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${abs.slice(-2)}`;
};
/** Centavos → texto pt-BR para o campo ("1.234,56"; zero = vazio). */
const reaisCampo = (centavos) => (centavos ? reais(centavos).slice(3) : '');
const pctGasto = (real, previsto) => Math.round((real * 100) / previsto);
const statusTag = (status, rotulo) => el('span', { class: 'pf-gep-st', 'data-status': status }, [rotulo]);
const avancoTexto = (av) => (av === null || av === undefined ? '—' : `${av}%`);
const VIEWS = Object.freeze({ quadro: 'Quadro por fase', lista: 'Lista', cronograma: 'Cronograma' });
const loadError = (code, body, fallback) =>
  stateView(code === 403 ? 'denied' : code === 404 ? 'notFound' : 'error', body?.error ?? fallback, [backToList()]);

/** Campo com rótulo e lugar para o erro (`#<id>-erro`). */
function field(id, label, control) {
  control.setAttribute('id', id);
  control.setAttribute('aria-describedby', `${id}-erro`);
  return el('div', { class: 'pf-field' }, [
    el('label', { for: id }, [label]),
    control,
    el('p', { id: `${id}-erro`, class: 'pf-field-error', hidden: '' }),
  ]);
}

const input = (attrs = {}) => el('input', { type: 'text', ...attrs });
function select(opcoes, valor = '', attrs = {}) {
  const node = el(
    'select',
    attrs,
    opcoes.map(([v, r]) => el('option', { value: String(v) }, [r])),
  );
  node.value = String(valor ?? '');
  return node;
}

/** Resposta de erro de uma gravação: campos marcados ou mensagem geral. */
function showError(status, code, body, inputs, idOf) {
  if (code === 400 && body?.erros) {
    status.fieldErrors({ errors: body.erros, inputs, idOf, fallback: body.error ?? 'Não foi possível gravar.' });
  } else if (code === 409) {
    status.error(body?.error ?? 'Outra pessoa alterou o projeto. Recarregue a página e tente de novo.');
  } else {
    status.error(code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível gravar agora.'));
  }
}

const CAMPOS = Object.freeze([
  ['nome', 'pf-projeto-nome', 'Nome'],
  ['area', 'pf-projeto-area', 'Área / local'],
  ['responsavel', 'pf-projeto-responsavel', 'Responsável'],
  ['patrocinador', 'pf-projeto-patrocinador', 'Patrocinador / aprovador'],
  ['prioridade', 'pf-projeto-prioridade', 'Prioridade'],
  ['inicioPrevisto', 'pf-projeto-inicio', 'Início previsto'],
  ['terminoPrevisto', 'pf-projeto-termino', 'Término previsto'],
  ['terminoReal', 'pf-projeto-termino-real', 'Término realizado'],
  ['orcamentoPrevisto', 'pf-projeto-orcamento', 'Orçamento previsto (R$)'],
  ['orcamentoReal', 'pf-projeto-realizado', 'Realizado (R$)'],
  ['proximaEntrega', 'pf-projeto-proxima', 'Próxima entrega'],
  ['descricao', 'pf-projeto-descricao', 'Descrição (opcional)'],
]);
const PRIORIDADES = Object.freeze([
  ['ALTA', 'Alta'],
  ['MEDIA', 'Média'],
  ['BAIXA', 'Baixa'],
]);

/** Os campos da ficha (novo projeto e alteração), com os valores de `p`. */
function camposProjeto(p) {
  const inputs = {
    nome: input({ maxlength: '120', required: '', value: p.nome ?? '' }),
    area: input({ maxlength: '120', value: p.area ?? '' }),
    responsavel: input({ maxlength: '120', value: p.responsavel ?? '' }),
    patrocinador: input({ maxlength: '120', value: p.patrocinador ?? '' }),
    prioridade: select(PRIORIDADES, p.prioridade ?? 'MEDIA'),
    inicioPrevisto: input({ type: 'date', value: p.inicioPrevisto ?? '' }),
    terminoPrevisto: input({ type: 'date', value: p.terminoPrevisto ?? '' }),
    terminoReal: input({ type: 'date', value: p.terminoReal ?? '' }),
    orcamentoPrevisto: input({ inputmode: 'decimal', value: reaisCampo(p.orcamentoPrevistoCentavos), placeholder: '0,00' }),
    orcamentoReal: input({ inputmode: 'decimal', value: reaisCampo(p.orcamentoRealCentavos), placeholder: '0,00' }),
    proximaEntrega: input({ maxlength: '300', value: p.proximaEntrega ?? '', placeholder: 'o que vem a seguir' }),
    descricao: el('textarea', { rows: '3', maxlength: '4000' }, [p.descricao ?? '']),
  };
  const ids = Object.fromEntries(CAMPOS.map(([k, id]) => [k, id]));
  return {
    inputs,
    valores: () => Object.fromEntries(Object.entries(inputs).map(([k, node]) => [k, node.value])),
    idOf: (campo) => ids[campo] ?? ids.nome,
    node: el(
      'div',
      { class: 'pf-gep-campos' },
      CAMPOS.map(([k, id, rotulo]) => field(id, rotulo, inputs[k])),
    ),
  };
}

// ------------------------------------------------------------------ carteira

function indicadores(resumo, catalogo, filtroAtual, onFiltro) {
  const botao = (valor, rotulo, n) => {
    const b = el(
      'button',
      { type: 'button', class: 'pf-gep-kpi', 'data-status': valor || 'TODOS', 'aria-pressed': String(filtroAtual === valor) },
      [el('span', { class: 'pf-gep-kpi-n' }, [String(n)]), el('span', {}, [rotulo])],
    );
    b.addEventListener('click', () => onFiltro(valor));
    return b;
  };
  const orc = resumo.orcamentoPrevistoCentavos
    ? ` · gasto ${pctGasto(resumo.orcamentoRealCentavos, resumo.orcamentoPrevistoCentavos)}%`
    : '';
  return el('section', { class: 'pf-gep-painel', 'aria-label': 'Indicadores (clique para filtrar)' }, [
    el('div', { class: 'pf-gep-kpis' }, [
      botao('', 'Projetos', resumo.total),
      ...catalogo.status.map((s) => botao(s.valor, s.rotulo, resumo.porStatus[s.valor] ?? 0)),
    ]),
    el('p', { class: 'pf-muted' }, [
      `Avanço médio ${avancoTexto(resumo.avancoMedio)} · orçamento previsto ${reais(resumo.orcamentoPrevistoCentavos)} · realizado ${reais(resumo.orcamentoRealCentavos)}${orc}`,
    ]),
  ]);
}

const linkProjeto = (p) => el('a', { href: `${BASE}/${encodeURIComponent(p.id)}`, 'data-link': '' }, [p.nome]);

function quadro(itens, catalogo) {
  const colunas = catalogo.etapas.map((e, i) => ({ titulo: e.nome, itens: itens.filter((p) => p.faseIdx === i) }));
  colunas.push({ titulo: 'Concluído', itens: itens.filter((p) => p.faseIdx >= catalogo.etapas.length) });
  return el(
    'div',
    { class: 'pf-gep-quadro' },
    colunas.map((c) =>
      el('section', { class: 'pf-gep-coluna', 'aria-label': `${c.titulo} (${c.itens.length})` }, [
        el('h3', {}, [`${c.titulo} (${c.itens.length})`]),
        ...c.itens.map((p) =>
          el('article', { class: 'pf-gep-card', 'data-status': p.status }, [
            el('p', { class: 'pf-gep-card-top' }, [
              el('span', {}, [p.codigo || 'sem código', p.prioridade === 'ALTA' ? ' · alta' : '']),
              el('span', {}, [avancoTexto(p.avanco)]),
            ]),
            el('p', { class: 'pf-gep-card-nome' }, [linkProjeto(p)]),
            statusTag(p.status, p.statusRotulo),
            el('p', { class: 'pf-muted' }, [
              p.responsavel || 'sem responsável',
              p.terminoPrevisto ? ` · término ${dataBR(p.terminoPrevisto)}` : '',
            ]),
          ]),
        ),
      ]),
    ),
  );
}

function lista(itens) {
  const head = ['Código', 'Projeto', 'Fase', 'Status', 'Avanço', 'Responsável', 'Término previsto', 'Próxima entrega', 'Atualizado'];
  return el('div', { class: 'pf-grid-table-wrap' }, [
    el('table', { class: 'pf-grid-table pf-gep-lista' }, [
      el('caption', { class: 'pf-visually-hidden' }, ['Projetos']),
      el('thead', {}, [
        el(
          'tr',
          {},
          head.map((t) => el('th', { scope: 'col' }, [t])),
        ),
      ]),
      el(
        'tbody',
        {},
        itens.map((p) =>
          el('tr', {}, [
            el('td', { 'data-label': 'Código' }, [p.codigo || '—']),
            el('td', { 'data-label': 'Projeto' }, [linkProjeto(p)]),
            el('td', { 'data-label': 'Fase' }, [p.fase]),
            el('td', { 'data-label': 'Status' }, [
              statusTag(p.status, p.statusRotulo),
              el('span', { class: 'pf-muted' }, [` ${p.motivo}`]),
            ]),
            el('td', { 'data-label': 'Avanço' }, [avancoTexto(p.avanco)]),
            el('td', { 'data-label': 'Responsável' }, [p.responsavel || '—']),
            el('td', { 'data-label': 'Término previsto' }, [dataBR(p.terminoPrevisto)]),
            el('td', { 'data-label': 'Próxima entrega' }, [p.proximaEntrega || '—']),
            el('td', { 'data-label': 'Atualizado' }, [dataBR(p.ultimaAtualizacao)]),
          ]),
        ),
      ),
    ]),
  ]);
}

const diaNum = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

/** Cronograma (v39.68:200-231): barra de cada projeto do primeiro ao último dia conhecido, com as etapas que têm datas. */
function cronograma(itens, hoje, catalogo) {
  const datas = (p) =>
    [p.inicioPrevisto, p.terminoPrevisto, p.terminoReal, ...p.etapas.flatMap((e) => [e.inicio, e.fim])].filter(Boolean).sort();
  const comDatas = itens.filter((p) => datas(p).length);
  if (!comDatas.length) return stateView('empty', 'Nenhum projeto com datas para o cronograma.');
  const todas = comDatas.flatMap(datas).concat(hoje).sort();
  const a = diaNum(todas[0]);
  const w = Math.max(1, diaNum(todas.at(-1)) - a + 1);
  const pos = (iso) => `${(((diaNum(iso) - a) / w) * 100).toFixed(2)}%`;
  const larg = (ini, fim) => `${Math.max(0.6, ((diaNum(fim) - diaNum(ini) + 1) / w) * 100).toFixed(2)}%`;
  const faixa = (classe, ini, fim, attrs) => {
    const node = el('span', { class: classe, ...attrs });
    node.style.setProperty('left', pos(ini));
    node.style.setProperty('width', larg(ini, fim));
    return node;
  };
  const linha = (p) => {
    const ds = datas(p);
    const trilho = el('div', { class: 'pf-gep-trilho' }, [
      faixa('pf-gep-barra', ds[0], ds.at(-1), { 'data-status': p.status, title: `${dataBR(ds[0])} → ${dataBR(ds.at(-1))}` }),
    ]);
    p.etapas.forEach((e, i) => {
      if (e.inicio && e.fim && e.fim >= e.inicio) {
        trilho.append(
          faixa('pf-gep-seg', e.inicio, e.fim, {
            'data-concluida': String(e.pct >= 100),
            title: `${catalogo.etapas[i].nome}: ${dataBR(e.inicio)} → ${dataBR(e.fim)} · ${e.pct}%`,
          }),
        );
      }
    });
    const marco = el('span', { class: 'pf-gep-hoje', title: `hoje, ${dataBR(hoje)}` });
    marco.style.setProperty('left', pos(hoje));
    trilho.append(marco);
    return el('div', { class: 'pf-gep-crono-linha' }, [
      el('p', {}, [el('span', { class: 'pf-muted' }, [`${p.codigo || '—'} `]), linkProjeto(p)]),
      trilho,
    ]);
  };
  return el('div', { class: 'pf-gep-crono' }, [
    el('p', { class: 'pf-muted' }, [
      `De ${dataBR(todas[0])} a ${dataBR(todas.at(-1))}. A linha amarela é hoje; os trechos mais claros são as etapas com datas.`,
    ]),
    ...comDatas.map(linha),
  ]);
}

/** Carteira: indicadores (filtram), filtros, e a vista escolhida (quadro, lista, cronograma). */
export function projetosPage({ takeFlash, user }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const situacao = select(
    [
      ['ATIVO', 'Ativos'],
      ['ARQUIVADO', 'Arquivados'],
      ['TODOS', 'Todos'],
    ],
    'ATIVO',
  );
  const busca = input({ type: 'search', maxlength: '120', autocomplete: 'off' });
  const responsavel = select([['', 'Todos']]);
  const area = select([['', 'Todas']]);
  const prioridade = select([['', 'Todas'], ...PRIORIDADES]);
  const actions = el('p', { class: 'pf-form-actions' });
  const painel = el('div', {});
  const aviso = el('div', {});
  const vistas = el('nav', { class: 'pf-tabs', 'aria-label': 'Vistas da carteira' });
  const corpo = el('div', { class: 'pf-block' }, [stateView('loading', 'Carregando os projetos…')]);
  const ui = { status: '', vista: 'quadro' };
  let timer = null;
  let latest = 0;

  const preencher = (node, valores, primeira) => {
    const atual = node.value;
    node.replaceChildren(el('option', { value: '' }, [primeira]), ...valores.map((v) => el('option', { value: v }, [v])));
    node.value = valores.includes(atual) ? atual : '';
  };

  async function load() {
    clearTimeout(timer);
    const request = ++latest;
    const params = new URLSearchParams({
      situacao: situacao.value,
      busca: busca.value.trim(),
      status: ui.status,
      responsavel: responsavel.value,
      area: area.value,
      prioridade: prioridade.value,
    });
    const { status: code, body } = await requestJson('GET', `${api()}?${params}`);
    if (request !== latest) return; // uma resposta antiga não troca a lista do filtro atual
    if (code !== 200) {
      actions.replaceChildren();
      painel.replaceChildren();
      corpo.replaceChildren(
        stateView(code === 403 ? 'denied' : 'error', body?.error ?? 'Não foi possível carregar os projetos.', [
          el('a', { href: '/', 'data-link': '' }, ['Voltar ao início']),
        ]),
      );
      return;
    }

    const { catalogo } = body;
    preencher(responsavel, body.opcoes.responsaveis, 'Todos');
    preencher(area, body.opcoes.areas, 'Todas');
    actions.replaceChildren(
      ...(body.podeCriar
        ? [el('a', { href: `${BASE}/novo`, 'data-link': '', class: 'pf-button pf-button--confirm' }, ['Novo projeto'])]
        : []),
      el('a', { href: `${BASE}/reunioes`, 'data-link': '', class: 'pf-button pf-button--view' }, ['Pauta e relatórios']),
      ...(can(user, 'projetos:create') && can(user, 'projetos:edit')
        ? [el('a', { href: `${BASE}/importar`, 'data-link': '', class: 'pf-button pf-button--view' }, ['Importar planilha GEP'])]
        : []),
    );
    aviso.replaceChildren(
      ...(body.problemaPesos ? [el('p', { class: 'pf-note', role: 'note' }, [`Avanço sem conta: ${body.problemaPesos}`])] : []),
    );
    painel.replaceChildren(
      indicadores(body.resumo, catalogo, ui.status, (st) => {
        ui.status = ui.status === st ? '' : st;
        load();
      }),
    );
    vistas.replaceChildren(
      ...Object.entries(VIEWS).map(([chave, rotulo]) => {
        const b = el('button', { type: 'button', class: 'pf-tab', 'aria-pressed': String(ui.vista === chave) }, [rotulo]);
        b.addEventListener('click', () => {
          ui.vista = chave;
          load();
        });
        return b;
      }),
    );
    if (body.itens.length === 0) {
      corpo.replaceChildren(stateView('empty', 'Nenhum projeto encontrado.'));
      return;
    }

    const vista = { lista: () => lista(body.itens), cronograma: () => cronograma(body.itens, body.hoje, catalogo) }[ui.vista];
    corpo.replaceChildren(vista ? vista() : quadro(body.itens, catalogo));
  }

  for (const node of [situacao, responsavel, area, prioridade]) node.addEventListener('change', load);
  busca.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(load, 300);
  });
  load();
  return [
    el('h1', {}, ['Projetos (GEP)']),
    status.node,
    actions,
    aviso,
    painel,
    el('div', { class: 'pf-inline-form pf-gep-filtros' }, [
      field('pf-projetos-situacao', 'Situação', situacao),
      field('pf-projetos-busca', 'Buscar (código, nome, área, responsável)', busca),
      field('pf-projetos-responsavel', 'Responsável', responsavel),
      field('pf-projetos-area', 'Área', area),
      field('pf-projetos-prioridade', 'Prioridade', prioridade),
    ]),
    vistas,
    corpo,
  ];
}

// ------------------------------------------------------------------ novo projeto

/** Novo projeto: os campos da ficha; o código GEP-NNN vem do servidor. */
export function projetoNewPage({ user, navigate }) {
  const title = el('h1', {}, ['Novo projeto']);
  if (!can(user, 'projetos:create')) return [title, stateView('denied', 'Você não tem permissão para criar projetos.', [backToList()])];
  const status = createStatusRegion();
  const campos = camposProjeto({ prioridade: 'MEDIA' });
  const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Criar projeto']);
  const form = el('form', { class: 'pf-form', novalidate: '' }, [
    el('p', { class: 'pf-field-hint' }, ['O código (GEP-NNN) é dado pelo sistema. As etapas e o diário ficam na ficha, depois de criar.']),
    campos.node,
    el('div', { class: 'pf-form-actions' }, [
      el('a', { href: BASE, 'data-link': '', class: 'pf-button pf-button--cancel' }, ['Cancelar']),
      save,
    ]),
  ]);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    status.clear();
    save.disabled = true;
    const { status: code, body } = await requestJson('POST', api(), campos.valores());
    save.disabled = false;
    if (code === 201) {
      navigate(`${BASE}/${encodeURIComponent(body.id)}`, { notice: `Projeto ${body.codigo} criado.` });
      return;
    }

    showError(status, code, body, campos.inputs, campos.idOf);
  });
  return [title, status.node, form];
}

// ------------------------------------------------------------------ ficha

/** Área de texto com botão "Copiar" (se a área de transferência não deixar, o texto fica selecionado para Ctrl+C). */
function copiavel(id, texto) {
  const area = el('textarea', { id, rows: '8', readonly: '' }, [texto]);
  const aviso = el('span', { class: 'pf-muted', role: 'status' });
  const botao = el('button', { type: 'button', class: 'pf-button pf-button--view' }, ['Copiar texto']);
  botao.addEventListener('click', async () => {
    area.select();
    try {
      await navigator.clipboard.writeText(texto);
      aviso.textContent = ' Copiado.';
    } catch {
      aviso.textContent = ' Selecionado: use Ctrl+C.';
    }
  });
  return el('div', { class: 'pf-gep-copiar' }, [el('label', { for: id }, ['Texto']), area, el('p', {}, [botao, aviso])]);
}

/** A ficha do projeto. */
export function projetoDetailPage(id, { user, navigate, takeFlash }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const content = el('div', {}, [stateView('loading', 'Carregando o projeto…')]);
  const here = `${BASE}/${encodeURIComponent(id)}`;
  const reload = (notice) => navigate(here, { notice });

  async function gravar(method, path, payload, sucesso, inputs = {}, idOf = () => '') {
    status.clear();
    const { status: code, body } = await requestJson(method, path, payload);
    if (code === 200 || code === 201) {
      reload(body?.semMudanca ? 'Nenhuma alteração para gravar.' : sucesso);
      return;
    }

    showError(status, code, body, inputs, idOf);
  }

  const justificar = ({ dialogId, botao, classe, titulo, texto, path, versao, sucesso }) =>
    reasonDialog({
      id: dialogId,
      buttonLabel: botao,
      buttonClass: classe,
      heading: titulo,
      text: texto,
      label: 'Justificativa (10 a 500 caracteres)',
      confirmLabel: botao,
      onConfirm: async (justificativa) => {
        const { status: code, body } = await requestJson('POST', path, { justificativa, versao });
        if (code === 200) {
          reload(sucesso);
          return null;
        }

        return body?.error ?? 'Não foi possível gravar agora.';
      },
    });

  function situationDialog(p) {
    const archiving = p.situacao === 'ATIVO';
    const { button, dialog } = justificar({
      dialogId: 'pf-projeto-justificativa',
      botao: archiving ? 'Arquivar' : 'Reativar',
      classe: archiving ? 'pf-button--danger' : 'pf-button--confirm',
      titulo: archiving ? 'Arquivar o projeto' : 'Reativar o projeto',
      texto: archiving
        ? 'O projeto sai da carteira ativa e não pode ser alterado; nada é apagado e ele pode ser reativado.'
        : 'O projeto volta para a carteira ativa e pode ser alterado de novo.',
      path: `${api(id)}/${archiving ? 'arquivar' : 'reativar'}`,
      versao: p.versao,
      sucesso: archiving ? 'Projeto arquivado.' : 'Projeto reativado.',
    });
    return [button, dialog];
  }

  function formCampos(p) {
    const campos = camposProjeto(p);
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Gravar dados do projeto']);
    const form = el('form', { class: 'pf-form', novalidate: '', 'aria-labelledby': 'pf-projeto-dados' }, [
      el('h2', { id: 'pf-projeto-dados' }, ['Dados do projeto']),
      campos.node,
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      save.disabled = true;
      await gravar('PUT', api(id), { ...campos.valores(), versao: p.versao }, 'Dados gravados.', campos.inputs, campos.idOf);
      save.disabled = false;
    });
    return form;
  }

  function formStatus(p) {
    const st = select(
      [['', `Automático (sinaleiro: ${p.sugeridoRotulo})`], ...p.catalogo.statusManuais.map((o) => [o.valor, o.rotulo])],
      p.statusManual,
    );
    const motivo = input({ maxlength: '500', value: p.statusMotivo, placeholder: 'ex.: aguardando aprovação do orçamento' });
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Gravar status']);
    const form = el('form', { class: 'pf-form', novalidate: '', 'aria-labelledby': 'pf-projeto-status' }, [
      el('h2', { id: 'pf-projeto-status' }, ['Status']),
      el('div', { class: 'pf-inline-form' }, [
        field('pf-projeto-status-manual', 'Status do projeto', st),
        field('pf-projeto-status-motivo', 'Motivo (obrigatório no status manual)', motivo),
      ]),
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      save.disabled = true;
      await gravar(
        'PUT',
        `${api(id)}/status`,
        { statusManual: st.value, motivo: motivo.value, versao: p.versao },
        'Status gravado.',
        { statusManual: st, motivo },
        (c) => (c === 'motivo' ? 'pf-projeto-status-motivo' : 'pf-projeto-status-manual'),
      );
      save.disabled = false;
    });
    return form;
  }

  function linhaEtapa(p, e, i, editavel) {
    const nome = p.catalogo.etapas[i].nome;
    const celulas = (resp, ini, fim, pct, obs, extra) =>
      el('tr', { class: i === p.faseIdx ? 'pf-gep-atual' : '' }, [
        el('th', { scope: 'row' }, [nome]),
        el('td', { 'data-label': 'Peso' }, [p.pesos ? `${p.pesos[i]}%` : '—']),
        el('td', { 'data-label': 'Responsável' }, [resp]),
        el('td', { 'data-label': 'Início' }, [ini]),
        el('td', { 'data-label': 'Fim' }, [fim]),
        el('td', { 'data-label': '%' }, [pct]),
        el('td', { 'data-label': 'Situação' }, [statusTag(p.statusEtapas[i].valor, p.statusEtapas[i].rotulo)]),
        el('td', { 'data-label': 'Observação' }, [obs]),
        ...extra,
      ]);
    if (!editavel) {
      return celulas(e.responsavel || p.responsavel || '—', dataBR(e.inicio), dataBR(e.fim), `${e.pct}%`, e.observacao || '—', []);
    }

    const resp = input({ maxlength: '120', value: e.responsavel, placeholder: p.responsavel, 'aria-label': `Responsável — ${nome}` });
    const ini = input({ type: 'date', value: e.inicio, 'aria-label': `Início — ${nome}` });
    const fim = input({ type: 'date', value: e.fim, 'aria-label': `Fim — ${nome}` });
    const opcoes = [...new Set([...p.catalogo.pctOpcoes, e.pct])].sort((x, y) => x - y);
    const pct = select(
      opcoes.map((v) => [v, `${v}%`]),
      e.pct,
      { 'aria-label': `Percentual — ${nome}` },
    );
    const obs = input({ maxlength: '1000', value: e.observacao, 'aria-label': `Observação — ${nome}` });
    const save = el(
      'button',
      { type: 'button', class: 'pf-button pf-button--small pf-button--confirm', 'aria-label': `Gravar a etapa ${nome}` },
      ['Gravar'],
    );
    save.addEventListener('click', async () => {
      save.disabled = true;
      await gravar(
        'PUT',
        `${api(id)}/etapas/${i}`,
        { responsavel: resp.value, inicio: ini.value, fim: fim.value, pct: Number(pct.value), observacao: obs.value, versao: p.versao },
        `Etapa ${nome} gravada.`,
      );
      save.disabled = false;
    });
    return celulas(resp, ini, fim, pct, obs, [el('td', {}, [save])]);
  }

  function etapas(p, editavel) {
    const head = ['Etapa', 'Peso', 'Responsável', 'Início', 'Fim', '%', 'Situação', 'Observação', ...(editavel ? [''] : [])];
    return el('section', { 'aria-labelledby': 'pf-projeto-etapas' }, [
      el('h2', { id: 'pf-projeto-etapas' }, ['Etapas']),
      el('p', { class: 'pf-field-hint' }, [
        'Concluir uma etapa (100%) conclui as anteriores. Concluída a "Entrega e encerramento", o projeto fica Concluído.',
      ]),
      el('div', { class: 'pf-grid-table-wrap' }, [
        el('table', { class: 'pf-grid-table pf-gep-etapas' }, [
          el('caption', { class: 'pf-visually-hidden' }, ['Etapas do projeto']),
          el('thead', {}, [
            el(
              'tr',
              {},
              head.map((t) => el('th', { scope: 'col' }, [t])),
            ),
          ]),
          el(
            'tbody',
            {},
            p.etapas.map((e, i) => linhaEtapa(p, e, i, editavel)),
          ),
        ]),
      ]),
    ]);
  }

  function acoesDiario(p, d) {
    const acoes = [];
    if (d.tipo === 'RISCO' || d.tipo === 'PENDENCIA') {
      const b = el('button', { type: 'button', class: 'pf-button pf-button--small pf-button--view' }, [
        d.resolvidoEm ? 'Reabrir' : 'Marcar resolvido',
      ]);
      b.addEventListener('click', async () => {
        b.disabled = true;
        await gravar(
          'POST',
          `${api(id)}/diario/${encodeURIComponent(d.id)}/resolver`,
          { versao: p.versao },
          d.resolvidoEm ? 'Registro reaberto.' : 'Registro resolvido.',
        );
        b.disabled = false;
      });
      acoes.push(b);
    }

    const { button, dialog } = justificar({
      dialogId: `pf-diario-anular-${d.id}`,
      botao: 'Anular',
      classe: 'pf-button--danger pf-button--small',
      titulo: 'Anular o registro do diário',
      texto: 'O registro continua visível, riscado, com a justificativa. Nada é apagado.',
      path: `${api(id)}/diario/${encodeURIComponent(d.id)}/anular`,
      versao: p.versao,
      sucesso: 'Registro anulado.',
    });
    acoes.push(button, dialog);
    return el('p', { class: 'pf-form-actions' }, acoes);
  }

  function formDiario(p) {
    const tipo = select(
      p.catalogo.diarioTipos.map((o) => [o.valor, o.rotulo]),
      'NOTA',
    );
    const data = input({ type: 'date', value: p.hoje });
    const texto = el('textarea', { rows: '3', maxlength: '2000' });
    const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Registrar']);
    const form = el('form', { class: 'pf-form', novalidate: '' }, [
      el('div', { class: 'pf-inline-form' }, [field('pf-diario-tipo', 'Tipo', tipo), field('pf-diario-data', 'Data', data)]),
      field('pf-diario-texto', 'Registro', texto),
      el('div', { class: 'pf-form-actions' }, [save]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      save.disabled = true;
      await gravar(
        'POST',
        `${api(id)}/diario`,
        { tipo: tipo.value, data: data.value, texto: texto.value, versao: p.versao },
        'Registro gravado no diário.',
        { tipo, data, texto },
        (c) => `pf-diario-${c}`,
      );
      save.disabled = false;
    });
    return form;
  }

  function diario(p, editavel) {
    const itens = p.diario.map((d) =>
      el('li', { class: 'pf-gep-diario-item', 'data-anulado': String(d.anulado) }, [
        el('p', {}, [
          el('strong', {}, [`${dataBR(d.data)} · ${d.tipoRotulo}`]),
          d.resolvidoEm ? ` · resolvido em ${dataBR(d.resolvidoEm)}` : '',
          d.anulado ? ` · anulado: ${d.motivoAnulacao}` : '',
        ]),
        el('p', { class: 'pf-pre-line pf-gep-diario-texto' }, [d.texto]),
        ...(editavel && !d.anulado ? [acoesDiario(p, d)] : []),
      ]),
    );
    return el('section', { 'aria-labelledby': 'pf-projeto-diario' }, [
      el('h2', { id: 'pf-projeto-diario' }, ['Diário']),
      ...(editavel ? [formDiario(p)] : []),
      itens.length ? el('ul', { class: 'pf-gep-diario' }, itens) : el('p', { class: 'pf-muted' }, ['Nenhum registro no diário.']),
    ]);
  }

  function textoWhatsApp() {
    const box = el('details', { class: 'pf-gep-whatsapp' }, [el('summary', {}, ['Texto do projeto para WhatsApp'])]);
    box.addEventListener('toggle', async () => {
      if (!box.open || box.dataset.carregado) return;
      box.dataset.carregado = '1';
      const r = await requestJson('GET', `${api(id)}/texto`);
      box.append(r.status === 200 ? copiavel('pf-projeto-texto', r.body.texto) : stateView('error', 'Não foi possível montar o texto.'));
    });
    return box;
  }

  const somenteLeitura = (p) =>
    el(
      'dl',
      { class: 'pf-details' },
      [
        ['Área / local', p.area],
        ['Responsável', p.responsavel],
        ['Patrocinador / aprovador', p.patrocinador],
        ['Início previsto', dataBR(p.inicioPrevisto)],
        ['Término previsto', dataBR(p.terminoPrevisto)],
        ['Término realizado', dataBR(p.terminoReal)],
        ['Orçamento previsto', reais(p.orcamentoPrevistoCentavos)],
        ['Realizado', reais(p.orcamentoRealCentavos)],
        ['Próxima entrega', p.proximaEntrega],
        ['Descrição', p.descricao],
      ].flatMap(([t, v]) => [el('dt', {}, [t]), el('dd', { class: 'pf-pre-line' }, [v || '—'])]),
    );

  function topo(p) {
    return el('header', { class: 'pf-gep-ficha-topo' }, [
      el('p', { class: 'pf-muted' }, [
        `${p.codigo || 'sem código'} · ${p.situacaoRotulo}${p.justificativa ? ` (${p.justificativa})` : ''}`,
      ]),
      el('h2', { class: 'pf-projeto-nome' }, [p.nome]),
      el('p', {}, [statusTag(p.status, p.statusRotulo), ` ${p.motivo}${p.manual ? ` · sinaleiro sugere ${p.sugeridoRotulo}` : ''}`]),
      el('p', {}, [`Fase: ${p.fase} · Avanço: ${avancoTexto(p.avanco)} · Prioridade: ${p.prioridadeRotulo}`]),
      ...(p.problemaPesos ? [el('p', { class: 'pf-note', role: 'note' }, [`Avanço sem conta: ${p.problemaPesos}`])] : []),
      el(
        'ol',
        { class: 'pf-gep-passos', 'aria-label': 'Andamento das etapas' },
        p.etapas.map((e, i) =>
          el('li', { 'data-atual': String(i === p.faseIdx), 'data-concluida': String(e.pct >= 100) }, [
            `${p.catalogo.etapas[i].curto} ${e.pct}%`,
          ]),
        ),
      ),
      ...(p.orcamentoPrevistoCentavos
        ? [
            el('p', { class: 'pf-muted' }, [
              `Gasto ${pctGasto(p.orcamentoRealCentavos, p.orcamentoPrevistoCentavos)}% do orçamento (${reais(p.orcamentoRealCentavos)} de ${reais(p.orcamentoPrevistoCentavos)})`,
            ]),
          ]
        : []),
    ]);
  }

  (async () => {
    const { status: code, body: p } = await requestJson('GET', api(id));
    if (code !== 200) {
      content.replaceChildren(loadError(code, p, 'Não foi possível carregar o projeto.'));
      return;
    }

    const editavel = p.podeEditar && p.situacao === 'ATIVO';
    content.replaceChildren(
      topo(p),
      ...(editavel ? [formCampos(p), formStatus(p)] : [somenteLeitura(p)]),
      etapas(p, editavel),
      diario(p, editavel),
      textoWhatsApp(),
      el('p', { class: 'pf-muted' }, [
        `Última alteração em ${dataBR(p.ultimaAtualizacao)} por ${p.atualizadoPor}. Criado por ${p.criadoPor}.`,
      ]),
      ...(p.podeEditar ? [el('div', { class: 'pf-form-actions' }, situationDialog(p))] : []),
      // O servidor mostra o histórico a quem edita o módulo ou tem "Auditoria × ver" (composition.js).
      ...(can(user, 'projetos:edit') || can(user, 'audit:view') ? [historySection(`${api(id)}/historico`)] : []),
    );
  })();

  return [el('h1', {}, ['Projeto']), status.node, content, el('p', {}, [backToList()])];
}

// ------------------------------------------------------------------ reuniões

/** Pauta da reunião semanal e relatórios: copiar para WhatsApp, baixar .eml, imprimir, resumo mensal em PDF, planilha GEP. */
export function projetoReunioesPage() {
  const content = el('div', {}, [stateView('loading', 'Montando a pauta…')]);
  const agora = new Date();
  const mesAtual = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
  const mes = input({ type: 'month', value: mesAtual });
  const pdf = el('a', { class: 'pf-button pf-button--view', download: '', href: `${api()}/resumo.pdf?mes=${mesAtual}` }, [
    'Baixar o resumo do mês (PDF)',
  ]);
  mes.addEventListener('change', () => pdf.setAttribute('href', `${api()}/resumo.pdf?mes=${encodeURIComponent(mes.value)}`));

  (async () => {
    const { status: code, body } = await requestJson('GET', `${api()}/pauta`);
    if (code !== 200) {
      content.replaceChildren(loadError(code, body, 'Não foi possível montar a pauta.'));
      return;
    }

    const imprimir = el('button', { type: 'button', class: 'pf-button pf-button--view' }, ['Imprimir a pauta']);
    imprimir.addEventListener('click', () => window.print());
    content.replaceChildren(
      el('p', { class: 'pf-muted' }, [
        `Pauta de ${dataBR(body.hoje)}. O Pulso não envia nada: copie o texto ou baixe o e-mail e escolha para quem mandar.`,
      ]),
      el('p', { class: 'pf-form-actions pf-gep-nao-imprime' }, [
        imprimir,
        el('a', { class: 'pf-button pf-button--view', download: '', href: `${api()}/pauta.eml` }, ['Baixar o e-mail (.eml)']),
      ]),
      ...body.grupos.map((g) =>
        el('section', { class: 'pf-gep-pauta-grupo', 'data-grupo': g.chave }, [
          el('h3', {}, [`${g.titulo} (${g.itens.length})`]),
          g.itens.length
            ? el(
                'ul',
                {},
                g.itens.map((i) =>
                  el('li', {}, [
                    el('a', { href: `${BASE}/${encodeURIComponent(i.id)}`, 'data-link': '' }, [`${i.codigo || '—'} ${i.nome}`]),
                    ` — ${i.texto}`,
                  ]),
                ),
              )
            : el('p', { class: 'pf-muted' }, ['nenhum']),
        ]),
      ),
      el('details', { class: 'pf-gep-nao-imprime' }, [el('summary', {}, ['Texto para WhatsApp']), copiavel('pf-pauta-texto', body.texto)]),
    );
  })();

  return [
    el('h1', {}, ['Pauta e relatórios dos projetos']),
    el('section', { class: 'pf-gep-nao-imprime', 'aria-labelledby': 'pf-relatorios' }, [
      el('h2', { id: 'pf-relatorios' }, ['Relatórios']),
      el('div', { class: 'pf-inline-form' }, [field('pf-relatorio-mes', 'Mês do resumo', mes), el('p', {}, [pdf])]),
      el('p', {}, [
        el('a', { class: 'pf-button pf-button--view', download: '', href: `${api()}/planilha.xlsx` }, ['Baixar a planilha GEP (Excel)']),
      ]),
    ]),
    el('h2', {}, ['Pauta da reunião semanal']),
    content,
    el('p', { class: 'pf-gep-nao-imprime' }, [backToList()]),
  ];
}

// ------------------------------------------------------------------ importação

const base64DoArquivo = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

function tabelaPrevia(itens) {
  return el('div', { class: 'pf-grid-table-wrap' }, [
    el('table', { class: 'pf-grid-table' }, [
      el('caption', { class: 'pf-visually-hidden' }, ['O que a importação faz em cada projeto']),
      el('thead', {}, [
        el(
          'tr',
          {},
          ['Código', 'Projeto', 'O que muda'].map((t) => el('th', { scope: 'col' }, [t])),
        ),
      ]),
      el(
        'tbody',
        {},
        itens.map((i) =>
          el('tr', {}, [
            el('td', { 'data-label': 'Código' }, [i.codigo]),
            el('td', { 'data-label': 'Projeto' }, [i.nome]),
            el('td', { 'data-label': 'O que muda' }, [
              i.novo ? 'projeto novo' : i.mudancas.length ? i.mudancas.join(', ') : 'nada',
              i.marcouAte ? ` (etapas até ${i.marcouAte} concluídas pela fase da planilha)` : '',
            ]),
          ]),
        ),
      ),
    ]),
  ]);
}

/** Importação da planilha GEP: escolhe o arquivo, vê a prévia (nada é gravado) e confirma. */
export function projetoImportarPage({ user, navigate }) {
  const title = el('h1', {}, ['Importar a planilha GEP']);
  if (!can(user, 'projetos:create') || !can(user, 'projetos:edit')) {
    return [title, stateView('denied', 'Importar pede as permissões de criar e de editar projetos.', [backToList()])];
  }

  const status = createStatusRegion();
  const arquivo = el('input', { type: 'file', accept: '.xlsx,.xlsm,.xls' });
  const previa = el('div', {});

  async function verPrevia() {
    status.clear();
    previa.replaceChildren();
    const file = arquivo.files?.[0];
    if (!file) return;
    const enviado = { arquivo: await base64DoArquivo(file), nome: file.name };
    previa.replaceChildren(stateView('loading', 'Lendo a planilha…'));
    const { status: code, body } = await requestJson('POST', `${api()}/importacao/previa`, enviado);
    if (code !== 200) {
      previa.replaceChildren();
      status.error(body?.error ?? 'Não foi possível ler a planilha.');
      return;
    }

    const confirmar = el(
      'button',
      { type: 'button', class: 'pf-button pf-button--confirm', ...(body.erros.length ? { disabled: '' } : {}) },
      ['Importar'],
    );
    confirmar.addEventListener('click', async () => {
      confirmar.disabled = true;
      const r = await requestJson('POST', `${api()}/importacao`, enviado);
      if (r.status === 200) {
        navigate(BASE, { notice: `Planilha importada: ${r.body.novos} projeto(s) novo(s), ${r.body.atualizados} atualizado(s).` });
        return;
      }

      confirmar.disabled = false;
      status.error(r.body?.error ?? 'Não foi possível importar.');
    });
    const erros = [...body.erros, ...(body.errosOcultos ? [`… e mais ${body.errosOcultos} erro(s).`] : [])];
    previa.replaceChildren(
      el('h2', {}, ['Prévia (nada foi gravado ainda)']),
      el('p', {}, [
        `Abas lidas: "${body.abas.portfolio}"${body.abas.cronograma ? ` e "${body.abas.cronograma}"` : ''}. ${body.novos} novo(s), ${body.atualizados} atualizado(s), ${body.semMudanca} sem mudança.`,
      ]),
      ...(erros.length
        ? [
            el('div', { class: 'pf-note', role: 'alert' }, [
              el('p', {}, [el('strong', {}, ['Erros na planilha (corrija e escolha o arquivo de novo):'])]),
              el(
                'ul',
                {},
                erros.map((t) => el('li', {}, [t])),
              ),
            ]),
          ]
        : []),
      ...(body.avisos.length
        ? [
            el(
              'ul',
              { class: 'pf-muted' },
              body.avisos.map((t) => el('li', {}, [t])),
            ),
          ]
        : []),
      tabelaPrevia(body.itens),
      el('div', { class: 'pf-form-actions' }, [
        el('a', { href: BASE, 'data-link': '', class: 'pf-button pf-button--cancel' }, ['Cancelar']),
        confirmar,
      ]),
    );
  }

  arquivo.addEventListener('change', verPrevia);
  return [
    title,
    status.node,
    el('p', {}, [
      'A planilha precisa ter a aba "Portfólio GEP" (com as colunas Código e Projeto) e, se houver, a aba "Cronograma por etapas". O projeto casa pelo código; célula vazia não apaga nada; o % de uma etapa só sobe.',
    ]),
    field('pf-importar-arquivo', 'Planilha GEP (.xlsx)', arquivo),
    previa,
    el('p', {}, [backToList()]),
  ];
}
