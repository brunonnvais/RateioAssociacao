// E9, item 5 (revisão técnica de 07/11/2026, 2.7): deploy/pacote-ti/backup/conferir-copia.ps1 avisa, de FORA do Docker, quando
// a pasta das cópias não tem nenhuma cópia com menos de 26 h (código de saída 1), quando a última tentativa falhou (1) e quando
// a pasta não existe (2). Roda o script de verdade no PowerShell do Windows, com uma pasta temporária e datas ajustadas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../deploy/pacote-ti/backup/conferir-copia.ps1', import.meta.url));
const windows = process.platform === 'win32';
const HOUR = 3600 * 1000;

function folder() {
  return mkdtempSync(join(tmpdir(), 'pulso-conferir-copia-'));
}

function copyAt(dir, hoursAgo, name = 'pulso_homolog-20261110-020000.sql.gz.enc') {
  const file = join(dir, name);
  writeFileSync(file, 'x');
  const when = new Date(Date.now() - hoursAgo * HOUR);
  utimesSync(file, when, when);
}

function check(args) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], {
    encoding: 'utf8',
  });
  return { code: result.status, out: (result.stdout ?? '') + (result.stderr ?? '') };
}

test('E9-COPIA-PS-000 o script é UTF-8 com BOM (o PowerShell 5.1 das estações lê os acentos certo)', () => {
  const bytes = readFileSync(script);
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
});

test('E9-COPIA-PS-001 cópia de 3 h → OK (0); de 27 h → ALERTA (1), com o nome e a idade da mais nova', { skip: !windows }, () => {
  const dir = folder();
  try {
    copyAt(dir, 3);
    let result = check(['-Pasta', dir]);
    assert.equal(result.code, 0, result.out);
    assert.match(
      result.out,
      /OK: cópia de segurança em dia \(a mais nova, pulso_homolog-20261110-020000\.sql\.gz\.enc, tem 3 h; limite 26 h\)/,
    );

    copyAt(dir, 27);
    result = check(['-Pasta', dir]);
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, /ALERTA: nenhuma cópia de segurança nas últimas 26 h \(a mais nova, .*, tem 27 h\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('E9-COPIA-PS-002 vale a mais nova; arquivo de outro nome não conta; pasta vazia → ALERTA (1)', { skip: !windows }, () => {
  const dir = folder();
  try {
    let result = check(['-Pasta', dir]);
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, /ALERTA: nenhuma cópia de segurança na pasta/);

    copyAt(dir, 0, 'pulso_homolog-20261113-020000.sql.gz.enc.parcial'); // cópia interrompida não é cópia
    copyAt(dir, 0, 'outro-arquivo.sql.gz.enc');
    copyAt(dir, 60, 'pulso_homolog-20261108-020000.sql.gz.enc');
    result = check(['-Pasta', dir]);
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, /tem 60 h/);

    copyAt(dir, 5, 'pulso_homolog-20261113-020000.sql.gz.enc');
    result = check(['-Pasta', dir]);
    assert.equal(result.code, 0, result.out);
    assert.match(result.out, /pulso_homolog-20261113-020000\.sql\.gz\.enc, tem 5 h/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  'E9-COPIA-PS-003 a última tentativa registrada no pulso-copia-status.txt falhou → ALERTA (1) mesmo com cópia recente',
  { skip: !windows },
  () => {
    const dir = folder();
    try {
      copyAt(dir, 8);
      const status = (result) =>
        ['situacao=FALHA', 'ultima_tentativa_em=2026-11-13T02:00:03-03:00', `ultima_tentativa_resultado=${result}`, ''].join('\n');
      writeFileSync(join(dir, 'pulso-copia-status.txt'), status('FALHA'));
      let result = check(['-Pasta', dir]);
      assert.equal(result.code, 1, result.out);
      assert.match(result.out, /ALERTA: a última tentativa de cópia falhou \(2026-11-13T02:00:03-03:00\)/);

      writeFileSync(join(dir, 'pulso-copia-status.txt'), status('OK'));
      result = check(['-Pasta', dir]);
      assert.equal(result.code, 0, result.out);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  'E9-COPIA-PS-004 pasta que não existe → ERRO (2); sem -Pasta, lê PULSO_BACKUP_PASTA e PULSO_BACKUP_ALERTA_HORAS do .env',
  { skip: !windows },
  () => {
    const dir = folder();
    try {
      let result = check(['-Pasta', join(dir, 'nao-existe')]);
      assert.equal(result.code, 2, result.out);
      assert.match(result.out, /ERRO: a pasta das cópias não foi encontrada/);

      const copies = join(dir, 'copias');
      const env = join(dir, '.env');
      mkdirSync(copies);
      copyAt(copies, 30);
      writeFileSync(env, `PULSO_ENDERECO=https://exemplo:8543\nPULSO_BACKUP_PASTA=${copies}\nPULSO_BACKUP_ALERTA_HORAS=48\n`);
      result = check(['-ArquivoEnv', env]);
      assert.equal(result.code, 0, result.out);
      assert.match(result.out, /tem 30 h; limite 48 h/);

      writeFileSync(env, `PULSO_BACKUP_PASTA="${copies}"\n`); // aspas e limite padrão (26 h)
      result = check(['-ArquivoEnv', env]);
      assert.equal(result.code, 1, result.out);

      writeFileSync(env, 'PULSO_ENDERECO=https://exemplo:8543\n');
      result = check(['-ArquivoEnv', env]);
      assert.equal(result.code, 2, result.out);
      assert.match(result.out, /ERRO: pasta das cópias não informada/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
