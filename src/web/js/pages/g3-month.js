// Energia G3 do mês (E2, plano da E2, seções 4 e 6): as entradas da competência — campos do mês, espelho da fatura ENEL,
// custos por categoria, leituras dos relógios, consumos e CM % da planilha, câmaras. Cada seção é gravada inteira, sem fila
// (a revisão é o fechamento, aprovado), e só com o G3 do mês aberto ou em conferência; o servidor decide e a tela só mostra.
// O cadastro (linhas, categorias, relógios) é o que vale no mês (DA-49). Números em pt-BR pelo leitor único do servidor.
// Erro de um campo (o servidor diz qual: "itens.2.quantidade"): a seção abre, o campo fica marcado com a mensagem embaixo e
// recebe o foco (QA da E2, item 4).
import { el } from '../dom.js';
import { whereHint } from '../components/where-hint.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { createRows, field, select } from '../components/rows.js';
import { requestJson } from '../api.js';
import { calculationBlock } from './g3-calculation.js';

const monthText = (month) => `${month.slice(5)}/${month.slice(0, 4)}`;
const SAVED = 'Seção gravada. Ela entra no próximo cálculo do mês.';
const WEEKS = Object.freeze(['sem1', 'sem2', 'sem3', 'sem4', 'sem5']);

/**
 * @param {string} month AAAA-MM
 * @param {{ navigate: Function, takeFlash: () => string|null }} context
 */
