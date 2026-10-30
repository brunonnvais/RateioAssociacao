// Peças comuns da gravação de um cálculo (E2+, plano 2.5; DA-49), usadas por todos os rateios: o JSON canônico e o hash das
// entradas (o mesmo conteúdo dá sempre o mesmo hash), a serialização do resultado (racional → texto exato, centavos → texto)
// e o cadastro do cliente que valia no mês, para a foto do fechamento. Regras puras, sem I/O (o cliente vem de fora).
import { createHash } from 'node:crypto';
import { covers } from './vigencia.js';
import { toFixed } from '../money/rational.js';

/** JSON com as chaves em ordem: o mesmo conteúdo dá sempre o mesmo texto (e o mesmo hash). */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value ?? null);
}

export const hashOf = (input) => createHash('sha256').update(canonicalJson(input)).digest('hex');

/** Racional em texto exato ("n/d"), para gravar e reproduzir, e em decimal (10 casas) para ler. */
export const exactText = (value) => `${value.n}/${value.d}`;
export const decimalText = (value, places = 10) => toFixed(value, places);

const isRational = (value) => value && typeof value === 'object' && typeof value.n === 'bigint' && typeof value.d === 'bigint';

/** Resultado → JSON gravável: racional vira { exato: "n/d", decimal } e centavos (BigInt) viram texto. */
export function serialize(value) {
  if (isRational(value)) return { exato: exactText(value), decimal: decimalText(value) };
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serialize(item)]));
  return value;
}

/**
 * DA-49 (revisão da E2, M2): o cadastro do cliente que valia no mês — grupos, imposto/NF e os códigos do rateio — de cada
 * cliente citado no cálculo, para a foto do fechamento (fora do hash: o cálculo não lê esses atributos).
 * @param {{ getClient(id: string): Promise<object|null> }} clients
 * @param {Iterable<string|null|undefined>} ids
 */
export async function clientRegistryAt(clients, ids, month, rateio) {
  const out = [];
  for (const id of [...new Set(ids)].filter(Boolean).sort()) {
    const client = await clients.getClient(id);
    if (!client) continue;
    const at = (rows) => (rows ?? []).filter((row) => covers(row, month));
    out.push({
      id,
      nome: client.shortName,
      grupos: at(client.grupos).map(({ grupoId }) => grupoId),
      fiscal: at(client.fiscal).map(({ emiteNf, pctImposto }) => ({ emiteNf, pctImposto })),
      codigos: at(client.codigos)
        .filter((row) => row.rateio === rateio)
        .map(({ tipo, codigo }) => ({ tipo, codigo })),
    });
  }

  return out;
}
