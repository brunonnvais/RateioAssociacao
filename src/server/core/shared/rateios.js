// Os cinco rateios do sistema (plano, seção 3). Identificadores técnicos — não são valores de negócio: o que cada rateio
// cobra vem dos parâmetros com vigência e dos lançamentos do mês.
export const RATEIOS = Object.freeze({
  G3: 'Energia G3',
  G1G2: 'Energia G1+G2',
  ABL: 'Rateio por área (ABL)',
  GERADOR: 'Gerador G3',
  LIXO: 'Lixo orgânico',
});

export const RATEIO_KEYS = Object.freeze(Object.keys(RATEIOS));
export const isRateio = (value) => typeof value === 'string' && Object.hasOwn(RATEIOS, value);
export const rateioLabel = (value) => RATEIOS[value] ?? String(value);

/**
 * Grupo de um parâmetro na tela de Parâmetros: um rateio, "Todos" ou um módulo que não é rateio (NSI-36: "PROJETOS", os
 * parâmetros do GEP; nenhum mês fechado de rateio os prende).
 */
export const PARAMETER_GROUPS = Object.freeze({ TODOS: 'Todos', PROJETOS: 'Projetos (GEP)' });
export const parameterGroupLabel = (value) => PARAMETER_GROUPS[value] ?? rateioLabel(value);
