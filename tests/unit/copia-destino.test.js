// Destino da cópia do repositório: pasta temporária é recusada (pedido do Bruno, 29/10/2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTemporaryFolder } from '../../scripts/lib/copia-destino.js';

const options = { env: { TEMP: String.raw`D:\Temporarios`, TMP: '' }, systemTemp: String.raw`E:\SistemaTemp` };

test('COPIA-TC-001 recusa AppData\\Local\\Temp (qualquer usuário, maiúsculas ou barras), o tmpdir e o TEMP/TMP', () => {
  for (const path of [
    String.raw`C:\Users\fulano\AppData\Local\Temp\claude\x\scratchpad\copias-repo`,
    'c:/users/fulano/appdata/local/temp',
    String.raw`D:\Temporarios\copias`,
    String.raw`E:\SistemaTemp`,
  ]) {
    assert.equal(isTemporaryFolder(path, options), true, path);
  }
});

test('COPIA-TC-002 aceita OneDrive e rede; nome parecido com "Temp" fora dessas pastas não confunde', () => {
  for (const path of [
    String.raw`C:\Users\fulano\OneDrive - Grupo Serbom\TI\Copias\RateioAssociacao`,
    String.raw`\\servidor-ti\copias\rateio`,
    String.raw`C:\Users\fulano\AppData\Local\Templates`,
    String.raw`D:\TemporariosAntigos`,
  ]) {
    assert.equal(isTemporaryFolder(path, options), false, path);
  }
});
