// E8.3 e E9 (item 5): o agendador da cópia de segurança e o status/alerta de cópia atrasada (tests/pacote/agendador-copia.sh,
// que chama alerta-copia.sh), rodando o script do pacote (deploy/pacote-ti/backup) na MESMA imagem do MySQL do serviço
// copia-seguranca, sem rede. O "npm run pacote:testar" roda o mesmo teste sobre o pacote montado; aqui ele entra no CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const backup = fileURLToPath(new URL('../../deploy/pacote-ti/backup', import.meta.url));
const tests = fileURLToPath(new URL('../pacote', import.meta.url));

test('E9-COPIA-IT-001 agendador (uma cópia por noite) e status da cópia (OK, ATRASADA > 26 h, SEM_COPIA, FALHA) na imagem do pacote', () => {
  const compose = readFileSync(`${root}deploy/pacote-ti/docker-compose.homolog.yml`, 'utf8');
  const image = /\n {2}copia-seguranca:\s*\n\s+image: (\S+)/.exec(compose)?.[1];
  assert.ok(image, 'o compose do pacote não tem a imagem do serviço copia-seguranca');
  const result = spawnSync(
    'docker',
    [
      ...['run', '--rm', '--user', '0', '--network', 'none'],
      ...['-v', `${backup}:/backup:ro`, '-v', `${tests}:/teste:ro`],
      ...['--entrypoint', 'bash', image, '/teste/agendador-copia.sh'],
    ],
    { encoding: 'utf8', timeout: 300_000 },
  );
  assert.equal(result.error, undefined, `o docker não rodou: ${result.error?.message}`);
  const out = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  assert.equal(result.status, 0, out);
  assert.doesNotMatch(out, /FALHOU/, out);
  // as cenas que importam para o item 5 passaram de fato (e não foram puladas)
  for (const scene of [
    'acordando a cada hora para o status',
    'alerta: cópia de 26 h e 1 s (situacao=ATRASADA)',
    'alerta: 10/11: estação desligada às 02:00 → ATRASADA ao voltar (10:00)',
    'alerta: pasta sem gravação: aviso no log e o agendador segue',
  ]) {
    assert.ok(out.includes(`AGENDADOR ✔ ${scene}`), `faltou a cena: ${scene}\n${out}`);
  }
});
