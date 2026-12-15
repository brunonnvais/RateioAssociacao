// Teste do Pedro de 12/12/2026 (NSI-231, itens 2 a 9): o que a carga precisa SABER do formato do SIGA v39.45 para traduzir o
// backup em cadastro do Pulso. NÃO são regras do Pulso: são os nomes, chaves e papéis que o código do SIGA usa (cada um com a
// linha de origem), lidos como especificação (CLAUDE.md, fonte 3). Tudo o que sai daqui passa pela prévia e pela aprovação, e
// depois é dado do Pulso (com vigência), mudável na tela. Valores de negócio não moram aqui, salvo o máximo da manutenção
// G1/G2, que não existe no SIGA e é regra do Tadeu (DA-23), marcado como tal.

/** Linha → [chave do espelho no backup (rs.fatura), nome, unidade, papel no Pulso]. SIGA v39.45 20340 (G3RS_ENEL_LINHAS). */
export const G3_LINHAS = Object.freeze([
  ['demPonta', 'Demanda ponta', 'kW', null],
  ['demFP', 'Demanda fora ponta', 'kW', null],
  ['ultPonta', 'Ultrapassagem demanda ponta', 'kW', 'ULTRAPASSAGEM_PONTA'],
  ['ultFP', 'Ultrapassagem demanda fora ponta', 'kW', null],
  ['consPonta', 'Consumo ponta TUSD', 'kWh', 'KWH_PONTA'],
  ['consFP', 'Consumo fora ponta TUSD', 'kWh', 'KWH_FORA_PONTA'],
  ['ufer', 'Ufer fora ponta TE', '', null],
  ['leiEst', 'Demanda Lei Estadual 16.886/18', '', null],
  ['escassez', 'Encargo escassez hídrica', '', null],
  ['bandeiras', 'Adicional de bandeira', '', null],
  ['conexao', 'Encargo de conexão', '', null],
  ['cosip', 'COSIP', '', null],
  ['pis', 'PIS/PASEP', '', null],
  ['cofins', 'COFINS', '', null],
  ['outros', 'Outros (gestão M.L.)', '', null],
  ['fic', 'FIC / multa / juros', '', null],
]);

/**
 * Categorias de custo do G3 (nome = chave de `custos` no backup). SIGA v39.45 20337 (G3RS_BASE_CATS: entram em A) e 20338
 * (G3RS_CAT.vuc: soma por fora de A). Papéis como no cálculo do SIGA (15:111-203; setup-catalog.js).
 */
export const G3_CATEGORIAS = Object.freeze([
  ['ENEL (Conta Eletropaulo)', true, 'CONTA_ENEL'],
  ['Mercado Livre', true, 'MERCADO_LIVRE'],
  ['Encargo de Reserva', true, null],
  ['Serviço de Gestão M.L. (Indeco)', true, null],
  ['Manutenção Preventiva Subestação (85% G3)', true, 'MANUTENCAO_85_G3'],
  ['Tomada Carro Elétrico (VUC)', false, 'VUC'],
]);

/** Categorias do SIGA que não existem no Pulso (DA-13): o valor vem do relógio, não da Entrada de custos. */
export const G3_CATEGORIAS_FORA = Object.freeze(['Ediva', 'Restaurante', 'Relógio 6 (Vestiário Assaí+Swift+GPA)']);

/** Cliente do restaurante: só o próprio relógio no G3 (SIGA v39.45 20339, G3RS_EDIVA; DA-13, DA-22). */
export const G3_CLIENTE_RESTAURANTE = 'Ediva';
/** Cliente do Relógio 3 (SIGA v39.45 20523: `c.nome === 'Assaí'`). */
export const G3_CLIENTE_RELOGIO_3 = 'Assaí';

/**
 * Relógios internos do G3 (SIGA v39.45 20468-20472): chave em rs.relogios, nome, unidade (r1, r2 e rel6 são leitura × fp; rel3
 * e ediva já são kWh) e destino. `cliente` é o nome do SIGA que recebe o valor; `distribuicao`, a tabela de divisão.
 */
export const G3_RELOGIOS = Object.freeze([
  { chave: 'r1', nome: 'Relógio 1', unidade: 'LEITURA_X_FATOR', destino: 'NAO_COBRADO' },
  { chave: 'r2', nome: 'Relógio 2', unidade: 'LEITURA_X_FATOR', destino: 'NAO_COBRADO' },
  { chave: 'rel3Assai', nome: 'Relógio 3', unidade: 'KWH', destino: 'CLIENTE', cliente: G3_CLIENTE_RELOGIO_3 },
  { chave: 'ediva', nome: 'Restaurante (Relógio 4 + 6)', unidade: 'KWH', destino: 'CLIENTE', cliente: G3_CLIENTE_RESTAURANTE },
  { chave: 'rel6', nome: 'Relógio 6 — vestiário', unidade: 'LEITURA_X_FATOR', destino: 'DISTRIBUICAO', distribuicao: 'g3.vestiario' },
]);

