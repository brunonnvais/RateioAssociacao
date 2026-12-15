// E9.4 (DA-82): "Carga do SIGA" — o backup JSON do SIGA (botão "backup" da Home) vira UM pedido de aprovação com clientes,
// grupos, áreas do ABL, regra fiscal, contatos e parâmetros. O arquivo é lido NO NAVEGADOR e só as chaves dos rateios vão ao
// servidor (as fotos e o resto do backup ficam no computador). Prévia → (ajustar a qual cliente vai cada grafia) → enviar.
// Sem regra aqui: o plano, os erros e o pedido vêm do servidor.
import { el } from '../dom.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { field, monthInput, select } from '../components/rows.js';
import { requestJson } from '../api.js';
import { formatarNumeroPtBr } from '../compartilhado/numero-ptbr.js';

// As mesmas chaves de src/server/core/carga-siga/siga-backup.js (SIGA_KEYS).
const SIGA_KEYS = Object.freeze([
  'rateios_areas',
  'rateios_contatos',
  'rateios_lancamentos',
  'rateios_txadm_padrao',
  'energia_meses',
  'energia_g3_meses',
  'gerador_meses',
  'lixo_meses',
  'rateios_comunicado_template',
  'rateios_imposto_padrao',
]);
const ORIGINS = Object.freeze({ ABL: 'ABL', G1G2: 'G1+G2', G3: 'G3', GERADOR: 'Gerador', LIXO: 'Lixo' });
/** Parte do id a partir do nome (sem acento nem espaço). */
const foldId = (name) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .toLowerCase();
const currentMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date());

/** Só as chaves que a carga usa (o backup inteiro pode ter fotos e passar de vários MB). */
export function trimBackup(parsed) {
  if (!parsed || typeof parsed !== 'object' || parsed.app !== 'SIGA' || typeof parsed.dados !== 'object' || parsed.dados === null) {
    return null;
  }

  return {
    app: 'SIGA',
    versao: parsed.versao ?? null,
    dados: Object.fromEntries(SIGA_KEYS.map((key) => [key, parsed.dados[key] ?? null])),
  };
}

