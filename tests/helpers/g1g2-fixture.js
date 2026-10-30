// Carrega uma fixture de aceite do G1+G2 (tests/aceite/fixtures/g1g2-*.json) no ambiente da E1 pelos SERVIÇOS de verdade:
// clientes, categorias pela fila (OPERADOR pede, APROVADOR aprova), custos e consumos do mês. Números no pt-BR que a tela
// digitaria. Clientes CLI-xx (criados se ainda não existirem).
import { ptbr } from './g3-fixture.js';

/**
 * @param {Awaited<ReturnType<typeof import('./e1-world.js').createE1World>>} env
 * @param {object} fx fixture de aceite do G1+G2
 */
export async function loadG1G2Fixture(env, fx) {
  const operador = env.as('operador');
  const month = fx.mes;
  const groups = await env.registryStore.listGroups();
  if (!groups.some((g) => g.code === 'G1')) {
    await env.passThrough(() => env.registry.createGroup(operador, { codigo: 'G1', nome: 'Galpão G1' }, 'c'));
  }

  const g1 = (await env.registryStore.listGroups()).find((g) => g.code === 'G1').id;
  const ids = new Map();
  for (const nome of fx.clientes) {
    let client = await env.registryStore.findClientByShortName(nome);
    if (!client) {
      await env.passThrough(() => env.registry.createClient(operador, { nome, grupos: [{ grupo: g1, inicio: month }] }, 'c'));
      client = await env.registryStore.findClientByShortName(nome);
    }

    ids.set(nome, client.id);
  }

  if (!(await env.competenceStore.getByMonth(month))) await env.competences.open(operador, month, 'c');
  for (const c of fx.cadastro.categorias) {
    await env.passThrough(() =>
      env.g1g2Setup.save(
        operador,
        'categorias',
        { nome: c.nome, ordem: c.ordem, inicio: month, justificativa: 'Fixture de aceite' },
        {},
        'c',
      ),
    );
  }

  const { categorias } = await env.g1g2Setup.setupAt(month);
  const idOf = (chave) => categorias.find((c) => c.nome === fx.cadastro.categorias.find((f) => f.chave === chave).nome).id;
  let version = (await env.g1g2Entries.entriesAt(month)).version;
  const section = async (name, items) => {
    version = (await env.g1g2Entries.save(operador, month, name, items, version, 'c')).version ?? version;
  };
  await section(
    'custos',
    fx.entradas.custos.map((row) => ({ categoria: idOf(row.categoria), valor: ptbr(row.valor) })),
  );
  await section(
    'consumos',
    fx.entradas.consumos.map((row) => ({ cliente: ids.get(row.cliente), kwh: ptbr(row.kwh) })),
  );
  return { clientId: (code) => ids.get(code) };
}
