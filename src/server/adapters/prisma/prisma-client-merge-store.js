// Teste do Pedro de 12/12 (NSI-231, item 2): leitura das referências de um cliente e a união de um duplicado no que fica
// (core/registry/client-merge.js). Só muda o DONO das linhas do plano (cliente_id; e o valor do parâmetro do tipo cliente) e
// inativa o duplicado — sempre dentro da transação do caso de uso (a trilha vai junto). Nada é apagado.
import { CLIENT_PARAMETER_KEYS } from '../../core/registry/client-merge.js';

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaClientMergeStore({ db }) {
  async function collect(clientId) {
    const cliente = await db().cliente.findUnique({ where: { id: clientId } });
    if (!cliente) return null;
    const where = { clienteId: clientId };
    const [grupos, fiscal, codigos, aliases, contatos, porCliente, doTipoCliente, itens, relogios, areas] = await Promise.all([
      db().clienteGrupo.findMany({ where }),
      db().clienteFiscal.findMany({ where }),
      db().clienteCodigo.findMany({ where }),
      db().clienteAlias.findMany({ where }),
      db().clienteContato.findMany({ where }),
      db().parametroValor.findMany({ where }),
      db().parametroValor.findMany({ where: { chave: { in: [...CLIENT_PARAMETER_KEYS] }, valor: clientId } }),
      db().distribuicaoItem.findMany({ where, include: { distribuicao: { select: { chave: true, situacao: true } } } }),
      db().g3Relogio.findMany({ where }),
      db().ablArea.findMany({ where }),
    ]);
    const groupCodes = new Map((await db().grupo.findMany({ select: { id: true, code: true } })).map((g) => [g.id, g.code]));
    const [ajustes, g3Consumos, g3Camaras, g1g2Consumos, calculoLinhas, ablParticipantes, demonstrativos] = await Promise.all([
      db().ajuste.count({ where }),
      db().g3Consumo.count({ where }),
      db().g3Camara.count({ where }),
      db().g1G2Consumo.count({ where }),
      db().calculoLinha.count({ where }),
      db().ablParticipante.count({ where }),
      db().demonstrativo.count({ where }),
    ]);
    return {
      cliente: { id: cliente.id, shortName: cliente.shortName, active: cliente.active, version: cliente.version },
      grupos,
      fiscal,
      codigos,
      aliases,
      contatos,
      porCliente,
      doTipoCliente,
      distribuicao: itens
        .filter((i) => i.distribuicao.situacao !== 'CANCELADA')
        .map((i) => ({ id: i.id, distribuicaoId: i.distribuicaoId, chave: i.distribuicao.chave })),
      relogios,
      areas: areas.map((a) => ({ ...a, grupoCodigo: groupCodes.get(a.grupoId) ?? null })),
      contagens: { ajustes, g3Consumos, g3Camaras, g1g2Consumos, calculoLinhas, ablParticipantes, demonstrativos },
    };
  }

  async function merge(keepId, dropId, plan) {
    const to = { clienteId: keepId };
    const move = (delegate, ids) =>
      ids.length ? db()[delegate].updateMany({ where: { id: { in: ids }, clienteId: dropId }, data: to }) : null;
    await move('clienteGrupo', plan.mover.grupos);
    await move('clienteFiscal', plan.mover.fiscal);
    await move('clienteCodigo', plan.mover.codigos);
    await move('clienteAlias', plan.mover.aliases);
    await move('clienteContato', plan.mover.contatos);
    await move('parametroValor', plan.mover.porCliente);
    await move('distribuicaoItem', plan.mover.distribuicao);
    await move('g3Relogio', plan.mover.relogios);
    await move('ablArea', plan.mover.areas);
    if (plan.mover.doTipoCliente.length) {
      await db().parametroValor.updateMany({ where: { id: { in: plan.mover.doTipoCliente }, valor: dropId }, data: { valor: keepId } });
    }

    if (plan.inativar) {
      const current = await db().cliente.findUnique({ where: { id: dropId }, select: { version: true } });
      await db().cliente.update({ where: { id: dropId }, data: { active: false, version: current.version + 1 } });
    }
  }

  return Object.freeze({ collect, merge });
}
