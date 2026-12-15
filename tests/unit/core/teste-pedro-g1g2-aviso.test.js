// Teste do Pedro de 12/12/2026 (item 3): sem os parâmetros da manutenção G1/G2, o mês avisa AO ABRIR o que falta (antes, os
// rótulos mostravam "de 0 a ?%" e o erro só vinha ao gravar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manutencaoAviso } from '../../../src/server/core/g1g2/entries-service.js';

const setup = {
  categorias: [
    { nome: 'Manutenção (15% G1/G2)', papel: 'MANUTENCAO_G1G2' },
    { nome: 'Outra', papel: null },
  ],
};

test('G1G2-AVISO-01 falta um, os dois, nada; padrão acima do máximo; mês sem a categoria', () => {
  assert.match(
    manutencaoAviso(setup, null, '25', '2026-12'),
    /falta o parâmetro "Manutenção G1\/G2: % padrão do lançamento" vigente em 12\/2026/,
  );
  assert.match(manutencaoAviso(setup, null, null, '2026-12'), /faltam os parâmetros .*% padrão.* e .*% máximo.* vigentes em 12\/2026/);
  assert.equal(manutencaoAviso(setup, '15', '25', '2026-12'), null);
  assert.match(manutencaoAviso(setup, '30', '25', '2026-12'), /% padrão \(30%\) passa do máximo \(25%\)/);
  assert.equal(manutencaoAviso({ categorias: [{ nome: 'Outra', papel: null }] }, null, null, '2026-12'), null);
});
