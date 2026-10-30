// Gera as fixtures de aceite do G3 (tests/aceite/fixtures/g3-AAAA-MM.json) a partir das fixtures do oráculo do SIGA
// (tests/oraculo/fixtures/g3.json), no MODELO DO SISTEMA NOVO: cadastro (linhas do espelho, categorias, relógios), parâmetros
// e divisões, entradas do mês e ajustes. Clientes só como códigos (DA-35). Números em texto decimal exato (o texto que o JS
// imprime para o número do SIGA; percentuais com a vírgula deslocada no TEXTO, sem conta em ponto flutuante).
// Uso: node scripts/aceite/gerar-fixtures-g3.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { carregarOraculo, fixture } from '../../tests/oraculo/carregar.js';

const { G3RS_ENEL_LINHAS, G3RS_BASE_CATS, G3RS_CAT, ENERGIA_G3_AC_DOA } = carregarOraculo('g3');
const AC_PREFIXO = 'AC1_PV'; // ENERGIA_G3_AC_PREFIXO (14:122): no oráculo é constante; aqui vira parâmetro com vigência
const AC_RECEBE = 'CLI-02'; // ENERGIA_G3_AC_RECEBE (14:122)

/** Número do SIGA → texto decimal exato. */
function decimal(value) {
  const text = String(value);
  if (/e/i.test(text)) throw new Error(`Número em notação científica na fixture: ${text}`);
  return text;
}