export function g3MonthPage(month, { navigate, takeFlash, user }) {
  const title = el('h1', {}, [`Energia G3 — ${monthText(month)}`]);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando as entradas do mês…')]);
  const path = `/g3/meses/${encodeURIComponent(month)}`;
  const back = () =>
    el('a', { href: `/competencias/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button' }, ['Voltar à competência']);

  (async () => {
    const { status: code, body: data } = await requestJson('GET', `/api/g3/meses/${encodeURIComponent(month)}/entradas`);
    if (code !== 200) {
      const kind = code === 403 ? 'denied' : code === 404 ? 'notFound' : 'error';
      body.replaceChildren(
        stateView(kind, code === 404 ? 'A competência deste mês não está aberta.' : (data?.error ?? 'Não foi possível carregar.'), [
          back(),
        ]),
      );
      return;
    }

    const editable = data.podeEditar;
    let clients = [];
    if (editable) {
      const answer = await requestJson('GET', '/api/clientes/opcoes');
      clients = answer.status === 200 ? answer.body.itens.map((c) => ({ valor: c.id, rotulo: c.nome })) : [];
    }

    /** Campo com rótulo, dica e o lugar da mensagem de erro (`#<id>-erro`, usado por status.fieldErrors). */
    const fieldOf = (control, label, hint = null) => {
      const node = field(control, label, hint);
      const error = el('p', { id: `${control.id}-erro`, class: 'pf-field-error', hidden: '' });
      control.setAttribute('aria-describedby', [control.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
      node.append(error);
      return node;
    };

    const input = (id, value, attributes = {}) =>
      el('input', { id, type: 'text', inputmode: 'decimal', value: value ?? '', ...(editable ? {} : { disabled: '' }), ...attributes });

    /** Uma seção recolhível com o formulário; `read` monta o corpo da API; `controlOf(campo)` acha o campo do erro. */
    const section = ({ key, heading, saveLabel, hint, nodes, read, controlOf = () => null, open = false }) => {
      const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, [saveLabel]);
      const form = el('form', { class: 'pf-form', novalidate: '' }, [
        ...(hint ? [el('p', { class: 'pf-muted' }, [hint])] : []),
        ...nodes,
        ...(editable ? [el('div', { class: 'pf-form-actions' }, [save])] : []),
      ]);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.disabled) return;
        status.clear();
        for (const control of form.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid');
        for (const error of form.querySelectorAll('.pf-field-error')) error.hidden = true;
        save.disabled = true;
        const url = `/api/g3/meses/${encodeURIComponent(month)}/entradas/${key}`;
        const { status: result, body: reply } = await requestJson('PUT', url, { ...read(), versao: data.versao });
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
          return;
        }

        const reload = el('a', { href: path, 'data-link': '' }, ['Recarregar os dados']);
        status.error(
          result === 0 ? 'Não foi possível conectar ao servidor.' : (reply?.error ?? 'Não foi possível gravar.'),
          result === 409 ? [reload] : [],
        );
      });
      const details = el('details', { class: 'pf-disclosure', ...(open ? { open: '' } : {}) }, [el('summary', {}, [heading]), form]);
      return details;
    };

    // Campos do mês (DA-06, DA-09, DA-11).
    const fields = {
      cmFonte: select('pf-g3-cmFonte', data.opcoes.fontesCm, data.campos.cmFonte, 'Padrão do parâmetro'),
      baseAj9: input('pf-g3-baseAj9', data.campos.baseAj9),
      vucKwh: input('pf-g3-vucKwh', data.campos.vucKwh),
      manutencaoDesignada: input('pf-g3-manutencaoDesignada', data.campos.manutencaoDesignada),
    };
    if (!editable) fields.cmFonte.setAttribute('disabled', '');
    /** DA-51: "Copiar do mês anterior" só PREENCHE a manutenção designada para conferência; gravar continua com a pessoa. */
    function copyPrevious() {
      const [year, number] = month.split('-').map(Number);
      const previous = number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`;
      const label = `${previous.slice(5)}/${previous.slice(0, 4)}`;
      const note = el('p', { class: 'pf-muted', role: 'status' });
      const button = el('button', { type: 'button', class: 'pf-button pf-button--small' }, ['Copiar do mês anterior']);
      button.addEventListener('click', async () => {
        button.disabled = true;
        const { status: result, body: reply } = await requestJson('GET', `/api/g3/meses/${encodeURIComponent(previous)}/entradas`);
        button.disabled = false;
        const value = result === 200 ? reply?.campos?.manutencaoDesignada : null;
        if (!value) {
          note.textContent = `Sem manutenção designada em ${label}: nada copiado.`;
          return;
        }

        fields.manutencaoDesignada.value = value;
        note.textContent = `Copiado de ${label} (R$ ${value}): confira e grave (nada foi gravado ainda).`;
        fields.manutencaoDesignada.focus();
      });
      return el('div', { class: 'pf-field' }, [button, note]);
    }

    const monthSection = section({
      key: 'mes',
      saveLabel: 'Gravar campos do mês',
      heading: 'Campos do mês',
      open: true,
      nodes: [
        fieldOf(
          fields.cmFonte,
          'Fonte do CM % deste mês',
          'Planilha (coluna L), regra (ALVO ± ajuste AC) ou simples. Vazio = o parâmetro.',
        ),
        fieldOf(fields.baseAj9, 'Base AJ9 do modo regra (kWh)', 'Digitada (DA-09).'),
        fieldOf(fields.vucKwh, 'kWh das tomadas de carro elétrico (VUC)', 'Vazio = usa o custo da categoria VUC.'),
        fieldOf(fields.manutencaoDesignada, 'Manutenção designada (R$)', 'Cobrada só do cliente designado (DA-06).'),
        ...(editable ? [copyPrevious()] : []),
      ],
      read: () => Object.fromEntries(Object.entries(fields).map(([key, control]) => [key, control.value])),
      controlOf: (campo) => fields[campo] ?? null,
    });

    // Espelho ENEL: R$ de todas as linhas; quantidade só nas linhas com unidade.
    const mirror = data.espelho.map((line, index) => {
      const quantity = line.unidade ? input(`pf-g3-espelho-${index}-q`, line.quantidade) : null;
      const value = input(`pf-g3-espelho-${index}-v`, line.valor);
      return { line, quantity, value };
    });
    const mirrorSection = section({
      key: 'espelho',
      saveLabel: 'Gravar espelho',
      heading: 'Espelho da fatura ENEL',
      hint: 'Tarifa = (soma do R$ + Mercado Livre) ÷ (kWh ponta + fora ponta). Linha em branco não é gravada.',
      nodes: mirror.length
        ? mirror.map(({ line, quantity, value }) =>
            el('fieldset', { class: 'pf-row' }, [
              el('legend', {}, [line.nome]),
              ...(quantity ? [fieldOf(quantity, `Quantidade (${line.unidade})`)] : []),
              fieldOf(value, 'Valor (R$)'),
            ]),
          )
        : [el('p', { class: 'pf-muted' }, ['Nenhuma linha do espelho vale neste mês (veja "Cadastros do G3").'])],
      read: () => ({
        itens: mirror.map(({ line, quantity, value }) => ({ linha: line.linha, quantidade: quantity?.value ?? '', valor: value.value })),
      }),
      controlOf: (campo) => {
        const [, index, name] = /^itens\.(\d+)\.(quantidade|valor)$/.exec(campo) ?? [];
        const row = mirror[Number(index)];
        return row ? (name === 'quantidade' ? row.quantity : row.value) : null;
      },
    });

    const simpleList = ({ key, heading, saveLabel, hint, rows, idKey, labelOf }) => {
      const controls = rows.map((row, index) => ({ row, control: input(`pf-g3-${key}-${index}`, row.valor) }));
      return section({
        key,
        heading,
        saveLabel,
        hint,
        nodes: controls.length
          ? controls.map(({ row, control }) => fieldOf(control, labelOf(row)))
          : [el('p', { class: 'pf-muted' }, ['Nenhum item do cadastro vale neste mês (veja "Cadastros do G3").'])],
        read: () => ({ itens: controls.map(({ row, control }) => ({ [idKey]: row[idKey], valor: control.value })) }),
        controlOf: (campo) => controls[Number(/^itens\.(\d+)\.valor$/.exec(campo)?.[1] ?? -1)]?.control ?? null,
      });
    };
    const costSection = simpleList({
      key: 'custos',
      heading: 'Custos do mês',
      saveLabel: 'Gravar custos',
      hint: 'A = soma das categorias que entram em A. Linha em branco não é gravada.',
      rows: data.custos,
      idKey: 'categoria',
      labelOf: (row) => `${row.nome} (R$)${row.entraEmA ? ' — entra em A' : ''}`,
    });
    const meterSection = simpleList({
      key: 'relogios',
      heading: 'Leituras dos relógios',
      saveLabel: 'Gravar leituras',
      hint: 'Leitura (× fator dos relógios) ou kWh direto, conforme o cadastro.',
      rows: data.relogios,
      idKey: 'relogio',
      labelOf: (row) => `${row.nome} — ${row.unidadeRotulo}`,
    });

    /**
     * Linhas por cliente (consumos e câmaras): repetíveis na edição, lista na consulta. As semanas 1 a 5 viram as colunas
     * sem1..sem5 na tela e voltam como a lista "semanas" da API (demonstrativo e Excel interno; fora do cálculo).
     */
    const clientRows = ({ key, heading, saveLabel, hint, item, rows: apiRows, columns: own }) => {
      const columns = [...own, ...WEEKS.map((week, index) => [week, `SEM ${index + 1} (kWh)`])];
      const rows = apiRows.map((row) => ({ ...row, ...Object.fromEntries(WEEKS.map((week, index) => [week, row.semanas[index]])) }));
      const pack = (values) => ({
        ...Object.fromEntries(Object.entries(values).filter(([name]) => !WEEKS.includes(name))),
        semanas: WEEKS.map((week) => values[week]),
      });
      if (!editable) {
        return section({
          key,
          heading,
          saveLabel,
          hint,
          nodes: rows.length
            ? [
                el(
                  'ul',
                  { class: 'pf-list-cards' },
                  rows.map((row) =>
                    el('li', { class: 'pf-card pf-list-card' }, [
                      el('p', { class: 'pf-list-card-title' }, [row.clienteNome, ...(row.codigo ? [` — ${row.codigo}`] : [])]),
                      ...columns
                        .filter(([name]) => name !== 'codigo')
                        .map(([name, label]) => el('p', { class: 'pf-muted' }, [`${label}: ${row[name] || '—'}`])),
                    ]),
                  ),
                ),
              ]
            : [el('p', { class: 'pf-muted' }, ['Nada lançado.'])],
          read: () => ({}),
        });
      }

      const list = createRows({
        title: heading,
        item,
        addLabel: `Adicionar ${item.toLowerCase()}`,
        emptyText: 'Nada lançado.',
        initial: rows,
        fields: (values, prefix) => {
          const client = select(`${prefix}-cliente`, clients, values.cliente ?? '', 'Escolha o cliente');
          const controls = columns.map(([name]) => [
            name,
            input(`${prefix}-${name}`, values[name], name === 'codigo' ? { inputmode: 'text', maxlength: '40' } : {}),
          ]);
          return {
            nodes: [
              fieldOf(client, 'Cliente'),
              ...controls.map(([name, control]) => fieldOf(control, columns.find(([n]) => n === name)[1])),
            ],
            read: () => pack({ cliente: client.value, ...Object.fromEntries(controls.map(([name, control]) => [name, control.value])) }),
            first: client,
            controls: { cliente: client, ...Object.fromEntries(controls) },
          };
        },
      });
      return section({
        key,
        heading,
        saveLabel,
        hint,
        nodes: [list.node],
        read: () => ({ itens: list.read() }),
        controlOf: (campo) => {
          const [, index, name] = /^itens\.(\d+)\.(\w+)$/.exec(campo) ?? [];
          return list.controlsAt(Number(index))?.[name] ?? null;
        },
      });
    };
    const consumptionSection = clientRows({
      key: 'consumos',
      saveLabel: 'Gravar consumos',
      heading: 'Consumos e CM % da planilha',
      hint: 'Apoio e CM em kWh; o CM % da planilha (coluna L) é usado quando a fonte do mês é "planilha".',
      item: 'Cliente',
      rows: data.consumos,
      columns: [
        ['apoioKwh', 'Apoio (kWh)'],
        ['cmKwh', 'CM (kWh)'],
        ['cmPct', 'CM % da planilha'],
      ],
    });
    const chamberSection = clientRows({
      key: 'camaras',
      saveLabel: 'Gravar câmaras',
      heading: 'Câmaras',
      hint: 'kWh por câmara: entra no ajuste AC do modo "regra" do CM %. As semanas 1 a 5 vão para o demonstrativo ("Consumo por câmara").',
      item: 'Câmara',
      rows: data.camaras,
      columns: [
        ['codigo', 'Código da câmara'],
        ['kwh', 'kWh'],
      ],
    });

    // Cálculo do mês (versão gravada, controles e foto do fechamento).
    const calcAnswer = await requestJson('GET', `/api/g3/meses/${encodeURIComponent(month)}/calculo`);
    const calcNode =
      calcAnswer.status === 200
        ? calculationBlock({
            month,
            data: calcAnswer.body,
            canCalculate: editable && calcAnswer.body.podeCalcular,
            status,
            navigate,
            path,
            requestJson,
          })
        : stateView('error', calcAnswer.body?.error ?? 'Não foi possível carregar o cálculo.');

    body.replaceChildren(
      el('div', { class: 'pf-detail-actions' }, [back()]),
      ...(editable
        ? []
        : [
            el('p', { class: 'pf-d10', role: 'note' }, [
              'Só consulta: o G3 deste mês está fechado, com fechamento pendente, ou você não lança no G3.',
            ]),
          ]),
      monthSection,
      mirrorSection,
      costSection,
      meterSection,
      consumptionSection,
      chamberSection,
      calcNode,
    );
  })();

  return [
    title,
    whereHint(
      [
        {
          text: 'Exceção do mês (ajuste em R$ ou kWh mostrado ao cliente): na competência, em "Lançar ajuste (exceção do mês) em Energia G3".',
          href: `/competencias/${encodeURIComponent(month)}`,
          link: 'Abrir a competência',
          permission: 'competences:view',
        },
        {
          text: 'Relógios e a tabela de divisão do Relógio 6 (vestiário): em Cadastros do G3 e em Parâmetros.',
          href: '/g3/cadastros',
          link: 'Abrir os cadastros do G3',
          permission: 'g3-setup:view',
        },
      ],
      user,
    ),
    status.node,
    body,
  ];
}
