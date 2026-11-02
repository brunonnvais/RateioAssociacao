// Carrega as fixtures de aceite do gerador e do lixo (tests/aceite/fixtures/) no ambiente da E1 pelos SERVIÇOS de verdade:
// grupo, clientes, parâmetros e distribuições pela fila (OPERADOR pede, APROVADOR aprova), o mês aberto e as entradas do mês.
// Números convertidos do texto canônico da fixture para o pt-BR que a tela digitaria. Clientes CLI-xx (DA-35).
import { ptbr } from './g3-fixture.js';

async function ensureClients(env, names) {
  const operador = env.as('operador');
  if (!(await env.registryStore.listGroups()).some((g) => g.code === 'E5')) {
    await env.passThrough(() => env.registry.createGroup(operador, { codigo: 'E5', nome: 'Grupo da fixture da E5' }, 'c'));
  }

  const group = (await env.registryStore.listGroups()).find((g) => g.code === 'E5').id;
  const ids = new Map();
  for (const nome of names) {
    if (!(await env.registryStore.findClientByShortName(nome))) {
      await env.passThrough(() => env.registry.createClient(operador, { nome, grupos: [{ grupo: group, inicio: '2026-01' }] }, 'c'));
    }

    ids.set(nome, (await env.registryStore.findClientByShortName(nome)).id);
  }

  return ids;
}

async function proposeAll(env, fx, ids, extraValues = {}) {
  const operador = env.as('operador');
  const vig = { inicio: fx.mes, justificativa: 'Carga da fixture de aceite' };
  for (const [chave, valor] of Object.entries({ ...fx.parametros, ...extraValues })) {
    const typed = ids.has(valor) ? ids.get(valor) : ptbr(valor);
    await env.passThrough(() => env.parameters.proposeValue(operador, { chave, valor: typed, ...vig }, 'c'));
  }

  if (!(await env.competenceStore.getByMonth(fx.mes))) await env.competences.open(operador, fx.mes, 'c');
}

/** Gerador: clientes, parâmetros, divisão e as ocorrências do mês. */
export async function loadGeradorFixture(env, fx) {
  const operador = env.as('operador');
  const ids = await ensureClients(env, fx.clientes);
  await proposeAll(env, fx, ids);
  await env.passThrough(() =>
    env.parameters.proposeDistribution(
      operador,
      {
        chave: 'gerador.clientes',
        inicio: fx.mes,
        justificativa: 'Carga da fixture de aceite',
        itens: fx.distribuicao.map((d) => ({ cliente: ids.get(d.cliente), percentual: ptbr(d.percentual) })),
      },
      'c',
    ),
  );
  await env.geradorEntries.save(
    operador,
    fx.mes,
    'ocorrencias',
    fx.ocorrencias.map(({ queda, retorno, obs }) => ({ queda, retorno, obs })),
    (await env.geradorEntries.entriesAt(fx.mes)).version,
    'c',
  );
  return { clientId: (code) => ids.get(code) };
}

/** Lixo: clientes, parâmetros (com os dois clientes de papel especial), o bloco G1/G2 e os valores do mês. */
export async function loadLixoFixture(env, fx) {
  const operador = env.as('operador');
  const ids = await ensureClients(env, fx.clientes);
  await proposeAll(env, fx, ids, { 'lixo.cliente_g2g3': fx.clienteDividido, 'lixo.cliente_contrato': fx.clienteContrato });
  await env.passThrough(() =>
    env.parameters.proposeDistribution(
      operador,
      {
        chave: 'lixo.clientes',
        inicio: fx.mes,
        justificativa: 'Carga da fixture de aceite',
        itens: fx.distribuicao.map((d) => ({
          cliente: ids.get(d.cliente),
          percentual: ptbr(d.percentual),
          extras: { ajusteAdm: ptbr(d.ajusteAdm) },
        })),
      },
      'c',
    ),
  );
  const { lixoG12, lixoG3, cadri } = fx.entradas;
  await env.lixoEntries.save(
    operador,
    fx.mes,
    'valores',
    { lixoG12: ptbr(lixoG12), lixoG3: ptbr(lixoG3), cadri: cadri === '0' ? '' : ptbr(cadri) },
    (await env.lixoEntries.entriesAt(fx.mes)).version,
    'c',
  );
  return { clientId: (code) => ids.get(code) };
}
