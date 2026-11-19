// Gerador do mês (E5, plano da E5, seção 1; DA-17): as quedas de energia com data e hora (entram no mês pela data da queda),
// a observação do mês e o cálculo (R$/kW pela base de cálculo; cada cliente paga o seu % do total). Parâmetros e a divisão
// entre os clientes ficam na tela de parâmetros (com vigência, pela fila).
import { el } from '../dom.js';
import { createRows } from '../components/rows.js';
import { monthPage } from '../components/month-page.js';
import { weeklyRepeats } from '../weekly-repeat.js';

const shown = (value) => `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)} ${value.slice(11)}`;

/** @param {string} month AAAA-MM @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function geradorMonthPage(month, { navigate, takeFlash }) {
  return monthPage({
    month,
    key: 'gerador',
    title: 'Gerador G3',
    navigate,
    takeFlash,
    readOnlyText: 'Só consulta: o gerador deste mês está fechado, com fechamento pendente, ou você não lança no gerador.',
    sections: ({ data, editable, section, fieldOf, input }) => {
      let nodes;
      let payload = () => ({ itens: [] });
      let controlOf = () => null;
      if (editable) {
        const list = createRows({
          title: 'Ocorrências',
          item: 'Ocorrência',
          addLabel: 'Adicionar ocorrência',
          emptyText: 'Nenhuma queda de energia no mês.',
          initial: data.ocorrencias,
          fields: (values, prefix) => {
            const queda = input(`${prefix}-queda`, values.queda, { type: 'datetime-local' });
            const retorno = input(`${prefix}-retorno`, values.retorno, { type: 'datetime-local' });
            const obs = input(`${prefix}-obs`, values.obs, { maxlength: '200' });
            // DA-17: acima de 72 h, o servidor exige a confirmação explícita da duração.
            const confirmed = el('input', {
              id: `${prefix}-duracaoConfirmada`,
              type: 'checkbox',
              ...(values.duracaoConfirmada ? { checked: '' } : {}),
            });
            for (const control of [queda, retorno, obs]) control.removeAttribute('inputmode');
            // C2 (E9.1): as próximas semanas desta ocorrência, só dentro do mês da tela; entram na lista para revisão.
            const repeatStatus = el('p', { class: 'pf-field-hint', role: 'status', 'aria-live': 'polite' });
            const repeat = el('button', { type: 'button', class: 'pf-button pf-button--small' }, ['+ Repetir semanal']);
            repeat.addEventListener('click', () => {
              const existing = list.read().map((row) => row.queda);
              const result = weeklyRepeats({ queda: queda.value, retorno: retorno.value }, month, existing);
              if (!result.ok) {
                repeatStatus.textContent = result.reason;
                return;
              }

              const added = list.addRows(result.rows.map((row) => ({ ...row, obs: obs.value, duracaoConfirmada: confirmed.checked })));
              repeatStatus.textContent = `${added.length} ocorrência(s) acrescentada(s) para revisão. Confira e clique em "Gravar ocorrências".`;
              added[0].first.focus();
            });
            return {
              nodes: [
                fieldOf(queda, 'Queda (data e hora)'),
                fieldOf(retorno, 'Retorno (data e hora)'),
                el('div', { class: 'pf-picker-option' }, [
                  confirmed,
                  el('label', { for: confirmed.id }, ['Confirmo a duração (queda de mais de 72 horas)']),
                ]),
                fieldOf(obs, 'Observação'),
                el('div', { class: 'pf-form-actions' }, [repeat]),
                repeatStatus,
              ],
              read: () => ({ queda: queda.value, retorno: retorno.value, obs: obs.value, duracaoConfirmada: confirmed.checked }),
              first: queda,
              controls: { queda, retorno, obs, duracaoConfirmada: confirmed },
            };
          },
        });
        nodes = [list.node];
        payload = () => ({ itens: list.read() });
        controlOf = (campo) => {
          const [, index, name] = /^itens\.(\d+)\.(\w+)$/.exec(campo) ?? [];
          return list.controlsAt(Number(index))?.[name] ?? null;
        };
      } else {
        nodes = data.ocorrencias.length
          ? [
              el(
                'ul',
                {},
                data.ocorrencias.map((o) => el('li', {}, [`${shown(o.queda)} → ${shown(o.retorno)}${o.obs ? ` (${o.obs})` : ''}`])),
              ),
            ]
          : [el('p', { class: 'pf-muted' }, ['Nenhuma queda de energia no mês.'])];
      }

      const note = el('textarea', { id: 'pf-gerador-observacao', maxlength: '4000', rows: '4', ...(editable ? {} : { disabled: '' }) }, [
        data.observacao,
      ]);
      return [
        // E9.3 (DA-81, C8): o preço do diesel é dado do mês, lançado aqui, sem aprovação. Vazio = o parâmetro com vigência.
        (() => {
          const diesel = input('pf-gerador-precoDiesel', data.valores?.precoDiesel ?? '');
          return section({
            name: 'valores',
            heading: 'Preço do diesel do mês',
            saveLabel: 'Gravar preço do diesel',
            hint: 'Preço médio do diesel no mês (R$/L), sem aprovação. Vazio = o valor do parâmetro com vigência (Parâmetros).',
            open: true,
            nodes: [
              fieldOf(
                diesel,
                'Preço médio do diesel (R$/L)',
                data.padroes?.precoDiesel
                  ? `Ex.: 6,49. Vazio = o parâmetro: R$ ${data.padroes.precoDiesel}/L.`
                  : 'Ex.: 6,49. Sem parâmetro: lance no mês.',
              ),
            ],
            payload: () => ({ precoDiesel: diesel.value }),
            controlOf: (campo) => (campo === 'precoDiesel' ? diesel : null),
          });
        })(),
        section({
          name: 'ocorrencias',
          heading: 'Ocorrências (quedas de energia)',
          saveLabel: 'Gravar ocorrências',
          hint: 'Queda e retorno com data e hora: a virada de dia sai das datas. A ocorrência entra no mês pela data da queda.',
          open: true,
          nodes,
          payload,
          controlOf,
        }),
        section({
          name: 'observacao',
          heading: 'Observação do mês',
          saveLabel: 'Gravar observação',
          hint: 'Texto livre (ex.: divergência entre os apontamentos). Não entra no cálculo.',
          nodes: [fieldOf(note, 'Observação')],
          payload: () => ({ texto: note.value }),
          controlOf: (campo) => (campo === 'texto' ? note : null),
        }),
      ];
    },
    calcPairs: (calc) => [
      ['Valor do kW (R$/kW)', calc.resumo.valorKw],
      ['Consumo (litros)', calc.resumo.litros],
      ['Geração (kW)', calc.resumo.kw],
      ['Total do gerador', calc.resumo.total],
      ['Total cobrado', calc.resumo.totalCobrado],
      ['Cobrado − total', calc.resumo.diferenca],
    ],
    calcBlocks: (calc) =>
      calc.ocorrencias.length
        ? [
            el('h3', {}, ['Ocorrências']),
            el(
              'ul',
              {},
              calc.ocorrencias.map((o) =>
                el('li', {}, [`${shown(o.queda)} → ${shown(o.retorno)}: ${o.horas} h · ${o.litros} L · ${o.kw} kW · ${o.valor}`]),
              ),
            ),
          ]
        : [],
    lineDetail: (line) => `${line.pct} · ${line.litros} L · ${line.kw} kW`,
  });
}
