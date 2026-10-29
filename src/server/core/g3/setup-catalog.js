// Identificadores técnicos dos cadastros do G3 (docs/planos/e2-energia-g3.md, seção 3). NÃO são valores de negócio: dizem o
// PAPEL de cada linha do espelho, categoria de custo e relógio no cálculo do SIGA (15:111-203 g3rsCalc). Os nomes, quais
// linhas e categorias existem e os valores são dados (cadastro e mês). Assim o cálculo nunca depende do nome digitado.

/** Linhas do espelho ENEL: todas somam R$ na tarifa; estes papéis dizem de onde vem o kWh (15:116-120). */
export const LINE_ROLES = Object.freeze({
  KWH_PONTA: 'kWh ponta (divisor da tarifa)',
  KWH_FORA_PONTA: 'kWh fora ponta (divisor da tarifa)',
  ULTRAPASSAGEM_PONTA: 'Ultrapassagem ponta (só a tarifa informativa sem ultrapassagem)',
});

export const LINE_UNITS = Object.freeze({ kW: 'kW', kWh: 'kWh', '': 'Sem quantidade (só R$)' });

/**
 * Categorias de custo do G3. `inA`: se a categoria com esse papel tem de entrar (true) ou ficar fora (false) de A, como no
 * SIGA: Mercado Livre e Manutenção 85% G3 estão em G3RS_BASE_CATS (15:15); VUC e a manutenção designada somam ao custo
 * total por fora de A (15:152-153; DA-06: os dois "D" separados e com nomes claros).
 */
export const COST_ROLES = Object.freeze({
  MERCADO_LIVRE: Object.freeze({ label: 'Mercado Livre (o "ML do mês" da tarifa, DA-05)', inA: true }),
  MANUTENCAO_85_G3: Object.freeze({
    label: 'Manutenção 85% G3 (sai da base do cliente de "base menos manutenção 85%", DA-06)',
    inA: true,
  }),
  MANUTENCAO_DESIGNADA: Object.freeze({ label: 'Manutenção designada (cobrada só do cliente designado, DA-06)', inA: false }),
  VUC: Object.freeze({ label: 'Tomadas de carro elétrico (VUC), quando não há kWh', inA: false }),
});

/** Relógios internos (DA-07): leitura × fator `g3.fator_relogio` ou kWh direto. */
export const METER_UNITS = Object.freeze({ LEITURA_X_FATOR: 'Leitura × fator', KWH: 'kWh direto' });

/** Para onde vai o valor do relógio (kWh × tarifa). Os cobrados formam B (15:149). */
export const METER_TARGETS = Object.freeze({
  CLIENTE: 'Um cliente (100%)',
  DISTRIBUICAO: 'Tabela de divisão',
  NAO_COBRADO: 'Não cobrado (só leitura)',
});

export const SETUP_KINDS = Object.freeze({ linhas: 'linha', categorias: 'categoria', relogios: 'relogio' });
