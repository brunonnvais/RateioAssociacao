// E6 — documentos ao cliente do G3, do gerador, do lixo e do ABL (docs/planos/e6-saidas-conferencia.md, seção 3): o texto do PDF
// (gerado sem compressão) traz o valor do cálculo e NUNCA o nome de outro cliente do mês; letras sorteadas a cada documento com
// o mapa só interno (DA-26); relógios de outros clientes agrupados (DA-03); o cliente do contrato do lixo com as linhas
// proporcionais ao contrato; o orçamento do ABL com os dados do emissor por parâmetro. Fixtures de aceite (CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { loadGeradorFixture, loadLixoFixture } from '../../helpers/e5-fixture.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';
import { fixtureAceite } from '../../aceite/montar-g3.js';
import { fixtureGerador, fixtureLixo } from '../../aceite/montar-gerador-lixo.js';
import { pdfPages, pdfText } from '../../helpers/pdf-text.js';
import { fileURLToPath } from 'node:url';
import { renderDocumentPdf } from '../../../src/server/adapters/pdf/document-pdf.js';
import { loadDocumentLogo } from '../../../src/server/adapters/pdf/document-logo.js';
import { createDocumentBuilders } from '../../../src/server/core/documents/builders.js';
import { reais } from '../../../src/server/core/documents/document-model.js';

const builders = (env) =>
  createDocumentBuilders({
    clients: env.registryStore,
    setups: { G1G2: env.g1g2Setup },
    competences: env.competences,
    parameters: env.parameters,
    abl: env.abl,
  });
const reverse = (ids) => [...ids].reverse(); // sorteio determinístico, só no teste

/** Fecha o rateio do mês e monta os documentos com os mesmos montadores da emissão. */
async function documentsOf(env, month, rateio) {
  await env.closeMonth(month, rateio);
  const calc = await env.g3CalcStore.latestCalc(month, rateio);
  const snapshot = await env.g3CalcStore.latestSnapshot(month, rateio);
  return { calc, snapshot, documents: await builders(env)[rateio]({ month, calc, snapshot, shuffle: reverse }) };
}

/** Texto do PDF de cada documento, conferindo que nenhum outro cliente do mês aparece pelo nome. */
async function textsWithoutOthers(env, documents, names) {
  const out = new Map();
  for (const document of documents) {
    const pdf = await renderDocumentPdf(document.model, { numero: 'RA-2026-000777', compress: false });
    assert.equal(pdfPages(pdf), 1, `${document.model.cliente}: uma página A4`);
    const text = pdfText(pdf);
    const own = (await env.registryStore.getClient(document.clienteId)).shortName;
    for (const other of names.filter((n) => n !== own)) {
      assert.ok(!new RegExp(`(^|[^A-Za-z0-9-])${other}([^0-9]|$)`, 'm').test(text), `${own}: o PDF cita ${other}`);
    }

    out.set(own, text);
  }

  return out;
}

test('E6-DOC-001 G3: valor do cálculo; relógios de outros clientes agrupados (DA-03); o próprio relógio pelo nome; nenhum outro cliente', async () => {
  const env = await createE1World();
  await loadG3Fixture(env, fixtureAceite('2026-09'));
  await env.g3Calc.calculate(env.as('operador'), '2026-09', 'c');
  const { calc, snapshot, documents } = await documentsOf(env, '2026-09', 'G3');
  const texts = await textsWithoutOthers(
    env,
    documents,
    snapshot.entradas.cadastroClientes.map((c) => c.nome),
  );
  for (const document of documents) {
    const line = calc.resultado.linhas.find((l) => l.clienteId === document.clienteId);
    const own = (await env.registryStore.getClient(document.clienteId)).shortName;
    assert.ok(texts.get(own).includes(`Valor total do mês\n${reais(line.centavos)}`), own);
  }

  assert.ok(texts.get('CLI-04').includes('Seu relógio interno (Relógio 3 — CLI-04)'));
  assert.ok(texts.get('CLI-01').includes('(-) Relógios internos de outros clientes'), 'o − vira - (a fonte padrão do PDF não tem o sinal)');
});

