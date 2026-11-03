// E6 — emissão dos demonstrativos (docs/planos/e6-saidas-conferencia.md, seção 2; DA-34): só do mês fechado; prévia sem número;
// emissão pela fila (quem pede não aprova), número RA-AAAA-NNNNNN, arquivo guardado com hash; reemissão = v2 com motivo. O texto
// do PDF não traz o nome de outro cliente e bate com o cálculo. Fixture de aceite do G1+G2 (CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG1G2Fixture } from '../../helpers/g1g2-fixture.js';
import { fixtureG1G2 } from '../../aceite/montar-g1g2.js';
import { pdfText } from '../../helpers/pdf-text.js';
import { renderDocumentPdf } from '../../../src/server/adapters/pdf/document-pdf.js';
import { reais } from '../../../src/server/core/documents/document-model.js';
import { operationLabelOf } from '../../../src/server/core/approvals/approval-presenter.js';

const MONTH = '2026-09';
const code = (expected) => (error) => error.code === expected;

/** Mundo com o PDF sem compressão (para ler o texto) e o G1+G2 de set/2026 calculado. */
async function world() {
  const env = await createE1World();
  const operador = env.as('operador');
  const { clientId } = await loadG1G2Fixture(env, fixtureG1G2(MONTH));
  await env.g1g2Calc.calculate(operador, MONTH, 'c');
  return { env, operador, clientId };
}

