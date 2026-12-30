// Catálogo dos parâmetros com vigência (plano 2.3; prompt, regra 2: "zero constante de negócio no código"). Aqui só está O
// QUE cada parâmetro é — tipo, unidade, faixa, escopo e de onde vem no SIGA —, NUNCA o valor (DA-43): os valores entram
// pela tela, com vigência e aprovação (DA-31). As chaves não citam clientes: quem é "o cliente do contrato fixo" ou "o da
// base menos a manutenção" é, ele mesmo, um parâmetro do tipo cliente.
//
// Tipos: percentual (guardado em %, ex.: "33.05"), reais, decimal (casas da definição), inteiro, texto, opcao, cliente.
// Distribuições: tabela cliente → % versionada como conjunto; regra de soma "soma-100" (recusa ao gravar) ou "livre" (o
// rateio confere; ex.: lixo, em que a soma dos clientes + a parte do cliente G2/G3 dá 100).

const value = (key, rateio, label, tipo, extra = {}) =>
  Object.freeze({ key, rateio, label, kind: 'valor', tipo, escopo: 'global', ...extra });
const table = (key, rateio, label, soma, extra = {}) =>
  Object.freeze({ key, rateio, label, kind: 'distribuicao', soma, extras: [], ...extra });

export const PARAMETER_DEFINITIONS = Object.freeze([
  // ------------------------------------------------------------------ Energia G3 (15-energia-g3-rateio-rs.js, 14-energia-g3.js)
  value('g3.cm_fonte_padrao', 'G3', 'Fonte do CM % de um mês novo', 'opcao', {
    opcoes: { PLANILHA: 'Planilha (coluna L)', REGRA: 'Regra ALVO ± ajuste AC', SIMPLES: 'Simples (CM kWh ÷ total)' },
    origem: '14:138-143 (DA-11)',
  }),
  value('g3.base_modo', 'G3', 'Base do CM %', 'opcao', {
    opcoes: { COMO_PLANILHA: 'Como na planilha (a soma pode passar de 100%, DA-01)', NORMALIZADO: 'Normalizado (soma = 100%)' },
    origem: '15:164 (DA-01)',
  }),
  value('g3.cm_pct_alvo', 'G3', 'CM % ALVO do cliente', 'percentual', {
    escopo: 'por-cliente',
    min: '0',
    max: '100',
    origem: '14:82 (regraCm.alvo)',
  }),
  value('g3.ajuste_ac_cliente_cede', 'G3', 'Ajuste AC: cliente que cede', 'cliente', { origem: '14:122' }),
  value('g3.ajuste_ac_cliente_recebe', 'G3', 'Ajuste AC: cliente que recebe', 'cliente', { origem: '14:122' }),
  value('g3.ajuste_ac_prefixo_camara', 'G3', 'Ajuste AC: prefixo das câmaras', 'texto', { origem: '14:122' }),
  value('g3.fator_relogio', 'G3', 'Fator dos relógios lidos por leitura', 'decimal', {
    casas: 4,
    min: '0',
    unidade: 'kWh por unidade de leitura',
    origem: '15:37 (fp)',
  }),
  value('g3.ml_tarifa_fonte', 'G3', 'Mercado Livre usado na tarifa', 'opcao', {
    opcoes: { FIXO: 'Valor fixo', DO_MES: 'Custo de Mercado Livre do mês' },
    origem: '15:117 (mlFonte; DA-05)',
  }),
  value('g3.ml_tarifa_fixo', 'G3', 'Mercado Livre fixo da tarifa', 'reais', { min: '0', origem: '15:36 (mlTarifa; DA-05)' }),
  value('g3.cliente_manutencao_designada', 'G3', 'Cliente que paga a manutenção designada', 'cliente', { origem: '15:39, 15:170 (DA-06)' }),
  value('g3.cliente_base_menos_manutencao_85', 'G3', 'Cliente com base C − manutenção 85% G3', 'cliente', {
    origem: '15:110, 15:150 (DA-06)',
  }),
  value('g3.relogios_outros_clientes_no_pdf', 'G3', 'Relógios de outros clientes no demonstrativo', 'opcao', {
    opcoes: { AGRUPADOS: 'Agrupados ("relógios internos de outros clientes")', NOMINAIS: 'Nominais' },
    origem: '15:482-508 (DA-03)',
  }),
  table('g3.vestiario', 'G3', 'Divisão do Relógio 6 (vestiário)', 'soma-100', { origem: '15:40' }),
  table('g3.vuc', 'G3', 'Divisão das tomadas de carro elétrico (VUC)', 'soma-100', { origem: '15:40' }),
  // ------------------------------------------------------------------ Energia G1+G2 (13-energia.js; DA-23, Tadeu 04/11/2026)
  value('g1g2.manutencao_pct_padrao', 'G1G2', 'Manutenção G1/G2: % padrão do lançamento', 'percentual', {
    min: '0',
    max: '100',
    origem: '13:9 ("15% G1/G2"; DA-23)',
  }),
  value('g1g2.manutencao_pct_maximo', 'G1G2', 'Manutenção G1/G2: % máximo do lançamento', 'percentual', {
    min: '0',
    max: '100',
    origem: 'DA-23 (limite de 25%, Tadeu)',
  }),
  // ------------------------------------------------------------------ Rateio por área (18-rateios.js)
  value('abl.tx_adm_padrao', 'ABL', 'Taxa de administração padrão', 'percentual', { min: '0', max: '99.99', origem: '18:158' }),
  // Teste do Pedro (12/12/2026), item 18: o % de imposto sugerido quando o cliente passa a emitir NF no lançamento (o SIGA
  // usa 14,25%, rateioImpostoPadrao). Só sugestão na tela: o % gravado é o do lançamento.
  value('abl.imposto_padrao', 'ABL', 'Imposto padrão quando o cliente passa a emitir NF', 'percentual', {
    min: '0',
    max: '99.99',
    origem: '18:629 (rateioImpostoPadrao do SIGA, 14,25%)',
  }),
  // NSI-34 (SIGA v39.46): o Setor Geral automático — a área do cliente no grupo do Setor Geral é a soma das áreas dele nos
  // grupos somados, só leitura. Os dois juntos ligam a regra; sem eles, a área digitada vale (como antes).
  value('abl.setor_geral_grupo', 'ABL', 'Setor Geral automático: código do grupo calculado', 'texto', {
    origem: 'SIGA v39.46 (NSI-34): Setor Geral = soma dos grupos',
  }),
  value('abl.setor_geral_grupos_somados', 'ABL', 'Setor Geral automático: códigos dos grupos somados (separados por vírgula)', 'texto', {
    origem: 'SIGA v39.46 (NSI-34): G1 + G2 + G2 ADM + G3 + Diversos',
  }),
  // O % fixo do ABL fica no cadastro de áreas, por cliente E grupo, com vigência (E4, DA-21): não é parâmetro.
  // ------------------------------------------------------------------ Gerador G3 (06-rateios-gerador.js)
  value('gerador.litros_hora', 'GERADOR', 'Consumo do gerador', 'decimal', { casas: 4, min: '0', unidade: 'L/h', origem: '06:13' }),
  value('gerador.kw_hora', 'GERADOR', 'Geração do gerador', 'decimal', { casas: 4, min: '0', unidade: 'kW/h', origem: '06:13' }),
  value('gerador.preco_diesel', 'GERADOR', 'Preço médio do diesel', 'decimal', {
    lancadoNoMes: 'Gerador do mês',
    casas: 6,
    min: '0',
    unidade: 'R$/L',
    origem: '06:13',
  }),
  value('gerador.manutencao_kw', 'GERADOR', 'Manutenção por kW', 'decimal', { casas: 15, min: '0', unidade: 'R$/kW', origem: '06:14' }),
  value('gerador.depreciacao_kw', 'GERADOR', 'Depreciação por kW', 'decimal', { casas: 15, min: '0', unidade: 'R$/kW', origem: '06:15' }),
  table('gerador.clientes', 'GERADOR', 'Divisão do gerador entre os clientes', 'soma-100', { origem: '06:17-20' }),
  // ------------------------------------------------------------------ Lixo orgânico (07-rateios-lixo.js; docs/regras/lixo.md na E5)
  value('lixo.adm_pct', 'LIXO', 'Taxa de administração do lixo', 'percentual', { min: '0', max: '99.99', origem: '07:15' }),
  value('lixo.caminhao', 'LIXO', 'Caminhão (valor mensal)', 'reais', { min: '0', origem: '07:15' }),
  value('lixo.pragas', 'LIXO', 'Controle de pragas (valor mensal)', 'reais', { min: '0', origem: '07:15' }),
  // DA-55 (Bruno, 02/11/2026): a pesagem do Estudo Base em kg; o peso de cada grupo é a fração exata kg ÷ total (07:16).
  value('lixo.pesagem_g12', 'LIXO', 'Pesagem do bloco G1/G2', 'decimal', {
    lancadoNoMes: 'Lixo orgânico do mês',
    casas: 3,
    min: '0',
    unidade: 'kg',
    origem: '07:16 (DA-55)',
  }),
  value('lixo.pesagem_cliente_g2g3', 'LIXO', 'Pesagem do cliente dividido G2/G3', 'decimal', {
    lancadoNoMes: 'Lixo orgânico do mês',
    papel: 'lixo.cliente_g2g3',
    casas: 3,
    min: '0',
    unidade: 'kg',
    origem: '07:16 (DA-55)',
  }),
  value('lixo.pesagem_cliente_contrato', 'LIXO', 'Pesagem do cliente com contrato fixo', 'decimal', {
    lancadoNoMes: 'Lixo orgânico do mês',
    papel: 'lixo.cliente_contrato',
    casas: 3,
    min: '0',
    unidade: 'kg',
    origem: '07:16 (DA-55)',
  }),
  value('lixo.pesagem_via', 'LIXO', 'Pesagem da Via', 'decimal', {
    lancadoNoMes: 'Lixo orgânico do mês',
    casas: 3,
    min: '0',
    unidade: 'kg',
    origem: '07:16 (DA-55)',
  }),
  value('lixo.ajuste_peso_g12', 'LIXO', 'Ajuste do peso do bloco G1/G2', 'percentual', { min: '-100', max: '100', origem: '07:17' }),
  value('lixo.ajuste_peso_cliente_g2g3', 'LIXO', 'Ajuste do peso do cliente dividido G2/G3', 'percentual', {
    papel: 'lixo.cliente_g2g3',
    min: '-100',
    max: '100',
    origem: '07:17',
  }),
  value('lixo.cliente_g2g3', 'LIXO', 'Cliente dividido entre G2 e G3', 'cliente', { origem: '07:110' }),
  value('lixo.cliente_g2g3_pct_g12', 'LIXO', '% do bloco G1/G2 que vai ao cliente dividido G2/G3', 'percentual', {
    papel: 'lixo.cliente_g2g3',
    min: '0',
    max: '100',
    origem: '07:18',
  }),
  value('lixo.cliente_g2g3_parte_g2', 'LIXO', 'Parte G2 do cliente dividido G2/G3 (informativa)', 'percentual', {
    papel: 'lixo.cliente_g2g3',
    min: '0',
    max: '100',
    origem: '07:18 (DA-16)',
  }),
  value('lixo.cliente_contrato', 'LIXO', 'Cliente com contrato fixo', 'cliente', { origem: '07:111' }),
  value('lixo.contrato_valor', 'LIXO', 'Valor do contrato fixo', 'reais', {
    papel: 'lixo.cliente_contrato',
    min: '0',
    origem: '07:18 (DA-15)',
  }),
  value('lixo.contrato_parte_g12', 'LIXO', 'Parte do excedente do contrato que vai ao bloco G1/G2', 'percentual', {
    papel: 'lixo.cliente_contrato',
    min: '0',
    max: '100',
    origem: '07:18 (DA-14)',
  }),
  table('lixo.clientes', 'LIXO', 'Clientes do bloco G1/G2 (% e ajuste de ADM)', 'livre', {
    extras: [{ key: 'ajusteAdm', label: 'Ajuste de ADM (p.p.)', tipo: 'percentual', min: '-100', max: '100' }],
    origem: '07:21-26',
  }),
  // ------------------------------------------------------------------ Emissor do orçamento do ABL (18:1069-1165; E6)
  // No SIGA, fixos no código; aqui entram pela tela, com vigência (zero constante de negócio no código).
  value('emissor.razao_social', 'ABL', 'Emissor do orçamento: razão social', 'texto', { origem: '18:1085 (E6)' }),
  value('emissor.endereco', 'ABL', 'Emissor do orçamento: endereço', 'texto', { origem: '18:1086 (E6)' }),
  value('emissor.contato', 'ABL', 'Emissor do orçamento: telefone e e-mail de contato', 'texto', { origem: '18:1087 (E6)' }),
  value('emissor.cnpj', 'ABL', 'Emissor do orçamento: CNPJ (opcional: só sai no orçamento se preenchido)', 'texto', {
    origem: 'QA da E6, parte 2 (Bruno, 02/11/2026); opcional pela DA-61 (05/11/2026)',
  }),
  // ------------------------------------------------------------------ Projetos (GEP) (NSI-36; trecho do SIGA v39.68)
  // Não é rateio: nenhum mês fechado prende a vigência. Os 7 pesos precisam somar 100 (o módulo confere e avisa).
  ...[
    ['abertura', 'Abertura'],
    ['diagnostico', 'Diagnóstico'],
    ['planejamento', 'Planejamento'],
    ['execucao', 'Execução'],
    ['testes', 'Testes e validação'],
    ['entrega', 'Entrega e encerramento'],
    ['pos_implantacao', 'Pós-implantação'],
  ].map(([chave, nome]) =>
    value(`projetos.peso_${chave}`, 'PROJETOS', `Peso da etapa ${nome} no avanço`, 'inteiro', {
      min: '0',
      max: '100',
      origem: 'SIGA v39.68:15-18 (PRJ_ETAPAS; os 7 pesos somam 100)',
    }),
  ),
  value('projetos.dias_sem_atualizacao', 'PROJETOS', 'Dias sem atualização até o projeto ficar "Em atenção"', 'inteiro', {
    min: '1',
    max: '365',
    unidade: 'dias',
    origem: 'SIGA v39.68:23 (PRJ_SEM_ATUALIZAR)',
  }),
  value('projetos.pauta_janela_dias', 'PROJETOS', 'Pauta semanal: entregas nos próximos dias', 'inteiro', {
    min: '1',
    max: '60',
    unidade: 'dias',
    origem: 'SIGA v39.68:234 (hoje + 7 dias)',
  }),
  value('projetos.pauta_assinatura', 'PROJETOS', 'Pauta semanal: assinatura no fim do texto (vazio = sem assinatura)', 'texto', {
    origem: 'SIGA v39.68:271 (cfg.assinatura; DA-87)',
  }),
  // ------------------------------------------------------------------ Conferência (04-sinaleiros-conferencia.js)
  value('conferencia.variacao_max', 'TODOS', 'Variação máxima por cliente antes do alerta', 'percentual', {
    min: '0',
    max: '1000',
    origem: '04:144',
  }),
]);

export const DEFINITION_BY_KEY = new Map(PARAMETER_DEFINITIONS.map((definition) => [definition.key, definition]));
export const PARAMETER_TYPES = Object.freeze(['percentual', 'reais', 'decimal', 'inteiro', 'texto', 'opcao', 'cliente']);
