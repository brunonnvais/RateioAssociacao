// NSI-231 (item 2): o plano da união de um duplicado (puro) — o que muda de dono, o que fica com o duplicado e o que impede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planMerge } from '../../../src/server/core/registry/client-merge.js';

const empty = (id, shortName, active = true) => ({
  cliente: { id, shortName, active },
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
  contagens: {},
});

test('NSI231-01 muda de dono só o que não conflita; o resto fica com o duplicado; conflitos e histórico impedem', () => {
  const keep = {
    ...empty('a', 'CLI-01'),
    fiscal: [{ id: 'fa', inicio: '2026-01' }],
    codigos: [{ id: 'ca', rateio: 'LIXO', tipo: 'CV', codigo: '2210', inicio: '2026-01' }],
    contatos: [{ id: 'ka', email: 'X@exemplo.test' }],
  };
  const drop = {
    ...empty('b', 'CLI-01 antigo'),
    fiscal: [{ id: 'fb', inicio: '2026-01' }],
    codigos: [
      { id: 'cb1', rateio: 'LIXO', tipo: 'CV', codigo: '2211', inicio: '2026-01' },
      { id: 'cb2', rateio: 'GERADOR', tipo: 'CV', codigo: '2192', inicio: '2026-01' },
    ],
    contatos: [
      { id: 'kb1', email: 'x@exemplo.test' },
      { id: 'kb2', email: 'y@exemplo.test' },
    ],
    aliases: [{ id: 'al' }],
    doTipoCliente: [{ id: 'pv' }],
    areas: [{ id: 'ar', grupoId: 'g1', inicio: '2026-10', fim: null }],
  };
  const plan = planMerge(keep, drop);
  assert.deepEqual(plan.bloqueios, []);
  assert.deepEqual(plan.mover.fiscal, [], 'vale o fiscal do que fica');
  assert.deepEqual(plan.mover.codigos, ['cb2']);
  assert.deepEqual(plan.mover.contatos, ['kb2'], 'e-mail repetido (sem diferenciar maiúsculas) fica');
  assert.deepEqual(plan.mover.aliases, ['al']);
  assert.deepEqual(plan.mover.doTipoCliente, ['pv']);
  assert.deepEqual(plan.mover.areas, ['ar']);
  assert.equal(plan.inativar, true);
  assert.equal(plan.fica.length, 3);

  // Área no mesmo grupo nos dois, o mesmo parâmetro por cliente no mesmo período, a mesma tabela de divisão, histórico.
  const blocked = planMerge(
    {
      ...keep,
      areas: [{ id: 'x', grupoId: 'g1', inicio: '2026-01', fim: null }],
      porCliente: [{ id: 'p1', chave: 'g3.cm_pct_alvo', inicio: '2026-01' }],
      distribuicao: [{ id: 'd1', distribuicaoId: 'D', chave: 'gerador.clientes' }],
    },
    {
      ...drop,
      porCliente: [{ id: 'p2', chave: 'g3.cm_pct_alvo', inicio: '2026-06' }],
      distribuicao: [{ id: 'd2', distribuicaoId: 'D', chave: 'gerador.clientes' }],
      contagens: { calculoLinhas: 3 },
    },
  );
  assert.equal(blocked.bloqueios.length, 4, blocked.bloqueios.join(' | '));

  // Já unido: inativo e nada a mover.
  assert.equal(planMerge(keep, empty('b', 'CLI-01 antigo', false)).jaUnido, true);
  assert.match(planMerge(keep, keep).bloqueios[0], /dois clientes diferentes/);
});