test('E6-DOC-002 gerador: letras sorteadas a cada documento, mapa só interno; o próprio cliente "(você)"; nenhum outro cliente', async () => {
  const env = await createE1World();
  await loadGeradorFixture(env, fixtureGerador('2026-08'));
  await env.geradorCalc.calculate(env.as('operador'), '2026-08', 'c');
  const { snapshot, documents } = await documentsOf(env, '2026-08', 'GERADOR');
  const texts = await textsWithoutOthers(
    env,
    documents,
    snapshot.entradas.cadastroClientes.map((c) => c.nome),
  );
  const doc = documents.find((d) => d.model.cliente === 'CLI-26');
  assert.deepEqual(Object.keys(doc.letras), ['A', 'B', 'C']);
  assert.ok(!Object.values(doc.letras).includes(doc.clienteId), 'o próprio cliente não recebe letra');
  assert.ok(texts.get('CLI-26').includes('CLI-26 (você)'));
  assert.deepEqual(
    doc.model.participacao.map((p) => p.nome),
    ['CLI-26', 'A', 'B', 'C'],
  );
});

test('E6-DOC-003 lixo: o documento do cliente do contrato tem só o contrato, os ajustes e o total (DA-63); cliente com 0% sem documento (DA-18c)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo('2026-08'));
  const contractId = (await env.registryStore.findClientByShortName('CLI-32')).id;
  await env.competences.addAdjustment(
    operador,
    {
      mes: '2026-08',
      rateio: 'LIXO',
      cliente: contractId,
      tipo: 'VALOR',
      valor: '-20,00',
      justificativa: 'Crédito fictício',
      mostrar: false,
    },
    'c',
  );
  await env.lixoCalc.calculate(operador, '2026-08', 'c');
  const { calc, snapshot, documents } = await documentsOf(env, '2026-08', 'LIXO');
  const texts = await textsWithoutOthers(
    env,
    documents,
    snapshot.entradas.cadastroClientes.map((c) => c.nome),
  );
  assert.ok(!documents.some((d) => d.model.cliente === 'CLI-07'), 'CLI-07 (0%) não tem documento');
  const contract = documents.find((d) => d.model.cliente === 'CLI-32');
  const [part] = contract.model.secoes;
  // Uma linha com o contrato; o ajuste manual (mesmo o não mostrado) em linha própria, para a do contrato não mudar.
  assert.deepEqual(part.linhas, [
    ['Valor do contrato fixo', 'R$ 3.500,00'],
    ['Ajuste do mês', 'R$ -20,00'],
  ]);
  assert.equal(part.total[1], 'R$ 3.480,00');
  // O documento inteiro (Bruno, 04/11/2026): só a parte dele — sem os custos do mês, sem o % e sem a participação com letras.
  assert.equal(contract.model.secoes.length, 1);
  assert.deepEqual(contract.model.participacao, []);
  assert.equal(contract.letras, undefined);
  assert.equal(contract.model.percentual, 'Valor do contrato fixo');
  const text = texts.get('CLI-32');
  for (const absent of [/Coleta \(parcela da Via\)/, /custos do mês/i, /Caminhão/, /Participação/i, /do total rateado/, /%/]) {
    assert.doesNotMatch(text, absent);
  }
  // Os demais continuam com (A), (B) e (C), e o saldo do contrato fica com eles, como no cálculo (que não muda).
  const others = documents.filter((d) => d.model.cliente !== 'CLI-32');
  assert.ok(others.every((d) => d.model.secoes[0].linhas[2][0] === 'Custos ADM e preservação'));
  const contractLine = calc.resultado.linhas.find((l) => l.clienteId === contractId);
  assert.equal(BigInt(contractLine.centavos), 348000n);
});

