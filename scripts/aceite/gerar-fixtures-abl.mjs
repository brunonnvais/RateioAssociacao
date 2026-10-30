// Gera a fixture de aceite do ABL (tests/aceite/fixtures/abl-ops3641.json) a partir da fixture do oráculo do SIGA
// (tests/oraculo/fixtures/abl.json), no MODELO DO SISTEMA NOVO: áreas por cliente e grupo (vacância e "Outros" não marcados
// por padrão, DA-21) e o lançamento OPS-3641 com o grupo de origem de cada participante. Clientes só como códigos (DA-35).
// Uso: node scripts/aceite/gerar-fixtures-abl.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture } from '../../tests/oraculo/carregar.js';

const decimal = (value) => {
  const text = String(value);
  if (/e/i.test(text)) throw new Error(`Número em notação científica: ${text}`);
  return text;
};
const notClient = (nome) => /^(Vacância|Outros)/.test(nome);

const f = fixture('abl');
const l = f.lancamentos[0];
const grupos = ['G3', 'Diversos']; // "G3 + Diversos" (o grupo do lançamento no SIGA)
const areas = Object.entries(f.areas).flatMap(([grupo, rows]) =>
  rows.map((row) => ({ grupo, cliente: row.nome, area: decimal(row.area), marcadoPorPadrao: !notClient(row.nome) })),
);
const origem = (cliente) => grupos.find((g) => f.areas[g].some((row) => row.nome === cliente));
const fx = {
  origem: 'tests/oraculo/fixtures/abl.json (OPS-3641), gerado por scripts/aceite/gerar-fixtures-abl.mjs — não editar à mão.',
  mes: l.data.slice(0, 7),
  clientes: [...new Set(areas.map((a) => a.cliente))].sort(),
  areas,
  lancamento: {
    descricao: l.descricao,
    data: l.data,
    valorTotalCentavos: String(Math.round(l.valorTotal * 100)),
    txAdm: decimal(l.txAdm),
    grupos,
    participantes: l.clientes.map((c) => ({
      cliente: c.nome,
      grupo: origem(c.nome),
      area: decimal(f.areas[origem(c.nome)].find((row) => row.nome === c.nome).area),
      emiteNf: c.notaFiscal === true,
      pctImposto: c.notaFiscal ? decimal(c.pctImposto) : null,
    })),
  },
};
mkdirSync(new URL('../../tests/aceite/fixtures/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../tests/aceite/fixtures/abl-ops3641.json', import.meta.url), `${JSON.stringify(fx, null, 2)}\n`);
console.log('gerado: tests/aceite/fixtures/abl-ops3641.json');
