import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { documentTitle, resolveRoute } from '../../src/web/js/routes.js';
import { scanText } from '../../scripts/secret-scan.js';

test('rotas resolvem pela URL; desconhecida vira "não encontrado" sem repetir o caminho no título', () => {
  assert.equal(resolveRoute('/').page, 'home');
  assert.equal(resolveRoute('/aprovacoes/').page, 'approvals');
  assert.equal(resolveRoute('/aprovacoes/minhas').page, 'approvalsMine');
  // O item de menu depende da permissão de ver; a proteção real é sempre no servidor.
  assert.equal(resolveRoute('/perfis').permission, 'access-profiles:view');
  assert.equal(resolveRoute('/usuarios').permission, 'users:view');
  assert.equal(resolveRoute('/perfis/novo').page, 'profileNew');
  assert.equal(resolveRoute('/usuarios/novo').page, 'userNew');
  // Detalhe com o id na URL; o título da aba nunca repete o id.
  const detail = resolveRoute('/usuarios/abc-123');
  assert.deepEqual([detail.page, detail.params.id, documentTitle(detail)], ['userDetail', 'abc-123', 'Usuário · Rateio da Associação']);
  assert.equal(resolveRoute('/perfis/abc-123').page, 'profileDetail');
  assert.equal(resolveRoute('/aprovacoes/abc-123').page, 'approvalDetail');
  assert.equal(resolveRoute('/login').public, true);
  assert.equal(resolveRoute('/trocar-senha').page, 'changePassword');
  const unknown = resolveRoute('/usuarios/123/inexistente');
  assert.equal(unknown.page, 'notFound');
  assert.equal(documentTitle(unknown), 'Página não encontrada · Rateio da Associação');
  assert.ok(!documentTitle(unknown).includes('123'));
  assert.equal(resolveRoute('/usuarios/a.b').page, 'notFound'); // id com caractere fora do padrão
  // Telas que não existem no Rateio (removidas do PeopleFlow): colaboradores, esqueci a senha.
  for (const path of ['/colaboradores', '/esqueci-a-senha', '/redefinir-senha', '/sobre']) {
    assert.equal(resolveRoute(path).page, 'notFound', path);
  }

  // E1: "/grupos" são os grupos de CLIENTES (G1, G2, G3…), nunca o nome antigo dos perfis no PeopleFlow.
  assert.equal(resolveRoute('/grupos').page, 'groups');
  assert.equal(resolveRoute('/grupos').permission, 'clients:view');
  assert.deepEqual(resolveRoute('/parametros/g3.vestiario').params, { chave: 'g3.vestiario' });
  assert.deepEqual(resolveRoute('/competencias/2026-09').params, { mes: '2026-09' });
  assert.equal(resolveRoute('/competencias/2026-9').page, 'notFound');
  assert.equal(resolveRoute('/clientes/abc-123/editar').page, 'clientEdit');
});

// Os exemplos fictícios são montados em tempo de execução para não existirem literalmente no repositório.
const join = (...parts) => parts.join('');

test('varredura de segredos detecta padrões perigosos fictícios', () => {
  assert.deepEqual(scanText(join('Server=x;', 'Pwd', '=abc12345;')), ['senha em connection string']);
  assert.ok(scanText(join('pass', 'word = "', 'valorFicticio1', '"')).includes('senha atribuída'));
  assert.ok(scanText(join('sec', 'ret: "', 'valorFicticio2', '"')).includes('senha atribuída'));
  assert.ok(scanText(join('-----BEGIN RSA ', 'PRIVATE KEY-----')).includes('chave privada'));
  assert.ok(scanText(join('AK', 'IA', 'FICTICIO00000000')).includes('chave AWS'));
  assert.ok(scanText(join('gh', 'p_', 'x'.repeat(36))).includes('token GitHub'));
});

test('varredura de segredos não acusa arquivo normal nem placeholder vazio', () => {
  assert.deepEqual(scanText('export function soma(a, b) {\n  return a + b;\n}\n'), []);
  assert.deepEqual(scanText('RA_DB_PASSWORD=\nsenha do usuário fictício'), []);
});

test('varredura do próprio repositório está limpa', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const output = execFileSync(process.execPath, ['scripts/secret-scan.js'], { cwd: root, encoding: 'utf8' });
  assert.match(output, /nenhum achado/);
});