test('E6-DOC-004 ABL: orçamento por participante no modelo OPS (DA-61); sem os dados do emissor, diz o que falta; CNPJ só se preenchido; nenhum outro cliente', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { lancamento } = await loadAblFixture(env);
  await env.abl.create(operador, await lancamento(), 'c');
  await assert.rejects(
    builders(env).ABL({ month: '2026-09' }),
    (error) => error.code === 'missing-parameter' && /razão social/.test(error.message),
  );
  const vig = { inicio: '2026-09', justificativa: 'Dados do emissor' };
  const propose = (chave, valor) => env.passThrough(() => env.parameters.proposeValue(operador, { chave, valor, ...vig }, 'c'));
  for (const [chave, valor] of [
    ['emissor.razao_social', 'Associação Fictícia de Teste'],
    ['emissor.endereco', 'Rua de Teste, 100'],
    ['emissor.contato', '(11) 0000-0000'],
  ]) {
    await propose(chave, valor);
  }

  // DA-61 (Bruno, 05/11/2026): o CNPJ do emissor é opcional — sem ele o orçamento sai, sem a linha do CNPJ.
  const withoutCnpj = pdfText(
    await renderDocumentPdf((await builders(env).ABL({ month: '2026-09' }))[0].model, { preview: true, compress: false }),
  );
  assert.doesNotMatch(withoutCnpj, /CNPJ/);
  for (const piece of [
    'DESTINATÁRIO',
    'Grupo/Setor:',
    'Participação:',
    'Prazo de Pagamento: a combinar',
    'Assinatura do Cliente',
    'Data de Emissão:',
  ]) {
    assert.ok(withoutCnpj.includes(piece), piece);
  }
  assert.ok(withoutCnpj.includes('Valores deste orçamento já contemplam a % de participação cadastrada para este cliente.'));
  await propose('emissor.cnpj', '00.000.000/0001-00');

  // Os dados do emissor entram antes de fechar: vigência não começa em mês fechado (DA-47), nem para texto de apresentação.
  await env.closeMonth('2026-09', 'ABL');
  const documents = await builders(env).ABL({ month: '2026-09' });
  const snapshot = await env.g3CalcStore.latestSnapshot('2026-09', 'ABL');
  const texts = await textsWithoutOthers(
    env,
    documents,
    snapshot.entradas.cadastroClientes.map((c) => c.nome),
  );
  assert.ok(documents.every((d) => d.key === `${d.lancamentoId}_${d.clienteId}` && d.model.etiqueta === 'OPS-2026-0001'));
  const nf = documents.find((d) => d.model.cliente === 'CLI-23');
  assert.ok(texts.get('CLI-23').includes('Total com Imposto'));
  assert.ok(texts.get('CLI-23').includes('Associação Fictícia de Teste'));
  assert.ok(texts.get('CLI-23').includes('CNPJ: 00.000.000/0001-00'), 'o CNPJ do emissor no orçamento, quando preenchido');
  assert.equal(nf.model.valorRotulo, 'Total com Imposto');
  assert.equal(pdfPages(await renderDocumentPdf(nf.model, { numero: 'RA-2026-000777', compress: false })), 1);
});

test('E6-DOC-005 logo no cabeçalho (aprovação da E6): o arquivo padrão entra como imagem e o documento segue em uma página; arquivo que não é imagem para a subida', async () => {
  const env = await createE1World();
  await loadGeradorFixture(env, fixtureGerador('2026-08'));
  await env.geradorCalc.calculate(env.as('operador'), '2026-08', 'c');
  const { documents } = await documentsOf(env, '2026-08', 'GERADOR');
  const pdf = await renderDocumentPdf(documents[0].model, { numero: 'RA-2026-000778', compress: false, logo: loadDocumentLogo() });
  assert.match(pdf.toString('latin1'), /\/Subtype \/Image/);
  assert.equal(pdfPages(pdf), 1);
  assert.throws(() => loadDocumentLogo(fileURLToPath(import.meta.url)), /PNG ou JPEG/);
});

