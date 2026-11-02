// Carrega a fixture de aceite do ABL (tests/aceite/fixtures/abl-ops3641.json) no ambiente da E1 pelos SERVIÇOS de verdade:
// grupos, clientes (com a NF/imposto do cadastro fiscal: DA-47), áreas e o modelo do comunicado pela fila (OPERADOR pede,
// APROVADOR aprova), a taxa adm. padrão e o mês aberto. Clientes CLI-xx; vacância e "Outros" entram como clientes do cadastro.
import { readFileSync } from 'node:fs';
import { ptbr } from './g3-fixture.js';

export const ablFixture = () => JSON.parse(readFileSync(new URL('../aceite/fixtures/abl-ops3641.json', import.meta.url), 'utf8'));

export const MODELO_TESTE =
  'Cliente: {{cliente}} · Área: {{area}} · Participação: {{participacao}}% · Valor: R$ {{valor}} · {{numOps}} — {{data}} ({{descricao}})';

/**
 * @param {Awaited<ReturnType<typeof import('./e1-world.js').createE1World>>} env
 * @param {object} fx
 */
export async function loadAblFixture(env, fx = ablFixture()) {
  const operador = env.as('operador');
  const month = fx.mes;
  const nf = new Map(fx.lancamento.participantes.filter((p) => p.emiteNf).map((p) => [p.cliente, p.pctImposto]));
  for (const code of [...new Set(fx.areas.map((a) => a.grupo))]) {
    await env.passThrough(() => env.registry.createGroup(operador, { codigo: code, nome: `Grupo ${code}` }, 'c'));
  }

  // O cadastro guarda o código do grupo em maiúsculas ("DIVERSOS", "G3 FRIA"): o mapa usa o código da fixture como chave.
  const saved = await env.registryStore.listGroups();
  const groups = new Map(
    [...new Set(fx.areas.map((a) => a.grupo))].map((code) => [code, saved.find((g) => g.code === code.toLocaleUpperCase('pt-BR')).id]),
  );
  const anyGroup = groups.get('G3');
  for (const nome of fx.clientes) {
    const fiscal = nf.has(nome) ? [{ emiteNf: true, pctImposto: ptbr(nf.get(nome)), inicio: '2026-01' }] : [];
    await env.passThrough(() =>
      env.registry.createClient(operador, { nome, grupos: [{ grupo: anyGroup, inicio: '2026-01' }], fiscal }, 'c'),
    );
  }

  const clientId = async (code) => (await env.registryStore.findClientByShortName(code)).id;
  const vig = { inicio: month, justificativa: 'Carga da fixture de aceite' };
  for (const a of fx.areas) {
    const cliente = await clientId(a.cliente);
    await env.passThrough(() =>
      env.ablSetup.save(
        operador,
        'areas',
        { cliente, grupo: groups.get(a.grupo), area: ptbr(a.area), marcadoPorPadrao: a.marcadoPorPadrao, ...vig },
        {},
        'c',
      ),
    );
  }

  await env.passThrough(() =>
    env.ablSetup.save(operador, 'modelos', { nome: 'Comunicado padrão', texto: MODELO_TESTE, ordem: 1, ...vig }, {}, 'c'),
  );
  await env.passThrough(() =>
    env.parameters.proposeValue(operador, { chave: 'abl.tx_adm_padrao', valor: ptbr(fx.lancamento.txAdm), ...vig }, 'c'),
  );
  if (!(await env.competenceStore.getByMonth(month))) await env.competences.open(operador, month, 'c');

  /** O lançamento da fixture no formato da API. */
  const lancamento = async (changes = {}) => ({
    descricao: fx.lancamento.descricao,
    data: fx.lancamento.data,
    valorTotal: ptbr((Number(fx.lancamento.valorTotalCentavos) / 100).toFixed(2)),
    grupos: fx.lancamento.grupos.map((code) => groups.get(code)),
    participantes: await Promise.all(
      fx.lancamento.participantes.map(async (p) => ({
        cliente: await clientId(p.cliente),
        grupo: groups.get(p.grupo),
        ...(changes[p.cliente] ?? {}),
      })),
    ),
  });
  return { clientId, groups, lancamento };
}
