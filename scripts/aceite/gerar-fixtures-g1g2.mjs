// Gera as fixtures de aceite do G1+G2 (tests/aceite/fixtures/g1g2-AAAA-MM.json) a partir das fixtures do oráculo do SIGA
// (tests/oraculo/fixtures/g1g2.json), no MODELO DO SISTEMA NOVO: categorias do cadastro, custos e consumos do mês. Clientes
// só como códigos (DA-35). Números em texto decimal exato (o texto que o JS imprime para o número do SIGA).
// Uso: node scripts/aceite/gerar-fixtures-g1g2.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture } from '../../tests/oraculo/carregar.js';

function decimal(value) {
  const text = String(value);
  if (/e/i.test(text)) throw new Error(`Número em notação científica na fixture: ${text}`);
  return text;
}

function build(month) {
  const m = fixture('g1g2')[month];
  const categorias = Object.keys(m.custos).map((nome, index) => ({ chave: `cat-${index + 1}`, nome, ordem: index + 1 }));
  return {
    origem: `tests/oraculo/fixtures/g1g2.json (${month}), gerado por scripts/aceite/gerar-fixtures-g1g2.mjs — não editar à mão.`,
    mes: month,
    clientes: m.clientes.map((c) => c.nome),
    cadastro: { categorias },
    entradas: {
      custos: categorias.map((c) => ({ categoria: c.chave, valor: decimal(m.custos[c.nome]) })),
      consumos: m.clientes.map((c) => ({ cliente: c.nome, kwh: decimal(c.kwh) })),
    },
    ajustes: [],
  };
}

mkdirSync(new URL('../../tests/aceite/fixtures/', import.meta.url), { recursive: true });
for (const month of ['2026-07', '2026-09']) {
  writeFileSync(new URL(`../../tests/aceite/fixtures/g1g2-${month}.json`, import.meta.url), `${JSON.stringify(build(month), null, 2)}\n`);
  console.log(`gerado: tests/aceite/fixtures/g1g2-${month}.json`);
}
