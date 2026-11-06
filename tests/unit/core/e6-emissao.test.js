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

test('DA69-TC-002 o lote do mês sai uma vez; a reemissão sai com o mesmo valor; o erro vira ajuste no mês seguinte, "Ajuste referente a Set/2026"', async () => {
  const { env, operador } = await world();
  await env.closeMonth(MONTH, 'G1G2');
  await env.approve(await env.submit(() => env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c')));
  const before = await env.documentStore.list({ mes: MONTH, rateio: 'G1G2' });
  assert.ok(before.every((d) => d.situacao === 'VIGENTE' && d.versao === 1 && d.valorCentavos));
  const listed = await env.emissions.list(env.as('financeiro'), MONTH);
  assert.ok(
    listed.documentos.every((d) => !('desatualizado' in d)),
    'sem a marca da DA-62: o mês fechado não muda',
  );

  // Emitir de novo o mesmo mês é recusado: o documento se corrige pela reemissão, com motivo.
  await assert.rejects(
    env.emissions.requestEmission(operador, MONTH, 'G1G2', 'c'),
    (error) => code('already-emitted')(error) && /reemissão, com motivo/.test(error.message),
  );
  const [doc] = before;
  await env.approve(await env.submit(() => env.emissions.requestReissue(operador, doc.id, 'Segunda via com o endereço certo', 'c')));
  const [v1, v2] = (await env.documentStore.list({ mes: MONTH, rateio: 'G1G2' }))
    .filter((d) => d.clienteId === doc.clienteId)
    .sort((x, y) => x.versao - y.versao);
  assert.deepEqual([v1.situacao, v2.situacao, v2.numero, v2.valorCentavos], ['SUBSTITUIDO', 'VIGENTE', v1.numero, v1.valorCentavos]);

  // A reemissão nunca muda o valor (revisão da E7.2, B3): documento gravado com outro valor, ou antigo (sem valor gravado) de
  // outro cálculo, é recusado.
  const other = before.find((d) => d.clienteId !== doc.clienteId);
  const forged = (id, extra) => ({
    ...other,
    id,
    numero: `RA-2026-9${id.slice(-5)}`,
    sequencia: 900000 + Number(id.slice(-1)),
    conteudo: Buffer.from('x'),
    ...extra,
  });
  await env.documentStore.insert(forged('doc-forjado-1', { valorCentavos: '1' }));
  await env.documentStore.insert(forged('doc-forjado-2', { valorCentavos: null, calculoId: 'calculo-antigo' }));
  for (const id of ['doc-forjado-1', 'doc-forjado-2']) {
    await assert.rejects(
      env.approve(await env.submit(() => env.emissions.requestReissue(operador, id, 'Segunda via do documento', 'c'))),
      code('value-changed'),
      id,
    );
  }

  // O erro de setembro, achado depois: ajuste em outubro com a referência a setembro; o PDF de outubro diz de onde vem.
  const october = '2026-10';
  await env.competences.open(operador, october, 'c');
  const [category] = (await env.g1g2Setup.setupAt(october)).categorias;
  await env.g1g2Entries.save(operador, october, 'custos', [{ categoria: category.id, valor: '1.000,00' }], 0, 'c');
  await env.g1g2Entries.save(operador, october, 'consumos', [{ cliente: doc.clienteId, kwh: '100' }], 1, 'c');
  await env.competences.addAdjustment(
    operador,
    {
      mes: october,
      rateio: 'G1G2',
      cliente: doc.clienteId,
      tipo: 'VALOR',
      valor: '-10,00',
      justificativa: 'kWh de set/2026 corrigido',
      mesReferencia: MONTH,
      mostrar: true,
    },
    'c',
  );
  await env.g1g2Calc.calculate(operador, october, 'c');
  await env.closeMonth(october, 'G1G2');
  const builders = (await import('../../../src/server/core/documents/builders.js')).createDocumentBuilders({
    clients: env.registryStore,
    setups: { G1G2: env.g1g2Setup },
    competences: env.competences,
  });
  const [document] = await builders.G1G2({
    month: october,
    calc: await env.g3CalcStore.latestCalc(october, 'G1G2'),
    snapshot: await env.g3CalcStore.latestSnapshot(october, 'G1G2'),
  });
  const text = pdfText(await renderDocumentPdf(document.model, { numero: 'RA-2026-000124', compress: false }));
  assert.match(text, /Ajuste referente a Set\/2026/);
  assert.match(text, /R\$ -10,00/);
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