test('Revisão da E6 (A1): cliente só com ajuste em R$ no lixo (fora do bloco) tem documento com o ajuste; a tela lista os rateios', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo('2026-08'));
  const { ids } = await env.seedClients(1, { group: 'GX' });
  await env.competences.addAdjustment(
    operador,
    { mes: '2026-08', rateio: 'LIXO', cliente: ids[0], tipo: 'VALOR', valor: '150,25', justificativa: 'Cobrança avulsa fictícia' },
    'c',
  );
  await env.lixoCalc.calculate(operador, '2026-08', 'c');
  const { documents } = await documentsOf(env, '2026-08', 'LIXO');
  const only = documents.find((d) => d.clienteId === ids[0]);
  assert.equal(only.model.valor, 'R$ 150,25');
  const pdf = await renderDocumentPdf(only.model, { numero: 'RA-2026-000779', compress: false });
  assert.equal(pdfPages(pdf), 1);
  const lixo = (await env.emissions.list(env.as('financeiro'), '2026-08')).rateios.find((r) => r.rateio === 'LIXO');
  assert.equal(lixo.emitivel, true);
  assert.ok(lixo.previas.some((p) => p.id === ids[0]));
});

test('QA da E6 (parte 1): o rodapé da prévia diz "prévia do cálculo atual"; o do emitido, "a partir do cálculo do mês fechado"', async () => {
  const env = await createE1World();
  await loadGeradorFixture(env, fixtureGerador('2026-08'));
  await env.geradorCalc.calculate(env.as('operador'), '2026-08', 'c');
  const { documents } = await documentsOf(env, '2026-08', 'GERADOR');
  const preview = pdfText(await renderDocumentPdf(documents[0].model, { preview: true, compress: false }));
  const emitted = pdfText(await renderDocumentPdf(documents[0].model, { numero: 'RA-2026-000780', compress: false }));
  assert.ok(preview.includes('Prévia do cálculo atual') && !preview.includes('mês fechado'));
  assert.ok(emitted.includes('a partir do cálculo do mês fechado'));
});

test('E6-DOC-006 orçamento ABL (DA-61) no limite: descrição e emissor longos, CNPJ só com espaços, prévia e logo — sempre uma página', async () => {
  const { ablDocument } = await import('../../../src/server/core/documents/abl-document.js');
  const model = ablDocument({
    month: '2027-01',
    lancamento: { numero: 'OPS-2027-0001', descricao: 'Serviço fictício '.repeat(13).slice(0, 200), data: '2027-01-05' },
    participante: {
      grupo: 'G'.repeat(40),
      area: '99999999.99',
      pctFixo: null,
      emiteNf: false,
      valorFinalCentavos: '99999999999',
      participacao: { exato: '1/3' },
    },
    clientName: 'CLI-03 '.repeat(12).slice(0, 80),
    emissor: { razaoSocial: 'R'.repeat(120), cnpj: '   ', endereco: 'E'.repeat(120), contato: 'C'.repeat(120) },
  });
  assert.equal(model.valorRotulo, 'Total', 'sem NF, "Total"');
  const preview = await renderDocumentPdf(model, { preview: true, compress: false });
  const emitted = await renderDocumentPdf(model, { numero: 'RA-2027-000001', versao: 2, compress: false, logo: loadDocumentLogo() });
  for (const pdf of [preview, emitted]) assert.equal(pdfPages(pdf), 1);
  assert.doesNotMatch(pdfText(preview), /CNPJ/);
  assert.ok(pdfText(preview).includes('PRÉVIA'));
  assert.ok(pdfText(emitted).includes('RA-2027-000001/v2'));
  assert.match(emitted.toString('latin1'), /\/Subtype \/Image/, 'o logo também no orçamento (DA-60)');
});
