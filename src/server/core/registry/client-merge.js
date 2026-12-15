// Teste do Pedro de 12/12 (NSI-231, item 2): unir os cadastros DUPLICADOS que a carga do SIGA deixou na homologação antes do
// de-para (ex.: o nome antigo e o renomeado do mesmo cliente). Nada direto no banco: a união é um PEDIDO na fila (dupla
// aprovação, K06), com prévia sem gravar, executado pelo caso de uso e com a trilha na mesma transação. Idempotente: o par
// já unido (duplicado inativo e sem nada a mover) não muda nada.
//
// O que muda de dono (do duplicado para o que fica): grupos de faturamento, fiscal, códigos (CV/UC), nomes das planilhas
// (aliases), contatos, parâmetros por cliente e do tipo cliente, itens das tabelas de divisão, relógios do G3 e áreas do ABL.
// O duplicado fica INATIVO (nada se apaga; o que não muda de dono continua com ele, só para consulta).
// Recusa (com a lista): o duplicado aparece em dado do mês, cálculo, lançamento ou demonstrativo — o histórico fechado não
// é reescrito; e conflitos que pedem decisão (o mesmo parâmetro por cliente, a mesma tabela de divisão ou o mesmo grupo do
// ABL nos dois).
import { applyChange } from '../shared/apply-change.js';
import { ValidationError } from '../shared/errors.js';
import { PARAMETER_DEFINITIONS } from '../parameters/definitions.js';

const MODULE = 'clients';
// Como os outros pedidos de cadastro (registry-service): aprovado por quem aprova cadastros.
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'cadastro' })] });
/** Onde o duplicado não pode aparecer (histórico de meses e cálculos). */
export const BLOQUEIOS = Object.freeze({
  ajustes: 'ajuste(s) de mês',
  g3Consumos: 'consumo(s) do G3 no mês',
  g3Camaras: 'câmara(s) do G3 no mês',
  g1g2Consumos: 'consumo(s) do G1+G2 no mês',
  calculoLinhas: 'linha(s) de cálculo',
  ablParticipantes: 'participação(ões) em lançamento do ABL',
  demonstrativos: 'demonstrativo(s) emitido(s)',
});
export const CLIENT_PARAMETER_KEYS = Object.freeze(PARAMETER_DEFINITIONS.filter((d) => d.tipo === 'cliente').map((d) => d.key));
const overlaps = (a, b) => a.inicio <= (b.fim ?? '9999-12') && b.inicio <= (a.fim ?? '9999-12');
const vigentes = (rows) => rows.filter((r) => (r.situacao ?? 'VIGENTE') !== 'CANCELADA');

/**
 * O plano da união (puro): o que muda de dono, o que fica com o duplicado e o que impede.
 * @param {object} keep referências do cliente que fica (mesma forma de drop)
 * @param {object} drop referências do duplicado: { cliente, grupos, fiscal, codigos, aliases, contatos, porCliente,
 *   doTipoCliente, distribuicao, relogios, areas, contagens }
 */
export function planMerge(keep, drop) {
  const bloqueios = [];
  if (keep.cliente.id === drop.cliente.id) bloqueios.push('Escolha dois clientes diferentes.');
  if (!keep.cliente.active) bloqueios.push(`"${keep.cliente.shortName}" está inativo: escolha um cliente ativo para ficar.`);
  for (const [key, label] of Object.entries(BLOQUEIOS)) {
    const count = drop.contagens?.[key] ?? 0;
    if (count > 0) bloqueios.push(`"${drop.cliente.shortName}" tem ${count} ${label}: o histórico não é reescrito.`);
  }

  const mover = {
    grupos: [],
    fiscal: [],
    codigos: [],
    aliases: [],
    contatos: [],
    porCliente: [],
    doTipoCliente: [],
    distribuicao: [],
    relogios: [],
    areas: [],
  };
  const fica = [];
  for (const g of drop.grupos) {
    if (keep.grupos.some((k) => k.grupoId === g.grupoId && overlaps(k, g))) fica.push(`grupo de faturamento (já existe no que fica)`);
    else mover.grupos.push(g.id);
  }

  if (keep.fiscal.length === 0) mover.fiscal.push(...drop.fiscal.map((f) => f.id));
  else if (drop.fiscal.length) fica.push('fiscal (NF e imposto): vale o do cliente que fica');
  for (const c of drop.codigos) {
    if (keep.codigos.some((k) => k.rateio === c.rateio && k.tipo === c.tipo && overlaps(k, c))) {
      fica.push(`${c.tipo} ${c.codigo} do ${c.rateio} (o que fica já tem ${c.tipo} nesse rateio)`);
    } else mover.codigos.push(c.id);
  }

  mover.aliases.push(...drop.aliases.map((a) => a.id));
  const emails = new Set(keep.contatos.map((c) => c.email.toLowerCase()));
  for (const c of drop.contatos) {
    if (emails.has(c.email.toLowerCase())) fica.push('contato repetido (mesmo e-mail)');
    else mover.contatos.push(c.id);
  }

  for (const p of vigentes(drop.porCliente)) {
    if (vigentes(keep.porCliente).some((k) => k.chave === p.chave && overlaps(k, p))) {
      bloqueios.push(`O parâmetro "${p.chave}" tem valor para os dois clientes no mesmo período: decida qual vale e cancele o outro.`);
    } else mover.porCliente.push(p.id);
  }

  mover.doTipoCliente.push(...drop.doTipoCliente.map((p) => p.id));
  for (const item of drop.distribuicao) {
    if (keep.distribuicao.some((k) => k.distribuicaoId === item.distribuicaoId)) {
      bloqueios.push(`A tabela de divisão "${item.chave}" tem os dois clientes: decida a % e grave uma versão nova antes de unir.`);
    } else mover.distribuicao.push(item.id);
  }

  mover.relogios.push(...drop.relogios.map((r) => r.id));
  for (const area of vigentes(drop.areas)) {
    if (vigentes(keep.areas).some((k) => k.grupoId === area.grupoId && overlaps(k, area))) {
      bloqueios.push(
        `Os dois clientes têm área do ABL no grupo ${area.grupoCodigo ?? area.grupoId}: decida a área e cancele uma das duas antes de unir.`,
      );
    } else mover.areas.push(area.id);
  }

  const total = Object.values(mover).reduce((sum, ids) => sum + ids.length, 0);
  const jaUnido = !drop.cliente.active && total === 0;
  return { bloqueios, mover, fica: [...new Set(fica)], total, jaUnido, inativar: drop.cliente.active };
}

