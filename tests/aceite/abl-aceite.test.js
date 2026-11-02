// Aceite do ABL (plano da E4, seção 7): o lançamento OPS-3641 (Esgotamento, R$ 19.470,00, G3 + Diversos, tx adm. 15%, NF
// 14,25%) calculado pelo sistema novo (racional exato, maior resto com o desempate da DA-52) × o próprio SIGA (oráculo
// valorBaseCalculado e calcularValoresFinais), ± R$ 0,01 por cliente; e os casos de recusa. Clientes como códigos (DA-35).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { calculateAbl } from '../../src/server/core/abl/calculation.js';
import { carregarOraculo, fixture } from '../oraculo/carregar.js';

const fx = () => JSON.parse(readFileSync(new URL('./fixtures/abl-ops3641.json', import.meta.url), 'utf8'));
const input = (f, changes = {}) => ({
  valorTotalCentavos: f.lancamento.valorTotalCentavos,
  txAdm: f.lancamento.txAdm,
  participantes: f.lancamento.participantes.map((p) => ({
    clienteId: p.cliente,
    area: p.area,
    pctFixo: null,
    emiteNf: p.emiteNf,
    pctImposto: p.pctImposto,
    valorNegociadoCentavos: changes[p.cliente] ?? null,
  })),
  ordemClientes: [...f.clientes],
});
const reais = (cents) => Number(cents) / 100;
const perto = (got, expected, label) => assert.ok(Math.abs(got - expected) <= 0.01, `${label}: ${got} × ${expected} (± 0,01)`);

describe('Aceite ABL — OPS-3641 × oráculo do SIGA', () => {
  const { valorBaseCalculado, calcularValoresFinais } = carregarOraculo('abl');

  it('valores-base iguais aos do lançamento do SIGA (centavo a centavo) e Σ = R$ 19.470,00 exato', () => {
    const result = calculateAbl(input(fx()));
    const siga = fixture('abl').lancamentos[0].clientes;
    for (const c of siga) assert.equal(reais(result.linhas.find((l) => l.clienteId === c.nome).baseCentavos), c.valor, c.nome);
    assert.equal(result.totalBaseCentavos, 1947000n);
  });

  it('gross-up em cascata: valor final de cada cliente × valorBaseCalculado do SIGA (± R$ 0,01)', () => {
    const result = calculateAbl(input(fx()));
    const l = fixture('abl').lancamentos[0];
    for (const c of l.clientes)
      perto(reais(result.linhas.find((x) => x.clienteId === c.nome).centavos), valorBaseCalculado(c, l.txAdm), c.nome);
    // Os finais fecham pelo maior resto sobre a soma exata (regra do projeto): Σ centavos = soma exata arredondada.
    const exact = result.linhas.reduce((acc, x) => acc + Number(x.final.n) / Number(x.final.d), 0);
    assert.equal(Number(result.totalFinalCentavos), Math.round(exact * 100));
  });

  it('exceção de pagamento (DA-19): CLI-01 paga R$ 5.000,00; a diferença vai aos demais pelo valor após gross-up', () => {
    const result = calculateAbl(input(fx(), { 'CLI-01': '500000' }));
    const l = fixture('abl').lancamentos[0];
    const negotiated = l.clientes.find((c) => c.nome === 'CLI-01');
    Object.assign(negotiated, { excecaoPagamento: true, valorAPagar: 5000 });
    const siga = calcularValoresFinais(l);
    for (const [nome, value] of Object.entries(siga)) perto(reais(result.linhas.find((x) => x.clienteId === nome).centavos), value, nome);
    const semExcecao = calculateAbl(input(fx()));
    perto(reais(result.totalFinalCentavos), reais(semExcecao.totalFinalCentavos), 'o total final se preserva');
  });

  it('participação = parte do cliente no total do lançamento (DA-20); somam 100%', () => {
    const result = calculateAbl(input(fx()));
    const totalPct = result.linhas.reduce((acc, l) => acc + Number(l.participacao.n) / Number(l.participacao.d), 0);
    perto(totalPct, 1, 'Σ participação');
  });
});

describe('Aceite ABL — recusas', () => {
  const code = (expected) => (error) => error.code === expected;
  it('todos com exceção; valor final negativo; fixos ≥ 100%; sobra sem cliente por área; área zero; taxas fora da faixa', () => {
    const f = fx();
    const all = Object.fromEntries(f.lancamento.participantes.map((p) => [p.cliente, '100000']));
    assert.throws(() => calculateAbl(input(f, all)), code('all-exceptions'));
    assert.throws(() => calculateAbl(input(f, { 'CLI-01': '9000000' })), code('negative-final'));

    const fixed = input(f);
    fixed.participantes[0].pctFixo = '60';
    fixed.participantes[1].pctFixo = '40';
    assert.throws(() => calculateAbl(fixed), code('fixed-over-100'));
    const onlyFixed = input(f);
    onlyFixed.participantes = [{ ...onlyFixed.participantes[0], pctFixo: '50' }];
    assert.throws(() => calculateAbl(onlyFixed), code('remainder-without-area'));
    const noArea = input(f);
    noArea.participantes = noArea.participantes.map((p) => ({ ...p, area: '0' }));
    assert.throws(() => calculateAbl(noArea), code('no-area'));
    assert.throws(() => calculateAbl({ ...input(f), txAdm: '100' }), code('invalid-rate'));
    const tax = input(f);
    tax.participantes[0].pctImposto = '-1';
    assert.throws(() => calculateAbl(tax), code('invalid-rate'));
  });

  it('% fixo: total × %, o restante pela área; Σ base = total', () => {
    const f = fx();
    const mixed = input(f);
    mixed.participantes[5].pctFixo = '10'; // CLI-17 com 10% fixo
    const result = calculateAbl(mixed);
    assert.equal(result.linhas.find((l) => l.clienteId === 'CLI-17').baseCentavos, 194700n);
    assert.equal(result.totalBaseCentavos, 1947000n);
  });
});
