// F-07 × OWASP: célula de TEXTO que começa com =, +, -, @, tab ou CR sai com ' na frente, em TODO CSV exportado.
// Nome de perfil é digitado por pessoas. Dados FICTÍCIOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvRow } from '../../src/server/core/grid/csv.js';
import { withAppServer } from '../helpers/app-http.js';

const text = (key) => ({ key, label: key, type: 'text' });

test('CSV-TC-001 célula de texto com fórmula recebe apóstrofo; número e data saem como estão', () => {
  const columns = [text('a'), text('b'), text('c'), text('d'), text('e'), text('f'), { key: 'n', label: 'n', type: 'number' }];
  assert.equal(
    csvRow({ a: '=1+1', b: '@SOMA', c: '+5', d: '-3', e: '\tTAB', f: 'normal', n: -5 }, columns),
    "'=1+1;'@SOMA;'+5;'-3;'\tTAB;normal;-5\r\n",
  );
  assert.equal(csvRow({ a: '\rCR' }, [text('a')]), `"'\rCR"\r\n`);
});

test('CSV-TC-003 perfis: nome "=1+1" e "@SOMA" saem neutralizados no CSV do ADMIN', async () => {
  await withAppServer(async ({ send, get }) => {
    assert.equal((await send('POST', '/api/perfis', 'admin', { codigo: 'FORMULA_A', nome: '=1+1' })).status, 201);
    assert.equal((await send('POST', '/api/perfis', 'admin', { codigo: 'FORMULA_B', nome: '@SOMA' })).status, 201);
    const response = await get('/api/perfis/exportar.csv?busca=FORMULA', 'admin');
    const lines = Buffer.from(await response.arrayBuffer())
      .subarray(3)
      .toString('utf8')
      .split('\r\n');
    assert.deepEqual(lines, [
      'Código;Nome;Situação;Tipo',
      "FORMULA_A;'=1+1;Ativo;Criado na aplicação",
      "FORMULA_B;'@SOMA;Ativo;Criado na aplicação",
      '',
    ]);
  });
});