const LABELS = Object.freeze({
  grupos: 'grupos de faturamento',
  fiscal: 'fiscal',
  codigos: 'códigos (CV/UC)',
  aliases: 'nomes das planilhas',
  contatos: 'contatos',
  porCliente: 'parâmetros por cliente',
  doTipoCliente: 'parâmetros que apontam para o cliente',
  distribuicao: 'itens de tabelas de divisão',
  relogios: 'relógios do G3',
  areas: 'áreas do ABL',
});

/** Resumo do plano em português (prévia e trilha). */
export function describePlan(keep, drop, plan) {
  return {
    'Cliente que fica': keep.cliente.shortName,
    'Duplicado (fica inativo)': drop.cliente.shortName,
    ...Object.fromEntries(
      Object.entries(plan.mover)
        .filter(([, ids]) => ids.length)
        .map(([key, ids]) => [`Muda de dono: ${LABELS[key]}`, String(ids.length)]),
    ),
    ...(plan.fica.length ? { 'Fica com o duplicado (só consulta)': plan.fica.join('; ') } : {}),
  };
}

/**
 * @param {{ refs: { collect(clientId: string): Promise<object|null>, merge(keepId: string, dropId: string, plan: object): Promise<void> },
 *           authorizer: object, gate: object, audit: object, transaction?: Function }} deps
 */
export function createClientMergeService({ refs, authorizer, gate, audit, transaction = (work) => work() }) {
  async function load(ref, field) {
    const client = typeof ref === 'string' ? ((await refs.collect(ref)) ?? null) : null;
    if (!client) throw new ValidationError('invalid-client', 'Escolha o cliente.', { field });
    return client;
  }

  async function plan(input) {
    const keep = await load(input?.manter, 'manter');
    const drop = await load(input?.juntar, 'juntar');
    const result = planMerge(keep, drop);
    return { keep, drop, plan: result, resumo: describePlan(keep, drop, result) };
  }

  const service = Object.freeze({
    /** Prévia: nada é gravado. */
    async preview(identity, input) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const { plan: result, resumo } = await plan(input);
      return { bloqueios: result.bloqueios, jaUnido: result.jaUnido, fica: result.fica, total: result.total, resumo };
    },

    /** O pedido (fila; quem pede não aprova). Aprovado, o executor refaz o plano e aplica numa transação, com a trilha. */
    async request(identity, input, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const { keep, drop, plan: result, resumo } = await plan(input);
      if (result.bloqueios.length) throw new ValidationError('merge-blocked', result.bloqueios.join(' '), { field: 'juntar' });
      if (result.jaUnido) return { unchanged: true };
      const before = { [keep.cliente.shortName]: 'ativo', [drop.cliente.shortName]: drop.cliente.active ? 'ativo' : 'inativo' };
      return applyChange(
        { gate, audit, transaction },
        {
          actorUserId: identity.userId,
          actorLogin: identity.login,
          module: MODULE,
          operation: 'update',
          entityType: 'client',
          entityId: drop.cliente.id,
          correlationId,
          approval,
          proposal: {
            label: `Unir "${drop.cliente.shortName}" em "${keep.cliente.shortName}" (cadastro duplicado)`,
            lockKey: `client:${drop.cliente.id}`,
            before,
            after: resumo,
            routing: ROUTING,
            replay: { action: 'merge', args: { input: { manter: keep.cliente.id, juntar: drop.cliente.id } } },
          },
        },
        async () => {
          // Na hora de aplicar, o plano é refeito (o cadastro pode ter mudado desde o pedido).
          const fresh = await plan({ manter: keep.cliente.id, juntar: drop.cliente.id });
          if (fresh.plan.bloqueios.length) throw new ValidationError('merge-blocked', fresh.plan.bloqueios.join(' '), { field: 'juntar' });
          await refs.merge(keep.cliente.id, drop.cliente.id, fresh.plan);
          return { before, after: fresh.resumo, result: { manter: keep.cliente.id, juntar: drop.cliente.id } };
        },
      );
    },
  });
  return service;
}

/** Executor da fila. */
export const clientMergeExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  if (action === 'merge') return service.request(identity, args.input, request.correlationId, { approval });
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};
