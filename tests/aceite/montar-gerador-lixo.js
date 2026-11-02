// Monta a entrada dos cálculos puros do gerador e do lixo (core/gerador, core/lixo) a partir das fixtures de aceite, com os
// códigos CLI-xx como ids de cliente (DA-35) e a ordem do cadastro igual à da fixture.
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
export const fixtureGerador = (month) => read(`gerador-${month}`);
export const fixtureLixo = (month) => read(`lixo-${month}`);

export const calcInputGerador = (fx) => ({
  params: {
    litrosHora: fx.parametros['gerador.litros_hora'],
    kwHora: fx.parametros['gerador.kw_hora'],
    precoDiesel: fx.parametros['gerador.preco_diesel'],
    manutencaoKw: fx.parametros['gerador.manutencao_kw'],
    depreciacaoKw: fx.parametros['gerador.depreciacao_kw'],
  },
  ocorrencias: fx.ocorrencias.map((o, index) => ({ id: `oc-${index + 1}`, queda: o.queda, retorno: o.retorno })),
  clientes: fx.distribuicao.map((d) => ({ clienteId: d.cliente, pct: d.percentual })),
  ajustes: [],
  ordemClientes: fx.clientes,
});

export const calcInputLixo = (fx) => {
  const p = fx.parametros;
  return {
    entries: fx.entradas,
    params: {
      admPct: p['lixo.adm_pct'],
      caminhao: p['lixo.caminhao'],
      pragas: p['lixo.pragas'],
      pesagemG12: p['lixo.pesagem_g12'],
      pesagemDividido: p['lixo.pesagem_cliente_g2g3'],
      pesagemContrato: p['lixo.pesagem_cliente_contrato'],
      pesagemVia: p['lixo.pesagem_via'],
      ajustePesoG12: p['lixo.ajuste_peso_g12'],
      ajustePesoDividido: p['lixo.ajuste_peso_cliente_g2g3'],
      divididoPctG12: p['lixo.cliente_g2g3_pct_g12'],
      divididoParteG2: p['lixo.cliente_g2g3_parte_g2'],
      contratoValor: p['lixo.contrato_valor'],
      contratoParteG12: p['lixo.contrato_parte_g12'],
      clienteDividido: fx.clienteDividido,
      clienteContrato: fx.clienteContrato,
    },
    clientes: fx.distribuicao.map((d) => ({ clienteId: d.cliente, pct: d.percentual, ajusteAdm: d.ajusteAdm })),
    ajustes: [],
    ordemClientes: fx.clientes,
  };
};
