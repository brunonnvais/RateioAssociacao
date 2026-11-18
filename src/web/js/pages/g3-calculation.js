// Bloco "Cálculo" da tela Energia G3 do mês (plano da E2, seções 5 e 6): calcular (nova versão, sem fila), o resumo com a
// tarifa, A, B, C e os dois "D" (DA-06), os avisos (CM % acima de 100% é INFO, DA-01), o total de cada cliente com a
// composição (centavos pelo maior resto) e a foto do fechamento (DA-49). O servidor calcula e formata; a tela só mostra.
import { el } from '../dom.js';

const when = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/** Lista de pares rótulo → valor. */
const pairs = (rows) =>
  el(
    'dl',
    { class: 'pf-details' },
    rows.flatMap(([label, value]) => [el('dt', {}, [label]), el('dd', {}, [value])]),
  );

/**
 * @param {{ month: string, data: object, canCalculate: boolean, status: object, navigate: Function, path: string,
 *           requestJson: Function }} options
 */
export function calculationBlock({ month, data, canCalculate, status, navigate, path, requestJson }) {
  const children = [el('h2', { id: 'pf-g3-calculo' }, ['Cálculo'])];
  const calc = data.calculo;

  if (canCalculate) {
    const button = el('button', { type: 'button', class: 'pf-button pf-button--confirm' }, [calc ? 'Calcular de novo' : 'Calcular']);
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      status.clear();
      button.disabled = true;
      const { status: code, body } = await requestJson('POST', `/api/g3/meses/${encodeURIComponent(month)}/calculo`, {});
      button.disabled = false;
      if (code === 200) {
        navigate(path, { notice: `Cálculo gravado (versão ${body.calculo.versao}).` });
        return;
      }

      status.error(code === 0 ? 'Não foi possível conectar ao servidor.' : (body?.error ?? 'Não foi possível calcular.'));
    });
    children.push(
      el('p', { class: 'pf-muted' }, [
        'Calcular grava uma nova versão com o hash das entradas. A revisão é o fechamento do mês, que é aprovado.',
      ]),
      el('div', { class: 'pf-form-actions' }, [button]),
    );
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
    return el('section', { class: 'pf-block', 'aria-labelledby': 'pf-g3-calculo' }, children);
  }

  const r = calc.resumo;
  children.push(
    el('p', {}, [`Versão ${calc.versao} · calculado em ${when(calc.calculadoEm)}`]),
    ...(calc.atual === false
      ? [
          el('p', { class: 'pf-d10', role: 'note' }, [
            'As entradas, os parâmetros ou o cadastro do mês mudaram depois deste cálculo: calcule de novo.',
          ]),
        ]
      : []),
    el('h3', {}, ['Resumo']),
    pairs([
      ['Tarifa (R$/kWh)', r.tarifa],
      ['Tarifa sem ultrapassagem', r.tarifaSemUltrapassagem],
      ['Total da fatura (espelho + Mercado Livre)', r.totalFatura],
      ['kWh da fatura (ponta + fora ponta)', r.kwhFatura],
      ['Mercado Livre usado na tarifa', r.mlTarifa],
      ['Mercado Livre do mês', r.mlMes],
      ['A (custos que entram em A)', r.a],
      ['B (relógios cobrados)', r.b],
      ['C = A − B', r.c],
      ['Manutenção 85% G3 (sai da base de um cliente)', r.manutencao85],
      ['Base C − manutenção 85%', r.baseMenos85],
      [`VUC (${r.vucFonte})`, r.vuc],
      ['Manutenção designada (cliente designado)', r.manutencaoDesignada],
      ['Custo total', r.custoTotal],
      ['Total cobrado', r.totalCobrado],
      ['Cobrado − custo', r.diferenca],
      ['Soma do CM %', r.somaCm],
      ['Fonte do CM %', r.fonteCm],
      ['Base do CM %', r.baseModo],
    ]),
  );

  if (calc.avisos.length) {
    children.push(
      el('h3', {}, ['Avisos']),
      el(
        'ul',
        {},
        calc.avisos.map((a) => el('li', {}, [el('strong', {}, [a.nivel === 'INFO' ? 'Info: ' : 'Aviso: ']), a.texto])),
      ),
    );
  }

  children.push(
    el('h3', {}, ['Por cliente']),
    el(
      'ul',
      { class: 'pf-list-cards' },
      calc.linhas.map((line) =>
        el('li', { class: 'pf-card pf-list-card' }, [
          el('p', { class: 'pf-list-card-title' }, [`${line.cliente} — ${line.total}`]),
          ...(line.cmPct ? [el('p', { class: 'pf-muted' }, [`CM %: ${line.cmPct} · base ${line.base}`])] : []),
          // C1 (E9.1): o kWh de exibição muda só o consumo total mostrado no demonstrativo
          ...(line.kwhExibido ? [el('p', { class: 'pf-muted' }, [`kWh mostrado ao cliente (exibição): ${line.kwhExibido}`])] : []),
          el(
            'ul',
            {},
            line.componentes.map((c) => el('li', {}, [`${c.rotulo}: ${c.valor}`])),
          ),
        ]),
      ),
    ),
    el('h3', {}, ['Relógios']),
    el(
      'ul',
      {},
      calc.relogios.map((m) => el('li', {}, [`${m.nome}: ${m.kwh} · ${m.valor}${m.cobrado ? '' : ' (não cobrado)'}`])),
    ),
    el('p', { class: 'pf-muted' }, [`Hash das entradas: ${calc.hash}`]),
  );
  return el('section', { class: 'pf-block', 'aria-labelledby': 'pf-g3-calculo' }, children);
}