/** @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function cargaSigaPage({ navigate, takeFlash }) {
  const status = createStatusRegion({ notice: takeFlash() });
  const file = el('input', { id: 'pf-carga-arquivo', type: 'file', accept: '.json,application/json' });
  const month = monthInput('pf-carga-inicio', currentMonth());
  const previewButton = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Ver a prévia']);
  const result = el('div', { class: 'pf-carga-resultado', 'aria-live': 'polite' });
  let backup = null;
  let fileName = null;
  /** grafia do SIGA → cliente no Pulso (o que a pessoa mudou na prévia) */
  const mapa = {};
  /** Teste do Pedro de 12/12 (item 2): id da sugestão de de-para → true (juntar) ou false (manter separado). */
  const depara = {};
  let sequence = 0; // ids únicos dos campos da prévia

  /** Algo mudou depois da prévia: o envio some até a prévia ser refeita. */
  function staleSend() {
    const send = result.querySelector('form.pf-carga-envio');
    if (send)
      send.replaceWith(
        el('p', { class: 'pf-d10', role: 'note' }, ['Você mudou algo depois da prévia: clique em "Ver a prévia" de novo para enviar.']),
      );
  }

  async function readFile() {
    const chosen = file.files?.[0];
    if (!chosen) return 'Escolha o arquivo do backup do SIGA (.json).';
    try {
      const trimmed = trimBackup(JSON.parse(await chosen.text()));
      if (!trimmed) return 'Este arquivo não é um backup do SIGA (falta "app": "SIGA").';
      backup = trimmed;
      fileName = chosen.name;
      return null;
    } catch {
      return 'Não foi possível ler o arquivo: ele não é um JSON válido.';
    }
  }

  async function preview() {
    status.clear();
    const problem = await readFile();
    if (problem) {
      result.replaceChildren(stateView('error', problem));
      file.focus();
      return;
    }

    previewButton.disabled = true;
    result.replaceChildren(stateView('loading', 'Montando a prévia…'));
    const { status: code, body } = await requestJson('POST', '/api/carga-siga/previa', { backup, inicio: month.value, mapa, depara });
    previewButton.disabled = false;
    if (code !== 200) {
      result.replaceChildren(stateView('error', body?.error ?? 'Não foi possível montar a prévia. Tente novamente.'));
      if (body?.campo === 'inicio') month.focus();
      return;
    }

    showPlan(body);
  }

  const list = (items) =>
    el(
      'ul',
      {},
      items.map((item) => el('li', {}, [item])),
    );

  function showPlan(plan) {
    const novos = plan.clientes.filter((c) => !c.existe);
    const blocks = [];
    if (plan.erros.length) {
      blocks.push(
        el('div', { class: 'pf-d10', role: 'alert' }, [el('h2', {}, [`Corrija antes de enviar (${plan.erros.length})`]), list(plan.erros)]),
      );
    }

    // Item 2: o de-para sugerido — cada par precisa da decisão de quem carrega antes do envio.
    if (plan.sugestoes?.length) {
      const pending = plan.sugestoes.filter((s) => s.decisao === null).length;
      blocks.push(
        el('section', { class: 'pf-block' }, [
          el('h2', {}, [`De-para: o mesmo cliente com outro nome? (${plan.sugestoes.length}${pending ? `, ${pending} sem decisão` : ''})`]),
          el('p', { class: 'pf-muted' }, [
            'No SIGA, a energia, o gerador e o lixo usam nomes curtos e o ABL usa o nome completo. Para cada par, diga se é o mesmo cliente (um cadastro e um demonstrativo só) ou se são clientes diferentes. Depois, clique em "Ver a prévia" de novo.',
          ]),
          el(
            'ul',
            { class: 'pf-list-cards' },
            plan.sugestoes.map((sugestao) => {
              const base = `pf-carga-depara-${foldId(sugestao.id)}-${(sequence += 1)}`;
              const choice = (value, label) => {
                const input = el('input', {
                  id: `${base}-${value ? 'juntar' : 'separar'}`,
                  type: 'radio',
                  name: base,
                  ...((depara[sugestao.id] ?? sugestao.decisao) === value ? { checked: '' } : {}),
                });
                input.addEventListener('change', () => {
                  depara[sugestao.id] = value;
                  staleSend();
                });
                return el('div', { class: 'pf-picker-option' }, [input, el('label', { for: input.id }, [label])]);
              };
              return el('li', { class: 'pf-card pf-list-card' }, [
                el('p', { class: 'pf-list-card-title' }, [`"${sugestao.de}" → "${sugestao.para}"`]),
                el('p', { class: 'pf-muted' }, [`Por quê: ${sugestao.motivo}.`]),
                el('fieldset', { class: 'pf-rows' }, [
                  el('legend', {}, ['É o mesmo cliente?']),
                  choice(true, `Sim: juntar em "${sugestao.para}"`),
                  choice(false, 'Não: manter separados'),
                ]),
              ]);
            }),
          ),
        ]),
      );
    }

    // Clientes: cada grafia do SIGA com o cliente do Pulso a que vai; mudar o nome junta ou separa.
    const cards = plan.clientes.flatMap((client) =>
      client.variantes.map((variant, index) => {
        const id = `pf-carga-cliente-${foldId(variant.nome)}-${index}-${(sequence += 1)}`;
        const input = el('input', { id, type: 'text', maxlength: '60', value: mapa[variant.nome] ?? client.nome });
        input.addEventListener('change', () => {
          mapa[variant.nome] = input.value;
          staleSend();
        });
        return el('li', { class: 'pf-card pf-list-card' }, [
          el('p', { class: 'pf-list-card-title' }, [`"${variant.nome}"`]),
          el('p', { class: 'pf-muted' }, [
            `No SIGA: ${variant.origens.map((o) => ORIGINS[o] ?? o).join(', ')} · ${client.existe ? 'cliente que já existe no Pulso (não muda)' : 'cliente novo'}`,
          ]),
          field(input, 'Cliente no Pulso'),
        ]);
      }),
    );
    blocks.push(
      el('section', { class: 'pf-block' }, [
        el('h2', {}, [`Clientes (${novos.length} novos, ${plan.clientes.length - novos.length} já existentes)`]),
        el('p', { class: 'pf-muted' }, [
          'Grafias iguais sem acento e sem caixa já vão para o mesmo cliente. Para juntar duas grafias diferentes (ex.: um nome antigo), escreva o mesmo cliente nas duas e clique em "Ver a prévia" de novo. Cada grafia vira um "nome na planilha" do cliente.',
        ]),
        el('ul', { class: 'pf-list-cards' }, cards),
      ]),
    );

    blocks.push(
      el('section', { class: 'pf-block' }, [
        el('h2', {}, ['Cadastro']),
        list([
          `Grupos: ${plan.grupos.map((g) => `${g.codigo}${g.existe ? ' (já existe)' : ''}`).join(', ') || '—'}`,
          `Áreas do ABL: ${plan.areas.length} (${plan.areas.filter((a) => a.marcadoPorPadrao === false).length} desmarcadas no lançamento: vacância e "Outros")`,
          ...(plan.cadastros
            ? [
                `Categorias do G1+G2 novas: ${
                  plan.cadastros.G1G2.categorias
                    .filter((c) => !c.existe)
                    .map((c) => c.nome)
                    .join(', ') || '—'
                }`,
                `G3 — linhas do espelho ENEL: ${plan.cadastros.G3.linhas.filter((c) => !c.existe).length} novas; categorias: ${
                  plan.cadastros.G3.categorias
                    .filter((c) => !c.existe)
                    .map((c) => c.nome)
                    .join(', ') || '—'
                }`,
                `G3 — relógios: ${
                  plan.cadastros.G3.relogios
                    .filter((c) => !c.existe)
                    .map((c) => (c.cliente ? `${c.nome} (${c.cliente})` : c.nome))
                    .join(', ') || '—'
                }`,
              ]
            : []),
          `Modelo do comunicado do ABL: ${plan.modelo ? 'o do SIGA (fica ativo)' : 'não entra'}`,
          `Regra fiscal (NF e % de imposto): ${plan.clientes.filter((c) => c.fiscal).length} cliente(s)`,
          `Códigos CV: ${plan.clientes.reduce((sum, c) => sum + c.codigos.length, 0)}`,
          `Contatos: ${plan.clientes.reduce((sum, c) => sum + c.contatos, 0)}`,
        ]),
      ]),
      el('section', { class: 'pf-block' }, [
        el('h2', {}, ['Parâmetros (vigência a partir do mês inicial)']),
        list([
          ...plan.valores.map((v) => `${v.origem}: ${v.cliente ?? formatarNumeroPtBr(v.valor)}`),
          ...plan.distribuicoes.map(
            (d) => `${d.origem}: ${d.itens.map((i) => `${i.cliente} ${formatarNumeroPtBr(i.percentual)}%`).join('; ')}`,
          ),
        ]),
      ]),
      el('section', { class: 'pf-block' }, [el('h2', {}, ['Não entra na carga (fazer na tela)']), list(plan.naoImportado)]),
    );

    if (!plan.erros.length) blocks.push(sendForm());
    result.replaceChildren(...blocks);
  }

  function sendForm() {
    const reason = el('textarea', { id: 'pf-carga-justificativa', rows: '3', maxlength: '500' }, [
      `Carga inicial do SIGA (${fileName ?? 'backup'}).`,
    ]);
    const send = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, ['Enviar para aprovação (um pedido)']);
    const form = el('form', { class: 'pf-form pf-carga-envio', novalidate: '' }, [
      el('p', {}, ['Nada é gravado agora: o aprovador vê o resumo e aprova as duas etapas (cadastro e parâmetros) num pedido só.']),
      field(reason, 'Justificativa'),
      el('div', { class: 'pf-form-actions' }, [send]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      send.disabled = true;
      const { status: code, body } = await requestJson('POST', '/api/carga-siga', {
        backup,
        inicio: month.value,
        mapa,
        depara,
        justificativa: reason.value,
        arquivo: fileName,
      });
      send.disabled = false;
      if (code === 202) {
        navigate('/aprovacoes/minhas', { notice: 'Carga enviada para aprovação (um pedido). Nada muda até o aprovador decidir.' });
        return;
      }

      status.error(body?.error ?? 'Não foi possível enviar. Tente novamente.');
    });
    return form;
  }

  const form = el('form', { class: 'pf-form', novalidate: '' }, [
    field(file, 'Backup do SIGA (.json)', 'No SIGA, botão "backup" da Home. Só os dados dos rateios saem do seu computador.'),
    field(month, 'Mês inicial das vigências', 'Grupos, áreas, regra fiscal, códigos e parâmetros valem a partir deste mês.'),
    el('div', { class: 'pf-form-actions' }, [previewButton]),
  ]);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    preview();
  });
  // Revisão da E9.4 (M4): o envio é do plano que a pessoa viu. Mudou o arquivo ou o mês, a prévia precisa ser refeita (e o
  // mapa de grafias do arquivo anterior não vale para o novo).
  file.addEventListener('change', () => {
    backup = null;
    for (const key of Object.keys(mapa)) delete mapa[key];
    result.replaceChildren();
  });
  month.addEventListener('change', staleSend);

  return [
    el('h1', {}, ['Carga do SIGA']),
    el('p', { class: 'pf-muted' }, [
      'Traz do backup do SIGA os clientes, os grupos, as áreas do ABL, a regra fiscal, os contatos e os parâmetros, num pedido de aprovação só. CNPJ e razão social não existem no SIGA: complete depois, no cadastro.',
    ]),
    status.node,
    form,
    result,
    mergeSection(navigate),
  ];
}

