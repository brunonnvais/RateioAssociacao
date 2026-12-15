// Energia G1+G2 do mês (E3, plano da E3, seções 2 a 4): custos por categoria (as que valem no mês), kWh por cliente e o
// cálculo (tarifa = Σ custos ÷ Σ kWh; cada cliente kWh × tarifa; a soma fecha exata com o total). Cada seção é gravada inteira,
// sem fila, só com o G1+G2 do mês aberto ou em conferência; o servidor decide, calcula e formata — a tela só mostra.
// Erro de um campo: a seção abre, o campo fica marcado e recebe o foco (padrão da E2).
import { el } from '../dom.js';
import { EXEMPLOS } from '../components/exemplos.js';
import { whereHint } from '../components/where-hint.js';
import { stateView } from '../components/state.js';
import { createStatusRegion } from '../components/form-status.js';
import { createRows, field, select } from '../components/rows.js';
import { requestJson } from '../api.js';

const monthText = (month) => `${month.slice(5)}/${month.slice(0, 4)}`;
const SAVED = 'Seção gravada. Ela entra no próximo cálculo do mês.';
const when = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/**
 * @param {string} month AAAA-MM
 * @param {{ navigate: Function, takeFlash: () => string|null }} context
 */
export function g1g2MonthPage(month, { navigate, takeFlash, user }) {
  const title = el('h1', {}, [`Energia G1+G2 — ${monthText(month)}`]);
  const status = createStatusRegion({ notice: takeFlash() });
  const body = el('div', { class: 'pf-detail' }, [stateView('loading', 'Carregando as entradas do mês…')]);
  const path = `/g1g2/meses/${encodeURIComponent(month)}`;
  const api = `/api/g1g2/meses/${encodeURIComponent(month)}`;
  const back = () =>
    el('a', { href: `/competencias/${encodeURIComponent(month)}`, 'data-link': '', class: 'pf-button' }, ['Voltar à competência']);

  (async () => {
    const { status: code, body: data } = await requestJson('GET', `${api}/entradas`);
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

    const fieldOf = (control, label) => {
      const node = field(control, label);
      const error = el('p', { id: `${control.id}-erro`, class: 'pf-field-error', hidden: '' });
      control.setAttribute('aria-describedby', error.id);
      node.append(error);
      return node;
    };
    const input = (id, value) =>
      el('input', { id, type: 'text', inputmode: 'decimal', value: value ?? '', ...(editable ? {} : { disabled: '' }) });

    /** Seção recolhível com o formulário; `read` monta o corpo; `controlOf(campo)` acha o campo do erro. */
    const section = ({ key, heading, saveLabel, hint, nodes, read, controlOf, open = false }) => {
      const save = el('button', { type: 'submit', class: 'pf-button pf-button--confirm' }, [saveLabel]);
      const form = el('form', { class: 'pf-form', novalidate: '' }, [
        el('p', { class: 'pf-muted' }, [hint]),
        ...nodes,
        ...(editable ? [el('div', { class: 'pf-form-actions' }, [save])] : []),
      ]);
      const details = el('details', { class: 'pf-disclosure', ...(open ? { open: '' } : {}) }, [el('summary', {}, [heading]), form]);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.disabled) return;
        status.clear();
        for (const control of form.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid');
        for (const error of form.querySelectorAll('.pf-field-error')) error.hidden = true;
        save.disabled = true;
        const { status: result, body: reply } = await requestJson('PUT', `${api}/entradas/${key}`, { itens: read(), versao: data.versao });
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
      return details;
    };

    const costs = data.custos.map((row, index) => ({
      row,
      control: input(`pf-g1g2-custo-${index}`, row.valor),
      // DA-23: a manutenção G1/G2 tem o % (já com o padrão) e a justificativa quando o % é outro.
      pct: row.manutencao ? input(`pf-g1g2-custo-${index}-pct`, row.pctManutencao || data.manutencaoPctPadrao) : null,
      reason: row.manutencao
        ? el(
            'textarea',
            {
              id: `pf-g1g2-custo-${index}-justificativa`,
              maxlength: '500',
              placeholder: EXEMPLOS.manutencaoG1g2,
              rows: '2',
              ...(editable ? {} : { disabled: '' }),
            },
            [row.justificativaManutencao],
          )
        : null,
    }));
    const review = (row) =>
      row.revisar
        ? [
            el('p', { class: 'pf-d10', role: 'note' }, [
              row.manutencao
                ? `${row.nome}: agora é a manutenção G1/G2. O valor deve ser o TOTAL do serviço (não a parte do G1/G2): confira o valor e o % e grave.`
                : `${row.nome}: o custo foi lançado com o % da manutenção, e a categoria não tem mais esse papel. Confira o valor e grave.`,
            ]),
          ]
        : [];
    const costNodes = ({ row, control, pct, reason }) =>
      row.manutencao
        ? [
            ...review(row),
            fieldOf(control, `${row.nome}: valor total do serviço (R$)`),
            // Teste do Pedro de 12/12 (item 3): sem os parâmetros, o rótulo não mostra "?": o aviso do topo diz o que falta.
            fieldOf(pct, data.manutencaoPctMaximo ? `Manutenção G1/G2 (%) — de 0 a ${data.manutencaoPctMaximo}%` : 'Manutenção G1/G2 (%)'),
            fieldOf(
              reason,
              data.manutencaoPctPadrao
                ? `Justificativa (obrigatória se o % for diferente de ${data.manutencaoPctPadrao}%)`
                : 'Justificativa (obrigatória se o % for diferente do padrão)',
            ),
          ]
        : [...review(row), fieldOf(control, `${row.nome} (R$)`)];
    const costSection = section({
      key: 'custos',
      heading: 'Custos do mês',
      saveLabel: 'Gravar custos',
      hint: 'Todas as categorias que valem no mês somam no total. Linha em branco não é gravada.',
      open: true,
      nodes: costs.length
        ? [
            ...(data.manutencaoAviso
              ? [
                  el('p', { class: 'pf-d10', role: 'alert', id: 'pf-g1g2-manutencao-aviso' }, [
                    data.manutencaoAviso,
                    ' ',
                    el('a', { href: '/parametros', 'data-link': '' }, ['Abrir Parâmetros']),
                  ]),
                ]
              : []),
            ...costs.flatMap(costNodes),
          ]
        : [el('p', { class: 'pf-muted' }, ['Nenhuma categoria vale neste mês (veja "Cadastros do G1+G2").'])],
      read: () =>
        costs.map(({ row, control, pct, reason }) => ({
          categoria: row.categoria,
          valor: control.value,
          ...(row.manutencao ? { pctManutencao: pct.value, justificativaManutencao: reason.value } : {}),
        })),
      controlOf: (campo) => {
        const [, index, name] = /^itens\.(\d+)\.(valor|pctManutencao|justificativaManutencao)$/.exec(campo) ?? [];
        const cost = costs[Number(index ?? -1)];
        return (name === 'pctManutencao' ? cost?.pct : name === 'justificativaManutencao' ? cost?.reason : cost?.control) ?? null;
      },
    });

    let consumptionNodes;
    let readConsumption = () => [];
    let consumptionControl = () => null;
    if (editable) {
      const list = createRows({
        title: 'Consumos (kWh)',
        item: 'Cliente',
        addLabel: 'Adicionar cliente',
        emptyText: 'Nada lançado.',
        initial: data.consumos,
        fields: (values, prefix) => {
          const client = select(`${prefix}-cliente`, clients, values.cliente ?? '', 'Escolha o cliente');
          const kwh = input(`${prefix}-kwh`, values.kwh);
          return {
            nodes: [fieldOf(client, 'Cliente'), fieldOf(kwh, 'kWh do mês')],
            read: () => ({ cliente: client.value, kwh: kwh.value }),
            first: client,
            controls: { cliente: client, kwh },
          };
        },
      });
      consumptionNodes = [list.node];
      readConsumption = () => list.read();
      consumptionControl = (campo) => {
        const [, index, name] = /^itens\.(\d+)\.(\w+)$/.exec(campo) ?? [];
        return list.controlsAt(Number(index))?.[name] ?? null;
      };
    } else {
      consumptionNodes = data.consumos.length
        ? [
            el(
              'ul',
              {},
              data.consumos.map((row) => el('li', {}, [`${row.clienteNome}: ${row.kwh} kWh`])),
            ),
          ]
        : [el('p', { class: 'pf-muted' }, ['Nada lançado.'])];
    }

    const consumptionSection = section({
      key: 'consumos',
      heading: 'Consumos (kWh)',
      saveLabel: 'Gravar consumos',
      hint: 'O kWh de cada cliente no mês. O kWh de exibição (quando o cliente vê outro número) é um ajuste da competência e não muda o R$.',
      nodes: consumptionNodes,
      read: readConsumption,
      controlOf: consumptionControl,
    });

    // Cálculo do mês.
    const calcAnswer = await requestJson('GET', `${api}/calculo`);
    const calcNode =
      calcAnswer.status === 200
        ? calculation(calcAnswer.body, editable && calcAnswer.body.podeCalcular)
        : stateView('error', calcAnswer.body?.error ?? 'Não foi possível carregar o cálculo.');

    body.replaceChildren(
      el('div', { class: 'pf-detail-actions' }, [back()]),
      ...(editable
        ? []
        : [
            el('p', { class: 'pf-d10', role: 'note' }, [
              'Só consulta: o G1+G2 deste mês está fechado, com fechamento pendente, ou você não lança no G1+G2.',
            ]),
          ]),
      costSection,
      consumptionSection,
      calcNode,
    );
  })();

  /** Bloco "Cálculo": calcular (nova versão, sem fila), resumo, avisos, clientes e a foto do fechamento. */
  function calculation(data, canCalculate) {
    const children = [el('h2', { id: 'pf-g1g2-calculo' }, ['Cálculo'])];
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
      return el('section', { class: 'pf-block', 'aria-labelledby': 'pf-g1g2-calculo' }, children);
    }

    const r = calc.resumo;
    const pairs = [
      ['Tarifa (R$/kWh)', r.tarifa],
      ['Total de custos', r.totalCustos],
      ['kWh total', r.totalKwh],
      ['Total cobrado', r.totalCobrado],
      ['Cobrado − custos', r.diferenca],
    ];
    children.push(
      el('p', {}, [`Versão ${calc.versao} · calculado em ${when(calc.calculadoEm)}`]),
      ...(calc.atual === false
        ? [el('p', { class: 'pf-d10', role: 'note' }, ['As entradas ou o cadastro do mês mudaram depois deste cálculo: calcule de novo.'])]
        : []),
      el(
        'dl',
        { class: 'pf-details' },
        pairs.flatMap(([label, value]) => [el('dt', {}, [label]), el('dd', {}, [value])]),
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
      el('h3', {}, ['Por cliente']),
      el(
        'ul',
        { class: 'pf-list-cards' },
        calc.linhas.map((line) =>
          el('li', { class: 'pf-card pf-list-card' }, [
            el('p', { class: 'pf-list-card-title' }, [`${line.cliente} — ${line.total}`]),
            el('p', { class: 'pf-muted' }, [
              `${line.kwh} · ${line.pct} do consumo${line.kwhExibido ? ` · mostrado ao cliente: ${line.kwhExibido}` : ''}`,
            ]),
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
    return el('section', { class: 'pf-block', 'aria-labelledby': 'pf-g1g2-calculo' }, children);
  }

  return [
    title,
    whereHint(
      [
        {
          text: 'Exceção do mês (ajuste em R$ ou kWh mostrado ao cliente): na competência, em "Lançar ajuste (exceção do mês) em Energia G1+G2".',
          href: `/competencias/${encodeURIComponent(month)}`,
          link: 'Abrir a competência',
          permission: 'competences:view',
        },
      ],
      user,
    ),
    status.node,
    body,
  ];
}