/** Cliente da base C − manutenção 85% G3 (SIGA v39.45 20455: `/seara/i`). */
export const G3_BASE_MENOS_85 = /seara/i;

/** Fonte do CM % do mês (SIGA v39.45 19942, energiaG3CmFonte) → opção do parâmetro g3.cm_fonte_padrao. */
export const G3_CM_FONTE = Object.freeze({ planilha: 'PLANILHA', regra: 'REGRA', simples: 'SIMPLES' });

/**
 * Categorias do G1+G2 (nome = chave de `custos` no backup), na ordem do SIGA v39.45 19677 (ENERGIA_CATEGORIAS), com a
 * descrição mostrada ao cliente (19683, ENERGIA_DESCRICAO_EXIBICAO; v39.41 no Excel).
 */
export const G1G2_CATEGORIAS = Object.freeze([
  ['ENEL', 'ENEL TUSD'],
  ['JBS', 'CONSUMO MERCADO LIVRE'],
  ['SPOT', 'CONSUMO DE ENERGIA SPOT'],
  ['GESTAL', 'MONITORAMENTO ELETRÔNICO'],
  ['AMBAR', 'GESTÃO DE ENERGIA (AMBAR)'],
  ['EER (Encargos de Reserva)', null],
  ['Manutenção Preventiva Subestação (15% G1/G2)', null],
]);
/** A categoria da manutenção G1/G2 (papel MANUTENCAO_G1G2, DA-23) e o % padrão escrito no próprio nome (13:9). */
export const G1G2_MANUTENCAO = /manuten[çc][ãa]o.*\((\d+(?:[.,]\d+)?)\s*%\s*G1\s*\/\s*G2\)/i;
/** Não existe no SIGA: regra do Tadeu (04/11/2026), DA-23. Só sugestão da prévia; muda em Parâmetros. */
export const G1G2_MANUTENCAO_MAXIMO_DA23 = '25';

/** Lixo: os dois papéis têm nome fixo no código do SIGA (v39.45 17046-17047) e o CV em campos do mês (xodoCv, swiftCv). */
export const LIXO_CLIENTE_DIVIDIDO = 'XODO';
export const LIXO_CLIENTE_CONTRATO = 'SWIFT';
/** Pesos do lixo (frações da pesagem do Estudo Base, 07:16) → parâmetros em kg (DA-55). */
export const LIXO_PESOS = Object.freeze([
  ['g12', 'lixo.pesagem_g12', 'bloco G1/G2'],
  ['xodo', 'lixo.pesagem_cliente_g2g3', 'cliente dividido G2/G3'],
  ['swift', 'lixo.pesagem_cliente_contrato', 'cliente com contrato fixo'],
  ['via', 'lixo.pesagem_via', 'Via'],
]);

/**
 * Renomeações do próprio SIGA (v39.45 22527, RATEIO_RENOMEACOES, e 22592 para o Xodó): o nome antigo (que a energia, o
 * gerador e o lixo ainda usam) → o nome do ABL. Vira SUGESTÃO de de-para na prévia; quem carrega decide cada uma.
 */
export const SIGA_RENOMEACOES = Object.freeze({
  FM: 'FM Logistic',
  Swift: 'JBS - Swift',
  Yusen: 'Yusen Logistics',
  Iron: 'Iron Mountain',
  'Grupo Serbom': 'Serbom',
  Assaí: 'Sendas',
  Seara: 'JBS - Seara',
  Friboi: 'JBS - Friboi',
  Xodó: 'Xodó G1+G2',
});

/** Palavras que não identificam o cliente na comparação de nomes ("JBS - Swift" × "SWIFT"; "Grupo Serbom" × "Serbom"). */
export const PALAVRAS_GENERICAS = Object.freeze(['jbs', 'grupo', 'cliente']);

/**
 * DA-21 (proposta adotada: vacância e "Outros" ficam desmarcados no lançamento). Os nomes do SIGA (v39.45 22482:
 * "Vacância (G2 ADM)", "Vacância Mezanino (G3)", "Outros") → área com "Entra marcado no lançamento" = não.
 */
export const ABL_DESMARCADO_POR_PADRAO = /^(vac[âa]ncia\b|outros$)/i;
