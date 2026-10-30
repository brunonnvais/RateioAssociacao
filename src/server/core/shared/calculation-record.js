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

/**
 * Hash das ENTRADAS de um cálculo, sem a ordem do desempate (revisão da E4, M3): a ordem vem do nome curto do cliente, que
 * não tem vigência; renomear não pode marcar como desatualizado um mês cujas entradas não mudaram. DA-53 (aberta) decide a
 * chave definitiva do desempate.
 */
export function inputHash(input) {
  const content = { ...input };
  delete content.ordemClientes;
  return hashOf(content);
}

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

/**
 * DA-52 (Bruno, 30/10/2026): no empate do maior resto, o centavo vai pela ORDEM DO CADASTRO DE CLIENTES (o nome curto,
 * identificador único do cadastro), nunca pela ordem em que a lista foi digitada. O serviço resolve a ordem; o cálculo puro
 * só a recebe (ids). Sem ordem, o desempate é pelo id — determinístico do mesmo jeito.
 * @param {string[]} [order] ids dos clientes na ordem do cadastro
 * @returns {(a: string, b: string) => number}
 */
export function byClientOrder(order = []) {
  const index = new Map(order.map((id, position) => [id, position]));
  return (a, b) => (index.get(a) ?? order.length) - (index.get(b) ?? order.length) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Ids dos clientes na ordem do cadastro (nome curto), para o desempate da DA-52. */
export async function clientOrderByName(clients, ids) {
  const named = [];
  for (const id of [...new Set(ids)].filter(Boolean)) named.push({ id, name: (await clients.getClient(id))?.shortName ?? '' });
  return named.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((item) => item.id);
}
