// Gera as fixtures de aceite do gerador e do lixo (tests/aceite/fixtures/gerador-AAAA-MM.json e lixo-AAAA-MM.json) a partir
// das fixtures do oráculo do SIGA (tests/oraculo/fixtures/), no MODELO DO SISTEMA NOVO: parâmetros com as chaves do catálogo,
// distribuições, entradas do mês e ocorrências com data e hora (DA-17). Clientes só como códigos (DA-35).
// Os pesos do lixo são frações da pesagem no SIGA (1980/10100…, 07:16); aqui voltam a ser a pesagem em kg (DA-55): fração ×
// 10100 kg, o total da pesagem do Estudo Base.
// Uso: node scripts/aceite/gerar-fixtures-gerador-lixo.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture } from '../../tests/oraculo/carregar.js';

function decimal(value) {
  const text = String(value);
  if (/e/i.test(text)) throw new Error(`Número em notação científica na fixture: ${text}`);
  return text;
}

/** Fração do SIGA (0,196039…) → a pesagem em kg ("1980"): fração × 10100 kg (LIXO_PADRAO, 07:16), com 3 casas. */
const PESAGEM_TOTAL_KG = 10100;
/** Ajuste de peso do SIGA em fração (0,1) → pontos percentuais ("10"). */
const points = (fraction) => String(Math.round(fraction * 100 * 1e6) / 1e6);
const kg = (fraction) => String(Math.round(fraction * PESAGEM_TOTAL_KG * 1000) / 1000);

function gerador(month) {
  const m = fixture('gerador')[month];
  return {
    origem: `tests/oraculo/fixtures/gerador.json (${month}), gerado por scripts/aceite/gerar-fixtures-gerador-lixo.mjs — não editar à mão.`,
    mes: month,
    clientes: m.clientes.map((c) => c.nome),
    parametros: {
      'gerador.litros_hora': decimal(m.litrosHora),
      'gerador.kw_hora': decimal(m.kwHora),
      'gerador.preco_diesel': decimal(m.precoLitro),
      'gerador.manutencao_kw': decimal(m.manutKw),
      'gerador.depreciacao_kw': decimal(m.deprecKw),
    },
    distribuicao: m.clientes.map((c) => ({ cliente: c.nome, percentual: decimal(c.pct) })),
    ocorrencias: m.ocorrencias.map((o) => ({ queda: `${o.data}T${o.queda}`, retorno: `${o.data}T${o.retorno}`, obs: o.obs })),
  };
}

function lixo(month) {
  const m = fixture('lixo')[month];
  return {
    origem: `tests/oraculo/fixtures/lixo.json (${month}), gerado por scripts/aceite/gerar-fixtures-gerador-lixo.mjs — não editar à mão.`,
    mes: month,
    clientes: [...m.clientes.map((c) => c.nome), 'CLI-29', 'CLI-32'],
    parametros: {
      'lixo.adm_pct': decimal(m.admPct),
      'lixo.caminhao': decimal(m.caminhao),
      'lixo.pragas': decimal(m.pragas),
      'lixo.pesagem_g12': kg(m.pesos.g12),
      'lixo.pesagem_cliente_g2g3': kg(m.pesos.cli29),
      'lixo.pesagem_cliente_contrato': kg(m.pesos.cli32),
      'lixo.pesagem_via': kg(m.pesos.via),
      'lixo.ajuste_peso_g12': points(m.ajPesos.g12),
      'lixo.ajuste_peso_cliente_g2g3': points(m.ajPesos.cli29),
      'lixo.cliente_g2g3_pct_g12': decimal(m.cli29PctG12),
      'lixo.cliente_g2g3_parte_g2': decimal(m.cli29SplitG2),
      'lixo.contrato_valor': decimal(m.cli32Contrato),
      'lixo.contrato_parte_g12': decimal(m.cli32PartG12),
    },
    // No SIGA, os dois papéis têm identificadores próprios no código (cli29: dividido G2/G3; cli32: contrato fixo).
    clienteDividido: 'CLI-29',
    clienteContrato: 'CLI-32',
    distribuicao: m.clientes.map((c) => ({ cliente: c.nome, percentual: decimal(c.pct), ajusteAdm: decimal(c.ajAdm) })),
    entradas: { lixoG12: decimal(m.lixoG12), lixoG3: decimal(m.lixoG3), cadri: decimal(m.cadri) },
  };
}

mkdirSync(new URL('../../tests/aceite/fixtures/', import.meta.url), { recursive: true });
for (const [name, build] of [
  ['gerador', gerador],
  ['lixo', lixo],
]) {
  writeFileSync(
    new URL(`../../tests/aceite/fixtures/${name}-2026-08.json`, import.meta.url),
    `${JSON.stringify(build('2026-08'), null, 2)}\n`,
  );
  console.log(`gerado: tests/aceite/fixtures/${name}-2026-08.json`);
}
