// Lixo orgânico do mês (E5, docs/regras/lixo.md): os valores do mês (lixo G1/G2, lixo G3 e CADRI), a observação e o cálculo
// — (A) lixo, (B) distribuição da Via, (C) ADM e o ajuste do contrato fixo de cada cliente. Pesos, taxa adm., contrato e o
// bloco G1/G2 ficam na tela de parâmetros (com vigência, pela fila).
import { el } from '../dom.js';
import { monthPage } from '../components/month-page.js';

const FIELDS = Object.freeze([
  ['lixoG12', 'Lixo orgânico G1/G2 (R$)'],
  ['lixoG3', 'Lixo orgânico G3 (R$)'],
  ['cadri', 'CADRI — taxa anual da prefeitura (R$)', 'Só no mês em que é paga; fica fora da base da taxa adm.'],
]);

/** @param {string} month AAAA-MM @param {{ navigate: Function, takeFlash: () => string|null }} context */
export function lixoMonthPage(month, { navigate, takeFlash }) {
  return monthPage({
    month,
    key: 'lixo',
    title: 'Lixo orgânico',
    navigate,
    takeFlash,
    readOnlyText: 'Só consulta: o lixo deste mês está fechado, com fechamento pendente, ou você não lança no lixo.',
    sections: ({ data, editable, section, fieldOf, input }) => {
      const controls = Object.fromEntries(FIELDS.map(([key]) => [key, input(`pf-lixo-${key}`, data.valores[key])]));
      const note = el('textarea', { id: 'pf-lixo-observacao', maxlength: '4000', rows: '4', ...(editable ? {} : { disabled: '' }) }, [
        data.observacao,
      ]);
      return [
        section({
          name: 'valores',
          heading: 'Valores do mês',
          saveLabel: 'Gravar valores',
          hint: 'Lance os valores do mês. Caminhão, controle de pragas e as regras do rateio são parâmetros com vigência.',
          open: true,
          nodes: FIELDS.map(([key, label, hint]) => fieldOf(controls[key], label, hint ?? null)),
          payload: () => Object.fromEntries(FIELDS.map(([key]) => [key, controls[key].value])),
          controlOf: (campo) => controls[campo] ?? null,
        }),
        section({
          name: 'observacao',
          heading: 'Observação do mês (premissas)',
          saveLabel: 'Gravar observação',
          hint: 'Texto livre (ex.: as premissas do rateio). Não entra no cálculo.',
          nodes: [fieldOf(note, 'Observação')],
          payload: () => ({ texto: note.value }),
          controlOf: (campo) => (campo === 'texto' ? note : null),
        }),
      ];
    },
    calcPairs: (calc) => [
      ['Lixo a ratear (G1/G2 + G3)', calc.resumo.lixo],
      ['Taxa adm. (sobre lixo + caminhão + pragas)', calc.resumo.taxaAdm],
      ['Pool ADM (caminhão + pragas + taxa adm. + CADRI)', calc.resumo.poolAdm],
      ['Total a ratear', calc.resumo.total],
      ['Contrato fixo: calculado', calc.resumo.calculadoContrato],
      ['Excedente do contrato redistribuído', calc.resumo.excedente],
      ...(calc.resumo.divisaoDividido
        ? [['Cliente dividido: G2 · G3 (informativo)', `${calc.resumo.divisaoDividido.g2} · ${calc.resumo.divisaoDividido.g3}`]]
        : []),
      ['Total cobrado', calc.resumo.totalCobrado],
      ['Cobrado − total', calc.resumo.diferenca],
    ],
    lineDetail: (line) => `${line.papel}${line.pct ? ` · ${line.pct}` : ''}`,
  });
}
