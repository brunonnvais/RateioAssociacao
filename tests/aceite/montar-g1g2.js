// Monta a entrada do cálculo puro do G1+G2 (core/g1g2/calculation.js) a partir de uma fixture de aceite, com as chaves da
// fixture como ids das categorias e os códigos CLI-xx como ids de cliente (DA-35).
import { readFileSync } from 'node:fs';

export const fixtureG1G2 = (month) => JSON.parse(readFileSync(new URL(`./fixtures/g1g2-${month}.json`, import.meta.url), 'utf8'));

export const calcInputG1G2 = (fx) => ({
  month: fx.mes,
  setup: { categorias: fx.cadastro.categorias.map((c) => ({ ...c, id: c.chave })) },
  entries: {
    custos: fx.entradas.custos.map((row) => ({ categoriaId: row.categoria, valor: row.valor })),
    consumos: fx.entradas.consumos.map((row) => ({ clienteId: row.cliente, kwh: row.kwh })),
  },
  ajustes: fx.ajustes.map((a, index) => ({
    id: `aj-${index + 1}`,
    clienteId: a.cliente,
    tipo: a.tipo ?? 'VALOR',
    valorCentavos: a.centavos ?? null,
    kwh: a.kwh ?? null,
  })),
});
