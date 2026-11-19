// Lixo orgânico do mês (E5, docs/regras/lixo.md): os valores do mês (lixo G1/G2, lixo G3 e CADRI), a observação e o cálculo
// — (A) lixo, (B) distribuição da Via, (C) ADM e o ajuste do contrato fixo de cada cliente. Pesos, taxa adm., contrato e o
// bloco G1/G2 ficam na tela de parâmetros (com vigência, pela fila). E9.3 (DA-81): as pesagens (kg) são dado do mês, lançadas
// aqui sem aprovação; vazio = o parâmetro com vigência.
import { el } from '../dom.js';
import { monthPage } from '../components/month-page.js';
import { requestJson } from '../api.js';

const FIELDS = Object.freeze([
  ['lixoG12', 'Lixo orgânico G1/G2 (R$)'],
  ['lixoG3', 'Lixo orgânico G3 (R$)'],
  ['cadri', 'CADRI — taxa anual da prefeitura (R$)', 'Só no mês em que é paga; fica fora da base da taxa adm.'],
]);

const PESAGENS = Object.freeze([
  ['pesagemG12', 'Pesagem do bloco G1/G2 (kg)'],
  ['pesagemClienteG2g3', 'Pesagem do cliente dividido G2/G3 (kg)', 'lixo.pesagem_cliente_g2g3'],
  ['pesagemClienteContrato', 'Pesagem do cliente com contrato fixo (kg)', 'lixo.pesagem_cliente_contrato'],
  ['pesagemVia', 'Pesagem da Via (kg)'],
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
        (() => {
          const weights = Object.fromEntries(PESAGENS.map(([key]) => [key, input(`pf-lixo-${key}`, data.pesagens?.[key] ?? '')]));
          // E9.3 (item 5): ao lado do papel, o cliente do cadastro que o ocupa no mês (lido dos parâmetros; sem permissão, só o papel).
          const nodes = PESAGENS.map(([key, label]) => fieldOf(weights[key], label));
          (async () => {
            const answer = await requestJson('GET', `/api/parametros?mes=${encodeURIComponent(month)}`);
            if (answer.status !== 200) return;
            PESAGENS.forEach(([key, , parameter], index) => {
              const role = parameter ? answer.body.itens.find((item) => item.chave === parameter)?.papel : null;
              const target = nodes[index].querySelector(`label[for="${weights[key].id}"]`);
              if (role && target) target.append(' — ', el('strong', {}, [role.cliente ?? 'cliente não definido neste mês']));
            });
          })();
          return section({
            name: 'pesagens',
            heading: 'Pesagens do mês (kg)',
            saveLabel: 'Gravar pesagens',
            hint: 'Pesagem de cada parte no mês, em kg, sem aprovação. Vazio = o valor do parâmetro com vigência (Parâmetros).',
            open: true,
            nodes,
            payload: () => Object.fromEntries(PESAGENS.map(([key]) => [key, weights[key].value])),
            controlOf: (campo) => weights[campo] ?? null,
          });
        })(),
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
