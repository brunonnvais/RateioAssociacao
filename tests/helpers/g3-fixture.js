// Carrega uma fixture de aceite do G3 (tests/aceite/fixtures/) no ambiente da E1 pelos SERVIÇOS de verdade: clientes, cadastro
// do G3 e parâmetros pela fila (OPERADOR pede, APROVADOR aprova), entradas do mês e ajustes direto. Números convertidos do
// texto canônico da fixture para o pt-BR que a tela digitaria (o leitor único recusa o ponto decimal). Clientes CLI-xx.

/** Texto canônico ("1234.5") → pt-BR digitado ("1234,5"). */
export const ptbr = (text) => (text === null || text === undefined ? '' : String(text).replace('.', ','));

/**
 * @param {Awaited<ReturnType<typeof import('./e1-world.js').createE1World>>} env
 * @param {object} fx fixture de aceite
 * @param {{ seedClients?: boolean, openMonth?: boolean }} [options]
 * @returns {Promise<{ clientId: (code: string) => string }>}
 */
export async function loadG3Fixture(env, fx, { seedClients = true, openMonth = true } = {}) {
  const operador = env.as('operador');
  const month = fx.mes;
  if (seedClients) await env.seedClients(fx.clientes.length);
  const ids = new Map();
  for (const code of fx.clientes) ids.set(code, (await env.registryStore.findClientByShortName(code)).id);
  const clientId = (code) => ids.get(code);
  if (openMonth && !(await env.competenceStore.getByMonth(month))) await env.competences.open(operador, month, 'c');

  // Cadastro do G3 desde o mês da fixture.
  const vig = { inicio: month, justificativa: 'Carga da fixture de aceite' };
  const save = (type, input) => env.passThrough(() => env.g3Setup.save(operador, type, { ...vig, ...input }, {}, 'c'));
  for (const l of fx.cadastro.linhas) await save('linhas', { nome: l.nome, unidade: l.unidade, papel: l.papel, ordem: l.ordem });
  for (const c of fx.cadastro.categorias) await save('categorias', { nome: c.nome, entraEmA: c.entraEmA, papel: c.papel, ordem: c.ordem });
  for (const r of fx.cadastro.relogios) {
    await save('relogios', {
      nome: r.nome,
      unidade: r.unidade,
      destino: r.destino,
      cliente: r.cliente ? clientId(r.cliente) : null,
      distribuicao: r.distribuicao ?? null,
      ordem: r.ordem,
    });
  }

  const at = await env.g3Setup.setupAt(month);
  const idOf = (list, fixtureList, chave) => list.find((item) => item.nome === fixtureList.find((f) => f.chave === chave).nome).id;

  // Parâmetros e divisões com vigência desde o mês.
  const propose = (input) =>
    env.passThrough(() => env.parameters.proposeValue(operador, { inicio: month, justificativa: 'Fixture de aceite', ...input }, 'c'));
  const CLIENT_KEYS = new Set([
    'g3.cliente_base_menos_manutencao_85',
    'g3.cliente_manutencao_designada',
    'g3.ajuste_ac_cliente_cede',
    'g3.ajuste_ac_cliente_recebe',
  ]);
  for (const [chave, value] of Object.entries(fx.parametros)) {
    const numeric = ['g3.ml_tarifa_fixo', 'g3.fator_relogio'].includes(chave);
    await propose({ chave, valor: CLIENT_KEYS.has(chave) ? clientId(value) : numeric ? ptbr(value) : value });
  }

  for (const [code, value] of Object.entries(fx.alvo))
    await propose({ chave: 'g3.cm_pct_alvo', cliente: clientId(code), valor: ptbr(value) });
  for (const [chave, list] of Object.entries(fx.distribuicoes)) {
    await env.passThrough(() =>
      env.parameters.proposeDistribution(
        operador,
        {
          chave,
          inicio: month,
          justificativa: 'Fixture de aceite',
          itens: list.map((item) => ({ cliente: clientId(item.cliente), percentual: ptbr(item.percentual) })),
        },
        'c',
      ),
    );
  }

  // Entradas do mês, seção por seção (a versão do mês sobe a cada uma).
  let version = (await env.g3Entries.entriesAt(month)).version;
  const section = async (name, input) => {
    const result = await env.g3Entries.save(operador, month, name, input, version, 'c');
    version = result.version ?? version;
  };
  const e = fx.entradas;
  await section('mes', {
    baseAj9: ptbr(e.mes.baseAj9),
    cmFonte: e.mes.cmFonte ?? '',
    vucKwh: ptbr(e.mes.vucKwh),
    manutencaoDesignada: ptbr(e.mes.manutencaoDesignada),
  });
  await section(
    'espelho',
    e.espelho.map((row) => ({
      linha: idOf(at.linhas, fx.cadastro.linhas, row.linha),
      quantidade: ptbr(row.quantidade),
      valor: ptbr(row.valor),
    })),
  );
  await section(
    'custos',
    e.custos.map((row) => ({ categoria: idOf(at.categorias, fx.cadastro.categorias, row.categoria), valor: ptbr(row.valor) })),
  );
  await section(
    'relogios',
    e.relogios.map((row) => ({ relogio: idOf(at.relogios, fx.cadastro.relogios, row.relogio), valor: ptbr(row.valor) })),
  );
  const weeks = (list) => list.map(ptbr);
  await section(
    'consumos',
    e.consumos.map((row) => ({
      cliente: clientId(row.cliente),
      apoioKwh: ptbr(row.apoioKwh),
      cmKwh: ptbr(row.cmKwh),
      cmPct: ptbr(row.cmPct),
      semanas: weeks(row.semanas),
    })),
  );
  await section(
    'camaras',
    e.camaras.map((row) => ({ cliente: clientId(row.cliente), codigo: row.codigo, kwh: ptbr(row.kwh), semanas: weeks(row.semanas) })),
  );

  // Ajustes do mês (DA-42), em reais.
  for (const a of fx.ajustes) {
    const cents = BigInt(a.centavos);
    const valor = `${cents / 100n},${String(cents % 100n).padStart(2, '0')}`;
    await env.competences.addAdjustment(
      operador,
      { mes: month, rateio: 'G3', cliente: clientId(a.cliente), tipo: 'VALOR', valor, justificativa: a.justificativa },
      'c',
    );
  }

  return { clientId };
}
