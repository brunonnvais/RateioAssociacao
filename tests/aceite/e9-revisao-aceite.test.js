// E9, item 10 (revisão técnica de 07/11/2026, 3.13): testes de ACEITE dos achados da revisão, sobre as fixtures de aceite
// (clientes CLI-xx) e o ambiente da E1 (serviços de verdade, repositórios em memória).
//   1.2 ajuste no ABL ............ recusado (E9, item 1; a regra futura é a DA-74, do negócio);
//   2.3 item do G3 inativado ..... o valor lançado fica fora do cálculo e o painel dá ERRO (E9, item 7);
//   2.4 crédito maior que a conta  COMPORTAMENTO ATUAL registrado (trava o fechamento): a regra é decisão do negócio (2.4);
//   2.2 lixo sem valores ......... aguarda o item 6 (o Bruno confere o P4 na homologação) — sem teste aqui por enquanto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../helpers/e1-world.js';
import { loadG1G2Fixture } from '../helpers/g1g2-fixture.js';
import { calculateG3 } from '../../src/server/core/g3/calculation.js';
import { calcInput, fixtureAceite } from './montar-g3.js';
import { fixtureG1G2 } from './montar-g1g2.js';

test('ACEITE-E9-1.2 o ABL não aceita ajuste: recusado, nada gravado', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  const operador = env.as('operador');
  await env.competences.open(operador, '2026-09', 'c');
  const ajuste = { mes: '2026-09', rateio: 'ABL', cliente: ids[0], tipo: 'VALOR', valor: '-100,00', justificativa: 'Crédito' };
  await assert.rejects(env.competences.addAdjustment(operador, ajuste, 'c'), { code: 'adjustments-not-applicable' });
  assert.deepEqual(await env.competences.adjustmentsAt('2026-09', 'ABL'), []);
});

test('ACEITE-E9-2.3 G3: custo lançado numa categoria que saiu do cadastro fica fora do cálculo e é avisado (ERRO no painel)', () => {
  const input = calcInput(fixtureAceite('2026-09'));
  const base = calculateG3(input);
  const outside = structuredClone(input);
  outside.entries.custos.push({ categoriaId: 'categoria-inativada', valor: '5000' });
  const result = calculateG3(outside);
  assert.deepEqual(
    result.linhas.map((l) => l.centavos),
    base.linhas.map((l) => l.centavos),
  );
  assert.ok(result.avisos.some((a) => a.codigo === 'item-fora-do-cadastro' && /R\$ 5\.000,00/.test(a.texto)));
  // O nível ERRO no painel e o caminho de regravar estão em tests/unit/core/e9-item-fora-do-cadastro.test.js (E9-G3-FORA-002/003).
});

test('ACEITE-E9-2.4 COMPORTAMENTO ATUAL: crédito maior que a conta do cliente no mês trava o fechamento do rateio inteiro', async () => {
  // Registro, não regra nova: a revisão (2.4) aponta o conflito entre "nenhum cliente com total ≤ 0" e "erro corrigido com
  // crédito no mês seguinte". A decisão é do negócio; quando vier, este teste muda junto.
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  const calc = await env.g1g2Calc.calculate(operador, '2026-09', 'c');
  const [line] = calc.resultado.linhas;
  const credito = (BigInt(line.centavos) + 10000n).toString(); // R$ 100,00 a mais que a conta do cliente
  const valor = `-${credito.slice(0, -2)},${credito.slice(-2)}`;
  await env.competences.addAdjustment(
    operador,
    { mes: '2026-09', rateio: 'G1G2', cliente: line.clienteId, tipo: 'VALOR', valor, justificativa: 'Crédito de erro anterior' },
    'c',
  );
  const card = (await env.conference.get(env.as('financeiro'), '2026-09')).rateios.find((r) => r.rateio === 'G1G2');
  assert.ok(
    card.sinais.some((s) => s.nivel === 'ERRO' && s.codigo === 'total-nao-positivo'),
    card.sinais.map((s) => `${s.nivel}:${s.codigo}`).join(' '),
  );
  await env.competences.sendToReview(operador, '2026-09', 'G1G2', 'c');
  await assert.rejects(env.competences.requestClose(operador, '2026-09', 'G1G2', 'c'), { code: 'conference-errors' });
});
