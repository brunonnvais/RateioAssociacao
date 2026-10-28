// Carrega as declarações de cálculo do SIGA v39.30 (tests/oraculo/siga/, geradas por scripts/oraculo/extrair-siga.mjs) num vm
// isolado e as fixtures codificadas (DA-35). O oráculo é o próprio código do SIGA: serve para comparar o cálculo novo.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/**
 * @param {'g3'|'g1g2'|'gerador'|'lixo'|'abl'} nome
 * @returns {Record<string, Function|unknown>} as declarações exportadas pelo arquivo do oráculo
 */
export function carregarOraculo(nome) {
  // g3rsCalc formata valores só nos textos de aviso; o formato não entra em nenhuma conta.
  const contexto = { fmtRS: (v) => `R$ ${Number(v).toFixed(2)}` };
  vm.createContext(contexto);
  const codigo = readFileSync(new URL(`./siga/${nome}.js`, import.meta.url), 'utf8');
  vm.runInContext(codigo, contexto, { filename: `oraculo/${nome}.js` });
  return contexto.__oraculo;
}

/** Fixture nova a cada chamada (o SIGA altera o objeto do mês que recebe). */
export function fixture(nome) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${nome}.json`, import.meta.url), 'utf8'));
}