test('E6-EMI-001 só do mês fechado; prévia sem número e sem gravar; emissão pela fila numera RA-2026-NNNNNN e guarda com hash', async () => {
  const { env, operador } = await world();
  await assert.rejects(env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c'), code('not-closed'));
  await env.closeMonth(MONTH, 'G1G2');

  const calc = await env.g3CalcStore.latestCalc(MONTH, 'G1G2');
  const lines = calc.resultado.linhas.filter((l) => BigInt(l.centavos) > 0n);
  const first = lines[0];
  const preview = await env.emissions.preview(env.as('financeiro'), MONTH, 'G1G2', first.clienteId);
  assert.match(preview.nomeArquivo, /^PREVIA_DEMONSTRATIVO-ENERGIA-G1G2_/);
  assert.equal((await env.documentStore.list({ mes: MONTH })).length, 0, 'a prévia não grava nem consome número');

  const id = await env.submit(() => env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c'));
  await assert.rejects(env.approve(id, 'operador')); // quem pede não aprova
  await env.approve(id);
  const docs = await env.documentStore.list({ mes: MONTH, rateio: 'G1G2' });
  assert.equal(docs.length, lines.length);
  assert.deepEqual(
    docs.map((d) => d.numero),
    lines.map((_, i) => `RA-2026-${String(i + 1).padStart(6, '0')}`),
  );
  const stored = await env.emissions.download(env.as('financeiro'), docs[0].id);
  assert.equal(createHash('sha256').update(stored.conteudo).digest('hex'), docs[0].sha256);
  assert.equal(stored.conteudo.subarray(0, 5).toString(), '%PDF-');
  await assert.rejects(env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c'), code('already-emitted'));
});

test('E6-EMI-002 o texto do PDF: o número, o valor do cálculo e o total do grupo; nenhum nome de outro cliente do mês', async () => {
  const { env } = await world();
  await env.closeMonth(MONTH, 'G1G2');
  const calc = await env.g3CalcStore.latestCalc(MONTH, 'G1G2');
  const snapshot = await env.g3CalcStore.latestSnapshot(MONTH, 'G1G2');
  const names = snapshot.entradas.cadastroClientes.map((c) => c.nome);
  // Os mesmos modelos que a emissão usa, desenhados sem compressão para ler o texto.
  const builders = (await import('../../../src/server/core/documents/builders.js')).createDocumentBuilders({
    clients: env.registryStore,
    setups: { G1G2: env.g1g2Setup },
    competences: env.competences,
  });
  const documents = await builders.G1G2({ month: MONTH, calc, snapshot });
  assert.ok(documents.length > 1);
  for (const document of documents) {
    const text = pdfText(await renderDocumentPdf(document.model, { numero: 'RA-2026-000123', compress: false }));
    const own = (await env.registryStore.getClient(document.clienteId)).shortName;
    const line = calc.resultado.linhas.find((l) => l.clienteId === document.clienteId);
    assert.ok(text.includes('Nº emissão RA-2026-000123'));
    assert.ok(
      text.includes(`Valor total do rateio
${reais(line.centavos)}`),
      `${own}: o valor do PDF é o do cálculo`,
    );
    assert.ok(text.includes('R$ 338.322,23'), 'o total do grupo (DA-24)');
    for (const other of names.filter((n) => n !== own)) {
      assert.ok(!new RegExp(`(^|[^A-Za-z0-9-])${other}([^0-9]|$)`, 'm').test(text), `${own}: o PDF cita ${other}`);
    }
  }
});

test('E6-EMI-003 reemissão: nova versão do mesmo número, com motivo, pela fila; a anterior fica substituída', async () => {
  const { env, operador } = await world();
  await env.closeMonth(MONTH, 'G1G2');
  await env.approve(await env.submit(() => env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c')));
  const [doc] = await env.documentStore.list({ mes: MONTH, rateio: 'G1G2' });
  await assert.rejects(env.emissions.requestReissue(operador, doc.id, ' ', 'c'), code('justification-required'));
  await env.approve(await env.submit(() => env.emissions.requestReissue(operador, doc.id, 'Cliente pediu segunda via com correção', 'c')));
  const versions = (await env.documentStore.list({ mes: MONTH, rateio: 'G1G2' })).filter((d) => d.numero === doc.numero);
  assert.deepEqual(
    versions.map((d) => [d.versao, d.situacao]),
    [
      [1, 'SUBSTITUIDO'],
      [2, 'VIGENTE'],
    ],
  );
  assert.equal(versions[1].substituiId, doc.id);
  assert.match(versions[1].nomeArquivo, /_v2\.pdf$/);
  await assert.rejects(env.emissions.requestReissue(operador, doc.id, 'De novo a mesma', 'c'), code('superseded'));
  const listed = await env.emissions.list(env.as('diretoria'), MONTH);
  assert.ok(
    listed.documentos.every((d) => d.mapaLetras === undefined),
    'o mapa das letras é só interno (DA-26)',
  );
});

test('Revisão da E6 (M2): emitido, o mês reaberto e recalculado com outra entrada deixa os documentos vigentes como desatualizados', async () => {
  const { env, operador } = await world();
  await env.closeMonth(MONTH, 'G1G2');
  await env.approve(await env.submit(() => env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c')));
  let listed = await env.emissions.list(env.as('financeiro'), MONTH);
  assert.ok(listed.documentos.every((d) => d.desatualizado === false));

  await env.passThrough(() => env.competences.requestReopen(operador, MONTH, 'G1G2', 'Conferência', 'c'));
  const [first] = (await env.g3CalcStore.latestCalc(MONTH, 'G1G2')).resultado.linhas;
  await env.competences.addAdjustment(
    operador,
    { mes: MONTH, rateio: 'G1G2', cliente: first.clienteId, tipo: 'VALOR', valor: '10,00', justificativa: 'Ajuste fictício' },
    'c',
  );
  await env.g1g2Calc.calculate(operador, MONTH, 'c');
  await env.closeMonth(MONTH, 'G1G2');
  listed = await env.emissions.list(env.as('financeiro'), MONTH);
  assert.ok(listed.documentos.length > 0 && listed.documentos.every((d) => d.desatualizado === true));
});

test('QA da E6 (parte 1): na fila, a operação é "Emissão"/"Reemissão"; a reemissão mostra Situação Vigente → Substituído e a mensagem é a do documento', async () => {
  const { env, operador } = await world();
  await env.closeMonth(MONTH, 'G1G2');
  const emission = await env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c').catch((error) => error);
  assert.match(emission.message, /Os documentos só são gerados e numerados depois de aprovada/);
  assert.equal(operationLabelOf(await env.approvalStore.get(emission.details.requestId)), 'Emissão');
  await env.approve(emission.details.requestId);

  const [doc] = await env.documentStore.list({ mes: MONTH, rateio: 'G1G2' });
  const reissue = await env.emissions.requestReissue(operador, doc.id, 'Segunda via corrigida', 'c').catch((error) => error);
  assert.equal(reissue.message, 'Reemissão enviada para aprovação. O documento só é reemitido depois de aprovado.');
  const request = await env.approvalStore.get(reissue.details.requestId);
  assert.equal(operationLabelOf(request), 'Reemissão');
  assert.deepEqual([request.payload.before.Situação, request.payload.after.Situação], ['Vigente', 'Substituído']);
});