/** Fração (0,1657) → percentual (16,57), deslocando a vírgula no texto. */
function percent(value) {
  const negative = value < 0;
  const [integer, fraction = ''] = decimal(Math.abs(value)).split('.');
  const digits = `${integer}${fraction.padEnd(2, '0')}`;
  const cut = integer.length + 2;
  const whole = digits.slice(0, cut).replace(/^0+(?=\d)/, '');
  const rest = digits.slice(cut).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${rest ? `.${rest}` : ''}`;
}

const ROLE_OF_LINE = { consPonta: 'KWH_PONTA', consFP: 'KWH_FORA_PONTA', ultPonta: 'ULTRAPASSAGEM_PONTA' };
const ROLE_OF_CATEGORY = {
  'ENEL (Conta Eletropaulo)': 'CONTA_ENEL',
  'Mercado Livre': 'MERCADO_LIVRE',
  'Manutenção Preventiva Subestação (85% G3)': 'MANUTENCAO_85_G3',
  [G3RS_CAT.vuc]: 'VUC',
};
// DA-13: "CLI-06", "Relógio 6" e "Restaurante" eram só fallback/aviso no SIGA e não existem no cadastro novo.
const SKIPPED_CATEGORIES = new Set([G3RS_CAT.cli06, G3RS_CAT.rel6, G3RS_CAT.rest]);

function build(month) {
  const m = fixture('g3')[month];
  const rs = m.rs;
  const linhas = G3RS_ENEL_LINHAS.map(([chave, nome, unidade], index) => ({
    chave,
    nome,
    unidade,
    papel: ROLE_OF_LINE[chave] ?? null,
    ordem: index + 1,
  }));
  const categorias = Object.keys(m.custos)
    .filter((nome) => !SKIPPED_CATEGORIES.has(nome))
    .map((nome, index) => ({
      chave: `cat-${index + 1}`,
      nome,
      entraEmA: G3RS_BASE_CATS.includes(nome),
      papel: ROLE_OF_CATEGORY[nome] ?? null,
      ordem: index + 1,
    }));
  const relogios = [
    { chave: 'r1', nome: 'Relógio 1', unidade: 'LEITURA_X_FATOR', destino: 'NAO_COBRADO', ordem: 1 },
    { chave: 'r2', nome: 'Relógio 2', unidade: 'LEITURA_X_FATOR', destino: 'NAO_COBRADO', ordem: 2 },
    { chave: 'rel3Cli04', nome: 'Relógio 3 — CLI-04', unidade: 'KWH', destino: 'CLIENTE', cliente: 'CLI-04', ordem: 3 },
    { chave: 'cli06', nome: 'Restaurante (CLI-06)', unidade: 'KWH', destino: 'CLIENTE', cliente: 'CLI-06', ordem: 4 },
    {
      chave: 'rel6',
      nome: 'Relógio 6 — vestiário',
      unidade: 'LEITURA_X_FATOR',
      destino: 'DISTRIBUICAO',
      distribuicao: 'g3.vestiario',
      ordem: 5,
    },
  ];
  const share = (map) => Object.entries(map).map(([cliente, value]) => ({ cliente, percentual: percent(value) }));
  const alvo = m.regraCm ? Object.fromEntries(Object.entries(m.regraCm.alvo).map(([cliente, v]) => [cliente, percent(v)])) : {};
  const weeks = (list) => (list ?? [0, 0, 0, 0, 0]).map(decimal);
  const cents = (value) => String(Math.round(value * 100));

  return {
    origem: `tests/oraculo/fixtures/g3.json (${month}), gerado por scripts/aceite/gerar-fixtures-g3.mjs — não editar à mão.`,
    mes: month,
    clientes: [...new Set([...m.clientes.map((c) => c.nome), 'CLI-06'])],
    cadastro: { linhas, categorias, relogios },
    parametros: {
      'g3.ml_tarifa_fonte': rs.mlFonte === 'mes' ? 'DO_MES' : 'FIXO',
      'g3.ml_tarifa_fixo': decimal(rs.mlTarifa),
      'g3.fator_relogio': decimal(rs.relogios.fp),
      'g3.base_modo': rs.baseModo === 'normalizado' ? 'NORMALIZADO' : 'COMO_PLANILHA',
      'g3.cm_fonte_padrao': 'PLANILHA',
      'g3.cliente_base_menos_manutencao_85': 'CLI-01', // g3rsEhCli01 (15:110): no SIGA é pelo nome
      'g3.cliente_manutencao_designada': rs.manutG3.cliente,
      'g3.ajuste_ac_cliente_cede': ENERGIA_G3_AC_DOA,
      'g3.ajuste_ac_cliente_recebe': AC_RECEBE,
      'g3.ajuste_ac_prefixo_camara': AC_PREFIXO,
    },
    alvo,
    distribuicoes: { 'g3.vestiario': share(rs.dist.rel6), 'g3.vuc': share(rs.dist.vuc) },
    entradas: {
      mes: {
        baseAj9: m.regraCm ? decimal(m.regraCm.base) : null,
        cmFonte: { planilha: 'PLANILHA', regra: 'REGRA', simples: 'SIMPLES' }[m.cmPctFonte] ?? null,
        vucKwh: rs.vucKwh > 0 ? decimal(rs.vucKwh) : null,
        manutencaoDesignada: rs.manutG3.valor ? decimal(rs.manutG3.valor) : null,
      },
      espelho: linhas
        .filter((line) => rs.fatura[line.chave])
        .map((line) => {
          const [quantidade, valor] = rs.fatura[line.chave];
          return { linha: line.chave, quantidade: line.unidade ? decimal(quantidade) : null, valor: decimal(valor) };
        }),
      custos: categorias.map((c) => ({ categoria: c.chave, valor: decimal(m.custos[c.nome]) })),
      relogios: relogios.map((r) => ({ relogio: r.chave, valor: decimal(rs.relogios[r.chave] ?? 0) })),
      consumos: m.clientes.map((c) => ({
        cliente: c.nome,
        apoioKwh: decimal(c.apoio ?? 0),
        cmKwh: decimal(c.cmKwh ?? 0),
        cmPct: c.cmPct === undefined || c.cmPct === null ? null : percent(c.cmPct),
        semanas: weeks(c.sem),
      })),
      camaras: m.camaras.map((c) => ({ cliente: c.cliente, codigo: c.codigo, kwh: decimal(c.kwh ?? 0), semanas: weeks(c.sem) })),
    },
    ajustes: rs.excecoes
      .filter((e) => e.tipo === 'ajuste')
      .map((e) => ({ cliente: e.cliente, centavos: cents(e.valor), justificativa: e.desc })),
  };
}

mkdirSync(new URL('../../tests/aceite/fixtures/', import.meta.url), { recursive: true });
for (const month of ['2026-08', '2026-09']) {
  const file = new URL(`../../tests/aceite/fixtures/g3-${month}.json`, import.meta.url);
  writeFileSync(file, `${JSON.stringify(build(month), null, 2)}\n`);
  console.log(`gerado: tests/aceite/fixtures/g3-${month}.json`);
}
