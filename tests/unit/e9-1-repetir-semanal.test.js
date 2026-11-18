// C2 (E9.1): "+ Repetir semanal" no gerador — +7 dias, mesma hora e duração, só com a queda dentro do mês aberto (DA-17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyRepeats } from '../../src/web/js/weekly-repeat.js';

test('SEM-001 repete a cada 7 dias até o fim do mês, com a mesma hora e duração (virada de dia incluída)', () => {
  const result = weeklyRepeats({ queda: '2026-11-03T22:00', retorno: '2026-11-04T01:30' }, '2026-11');
  assert.deepEqual(result, {
    ok: true,
    rows: [
      { queda: '2026-11-10T22:00', retorno: '2026-11-11T01:30' },
      { queda: '2026-11-17T22:00', retorno: '2026-11-18T01:30' },
      { queda: '2026-11-24T22:00', retorno: '2026-11-25T01:30' },
    ],
  });
});

test('SEM-002 nunca cria queda em outro mês (o retorno pode virar o mês); não repete data e hora que já está na lista', () => {
  const result = weeklyRepeats({ queda: '2026-02-21T23:00', retorno: '2026-02-22T02:00' }, '2026-02', ['2026-02-28T23:00']);
  assert.deepEqual(result, { ok: false, reason: 'Não há próxima semana dentro deste mês.' });
  const turn = weeklyRepeats({ queda: '2026-02-21T23:00', retorno: '2026-02-22T02:00' }, '2026-02');
  assert.deepEqual(turn.rows, [{ queda: '2026-02-28T23:00', retorno: '2026-03-01T02:00' }]);
  assert.deepEqual(weeklyRepeats({ queda: '2026-11-30T08:00', retorno: '2026-11-30T09:00' }, '2026-11'), {
    ok: false,
    reason: 'Não há próxima semana dentro deste mês.',
  });
});

test('SEM-003 recusa ocorrência incompleta, invertida, inválida ou de outro mês', () => {
  assert.match(weeklyRepeats({ queda: '', retorno: '2026-11-01T10:00' }, '2026-11').reason, /Preencha a queda e o retorno/);
  assert.match(weeklyRepeats({ queda: '2026-11-01T10:00', retorno: '2026-11-01T10:00' }, '2026-11').reason, /depois da queda/);
  assert.match(weeklyRepeats({ queda: '2026-02-31T10:00', retorno: '2026-03-01T10:00' }, '2026-02').reason, /Preencha/);
  assert.match(weeklyRepeats({ queda: '2026-10-31T10:00', retorno: '2026-10-31T12:00' }, '2026-11').reason, /no mês desta tela/);
  assert.match(weeklyRepeats(null, '2026-11').reason, /Preencha/);
});

test('SEM-004 (revisão, B3) aceita os segundos zerados do celular e não repete a mesma hora escrita com segundos', () => {
  const result = weeklyRepeats({ queda: '2026-11-17T22:00:00', retorno: '2026-11-18T01:30:00.000' }, '2026-11', ['2026-11-24T22:00:00']);
  assert.deepEqual(result, { ok: false, reason: 'Não há próxima semana dentro deste mês.' });
  assert.deepEqual(weeklyRepeats({ queda: '2026-11-17T22:00:00', retorno: '2026-11-18T01:30:00' }, '2026-11').rows, [
    { queda: '2026-11-24T22:00', retorno: '2026-11-25T01:30' },
  ]);
  assert.match(weeklyRepeats({ queda: '2026-11-17T22:00:30', retorno: '2026-11-18T01:30' }, '2026-11').reason, /Preencha/);
});
