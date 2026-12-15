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
 * SIGA: Mercado Livre e Manutenção 85% G3 estão em G3RS_BASE_CATS (15:15); o VUC soma ao custo total por fora de A
 * (15:152-153). A manutenção designada NÃO é categoria: é digitada na competência (campo do mês, DA-06, como o manutG3.valor
 * do SIGA), e assim os dois "D" ficam separados e com nomes claros.
 */
export const COST_ROLES = Object.freeze({
  // Só para o controle da DA-04 (conta ENEL de A × soma do espelho); no cálculo ela soma em A como qualquer categoria.
  CONTA_ENEL: Object.freeze({ label: 'Conta ENEL (comparada com a soma do espelho da fatura)', inA: true }),
  MERCADO_LIVRE: Object.freeze({ label: 'Mercado Livre (o custo do mês que pode entrar na tarifa)', inA: true }),
  MANUTENCAO_85_G3: Object.freeze({
    label: 'Manutenção 85% G3 (sai da base do cliente com "base menos manutenção 85%")',
    inA: true,
  }),
  VUC: Object.freeze({ label: 'Tomadas de carro elétrico (VUC), quando não há kWh', inA: false }),
});

/**
 * DA-23 (Tadeu, 04/11/2026; proposta adotada pelo Bruno): a categoria do G1+G2 com este papel recebe no lançamento do mês o
 * valor TOTAL do serviço e o % do G1/G2 (padrão e máximo nos parâmetros g1g2.manutencao_pct_*); o custo do mês é total × %.
 */
export const G1G2_COST_ROLES = Object.freeze({
  // Teste do Pedro (12/12), item 12: o rótulo explica o papel (antes mostrava "DA-23" a quem usa a tela).
  MANUTENCAO_G1G2: Object.freeze({
    label: 'Manutenção G1/G2: o lançamento recebe o valor total do serviço e aplica o % do G1/G2',
    inA: false,
  }),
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