/**
 * Teste do Pedro de 12/12 (NSI-231, item 2): unir um cliente que ficou DUPLICADO na carga (antes do de-para) no que fica.
 * Prévia sem gravar; o envio é UM pedido de aprovação (quem pede não aprova). O servidor recusa se o duplicado já tem dado de
 * mês, cálculo ou lançamento, ou se há conflito que pede decisão (mesmo grupo do ABL, mesmo parâmetro, mesma tabela).
 */
function mergeSection(navigate) {
  const box = el('div', {}, [stateView('loading', 'Carregando os clientes…')]);
  const out = el('div', { 'aria-live': 'polite' }, []);
  const section = el('details', { class: 'pf-disclosure' }, [
    el('summary', {}, ['Unir clientes duplicados (já cadastrados)']),
    el('p', { class: 'pf-muted' }, [
      'Para os nomes que a carga deixou em dobro (ex.: o nome antigo e o renomeado do mesmo cliente). O que é cadastro (nomes das planilhas, códigos, contatos, áreas do ABL, parâmetros) passa para o cliente que fica; o duplicado fica inativo. Nada se apaga.',
    ]),
    box,
    out,
  ]);
  let loaded = false;
  section.addEventListener('toggle', async () => {
    if (!section.open || loaded) return;
    loaded = true;
    const { status: code, body } = await requestJson('GET', '/api/clientes/opcoes');
    if (code !== 200) {
      box.replaceChildren(stateView(code === 403 ? 'denied' : 'error', body?.error ?? 'Não foi possível carregar os clientes.'));
      return;
    }

    const options = body.itens.map((c) => ({ valor: c.id, rotulo: c.nome }));
    const manter = select('pf-unir-manter', options, '', 'Escolha o cliente que fica');
    const juntar = select('pf-unir-juntar', options, '', 'Escolha o duplicado');
    const previewButton = el('button', { type: 'button', class: 'pf-button' }, ['Ver a prévia']);
    const sendButton = el('button', { type: 'button', class: 'pf-button pf-button--confirm', disabled: '' }, ['Enviar para aprovação']);
    const pair = () => ({ manter: manter.value, juntar: juntar.value });
    const stale = () => {
      sendButton.disabled = true;
      out.replaceChildren();
    };
    manter.addEventListener('change', stale);
    juntar.addEventListener('change', stale);
    previewButton.addEventListener('click', async () => {
      out.replaceChildren(stateView('loading', 'Montando a prévia…'));
      const { status: result, body: plan } = await requestJson('POST', '/api/clientes/unir/previa', pair());
      if (result !== 200) {
        out.replaceChildren(stateView('error', plan?.error ?? 'Não foi possível montar a prévia.'));
        return;
      }

      const list = (items) =>
        el(
          'ul',
          {},
          items.map((t) => el('li', {}, [t])),
        );
      out.replaceChildren(
        ...(plan.bloqueios.length
          ? [el('div', { class: 'pf-d10', role: 'alert' }, [el('p', {}, ['Não dá para unir:']), list(plan.bloqueios)])]
          : []),
        ...(plan.jaUnido ? [el('p', { class: 'pf-d10', role: 'note' }, ['Já unido: nada a fazer.'])] : []),
        el(
          'dl',
          { class: 'pf-summary' },
          Object.entries(plan.resumo).flatMap(([k, v]) => [el('dt', {}, [k]), el('dd', {}, [v])]),
        ),
      );
      sendButton.disabled = plan.bloqueios.length > 0 || plan.jaUnido;
    });
    sendButton.addEventListener('click', async () => {
      sendButton.disabled = true;
      const { status: result, body: reply } = await requestJson('POST', '/api/clientes/unir', pair());
      if (result === 202) {
        navigate('/carga-siga', {
          notice: [
            'União enviada para aprovação. ',
            el('a', { href: `/aprovacoes/${encodeURIComponent(reply.aprovacao)}`, 'data-link': '' }, ['Ver o pedido']),
          ],
        });
        return;
      }

      out.append(stateView('error', reply?.error ?? (result === 200 ? 'Já unido: nada a fazer.' : 'Não foi possível enviar.')));
    });
    box.replaceChildren(
      el('div', { class: 'pf-form' }, [
        field(manter, 'Cliente que fica'),
        field(juntar, 'Duplicado (fica inativo)'),
        el('div', { class: 'pf-form-actions' }, [previewButton, sendButton]),
      ]),
    );
  });
  return section;
}
