// E9, item 1 — revisão técnica de 07/11/2026 (1.2): o cálculo e o orçamento do ABL não leem ajustes. Até a DA-74, o ABL não aceita
// ajuste (antes, o ajuste era aceito, aprovado no fechamento e listado, e nenhum valor mudava). Um ajuste lançado antes da correção
// aparece como "não aplicado" no painel (ALERTA) e no Excel interno. Clientes CLI-xx; valores inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { createE1World } from '../../helpers/e1-world.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';

const MONTH = '2026-09';

test('E9-ABL-001 lançar ajuste no ABL é recusado (nada gravado); o formulário não tem tipo; os outros rateios seguem aceitando', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  const operador = env.as('operador');
  await env.competences.open(operador, MONTH, 'c');
  const base = { mes: MONTH, cliente: ids[0], tipo: 'VALOR', valor: '-100,00', justificativa: 'Crédito fictício' };

  await assert.rejects(env.competences.addAdjustment(operador, { ...base, rateio: 'ABL' }, 'c'), (error) => {
    assert.equal(error.code, 'adjustments-not-applicable');
    assert.match(error.message, /não aceita ajuste/);
    return true;
  });
  assert.deepEqual(await env.competences.adjustmentsAt(MONTH, 'ABL'), []);

  const { competence } = await env.competences.get(operador, MONTH);
  const tipos = (rateio) => competence.rateios.find((r) => r.rateio === rateio).opcoesAjuste.tipos;
  assert.deepEqual(tipos('ABL'), []);
  assert.deepEqual(tipos('G3'), ['VALOR', 'KWH_EXIBICAO']); // C1 (E9.1): o G3 aceita o kWh de exibição
  assert.deepEqual(tipos('LIXO'), ['VALOR']);
  assert.equal(env.competences.adjustmentsApply('ABL'), false);
  assert.equal(env.competences.adjustmentsApply('G3'), true);

  for (const rateio of ['G3', 'G1G2', 'LIXO']) await env.competences.addAdjustment(operador, { ...base, rateio }, 'c');
  assert.equal((await env.competences.adjustmentsAt(MONTH, 'G3')).length, 1);
});

/** O ABL do mês com o lançamento OPS-3641 e, se pedido, um ajuste gravado direto no armazenamento (como antes da correção). */
async function ablMonth({ legacyAdjustment }) {
  const env = await createE1World();
  const operador = env.as('operador');
  const { clientId, lancamento } = await loadAblFixture(env);
  await env.abl.create(operador, await lancamento(), 'c');
  if (legacyAdjustment) {
    const entry = (await env.competenceStore.getByMonth(MONTH)).rateios.find((r) => r.rateio === 'ABL');
    await env.competenceStore.insertAdjustment({
      id: 'ajuste-antigo-abl',
      competenciaRateioId: entry.id,
      clienteId: await clientId('CLI-01'),
      tipo: 'VALOR',
      valorCentavos: '-10000',
      kwh: null,
      justificativa: 'Lançado antes da correção',
      mesReferencia: null,
      mostrar: false,
      criadoPor: operador.userId,
      criadoEm: '2026-11-06T12:00:00.000Z',
      excluidoPor: null,
      excluidoEm: null,
      motivoExclusao: null,
    });
  }

  await env.competences.sendToReview(operador, MONTH, 'ABL', 'c');
  return { env, operador };
}

const sheetsOf = async (env) =>
  XLSX.read((await env.emissions.spreadsheet(env.as('financeiro'), MONTH, 'ABL')).conteudo, { type: 'buffer' });

test('E9-ABL-002 ajuste antigo no ABL: ALERTA "não entra no valor" no painel (não bloqueia) e aba "Ajustes (não aplicados)" no Excel', async () => {
  const { env, operador } = await ablMonth({ legacyAdjustment: true });
  const card = (await env.conference.get(env.as('financeiro'), MONTH)).rateios.find((r) => r.rateio === 'ABL');
  const signal = card.sinais.find((s) => s.codigo === 'ajuste-nao-aplicado');
  assert.equal(signal.nivel, 'ALERTA');
  assert.match(signal.texto, /NÃO entra no valor/);
  assert.ok(!card.sinais.some((s) => s.codigo === 'ajuste'), 'não aparece como ajuste que vale (INFO)');

  await env.passThrough(() => env.competences.requestClose(operador, MONTH, 'ABL', 'c')); // ALERTA não bloqueia
  const book = await sheetsOf(env);
  assert.ok(!book.SheetNames.includes('Ajustes'));
  const rows = XLSX.utils.sheet_to_json(book.Sheets['Ajustes (não aplicados)'], { header: 1, raw: true });
  assert.match(String(rows[0][0]), /NÃO APLICADOS/);
  assert.ok(rows.some((r) => r[2] === 'Lançado antes da correção'));
});

test('E9-ABL-003 ABL sem ajuste: o Excel interno não tem a aba "Ajustes"; os outros rateios continuam com ela', async () => {
  const { env, operador } = await ablMonth({ legacyAdjustment: false });
  await env.passThrough(() => env.competences.requestClose(operador, MONTH, 'ABL', 'c'));
  const book = await sheetsOf(env);
  assert.ok(!book.SheetNames.some((name) => name.startsWith('Ajustes')), book.SheetNames.join(', '));
});
