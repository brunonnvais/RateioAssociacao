// Monta a entrada do cálculo puro do G3 (core/g3/calculation.js) a partir de uma fixture de aceite (tests/aceite/fixtures/),
// usando as chaves da fixture como ids (linhas, categorias, relógios) e os códigos CLI-xx como ids de cliente (DA-35).
import { readFileSync } from 'node:fs';

/** Fixture nova a cada chamada. */
export const fixtureAceite = (month) => JSON.parse(readFileSync(new URL(`./fixtures/g3-${month}.json`, import.meta.url), 'utf8'));

/**
 * @param {object} fx fixture de aceite
 * @param {{ cmFonte?: string, baseModo?: string }} [overrides] para comparar os modos do CM %
 */
export function calcInput(fx, overrides = {}) {
  const p = fx.parametros;
  const items = (list) => list.map((item) => ({ clienteId: item.cliente, percentual: item.percentual }));
  return {
    month: fx.mes,
    params: {
      mlFonte: p['g3.ml_tarifa_fonte'],
      mlFixo: p['g3.ml_tarifa_fixo'],
      fatorRelogio: p['g3.fator_relogio'],
      baseModo: overrides.baseModo ?? p['g3.base_modo'],
      cmFontePadrao: p['g3.cm_fonte_padrao'],
      clienteBaseMenos85: p['g3.cliente_base_menos_manutencao_85'],
      clienteManutencaoDesignada: p['g3.cliente_manutencao_designada'],
      acCede: p['g3.ajuste_ac_cliente_cede'],
      acRecebe: p['g3.ajuste_ac_cliente_recebe'],
      acPrefixo: p['g3.ajuste_ac_prefixo_camara'],
      alvo: fx.alvo,
      distribuicoes: Object.fromEntries(Object.entries(fx.distribuicoes).map(([key, list]) => [key, items(list)])),
    },
    setup: {
      linhas: fx.cadastro.linhas.map((l) => ({ ...l, id: l.chave })),
      categorias: fx.cadastro.categorias.map((c) => ({ ...c, id: c.chave })),
      relogios: fx.cadastro.relogios.map((r) => ({
        ...r,
        id: r.chave,
        clienteId: r.cliente ?? null,
        distribuicao: r.distribuicao ?? null,
      })),
    },
    entries: {
      mes: { ...fx.entradas.mes, ...(overrides.cmFonte ? { cmFonte: overrides.cmFonte } : {}) },
      espelho: fx.entradas.espelho.map((row) => ({ linhaId: row.linha, quantidade: row.quantidade, valor: row.valor })),
      custos: fx.entradas.custos.map((row) => ({ categoriaId: row.categoria, valor: row.valor })),
      relogios: fx.entradas.relogios.map((row) => ({ relogioId: row.relogio, valor: row.valor })),
      consumos: fx.entradas.consumos.map((row) => ({ ...row, clienteId: row.cliente })),
      camaras: fx.entradas.camaras.map((row) => ({ ...row, clienteId: row.cliente })),
    },
    ajustes: fx.ajustes.map((a, index) => ({ id: `aj-${index + 1}`, clienteId: a.cliente, tipo: 'VALOR', valorCentavos: a.centavos })),
  };
}
