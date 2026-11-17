// E9.0.1 (Bruno, 17/11/2026): grava as credenciais dos usuários de QA do localhost em .qa/credenciais-qa.txt.
// SÓ desenvolvimento. O arquivo fica FORA do Git: se a pasta não estiver no .gitignore (git check-ignore), nada é gravado.
// A senha nunca vai para a tela nem para o log.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

export const QA_CREDENTIALS_FILE = join('.qa', 'credenciais-qa.txt');

/** Texto do arquivo: uma linha por usuário (perfil, login, senha). */
export function qaCredentialsText({ users, password, url, version, now }) {
  const lines = [
    '# Pulso, QA no localhost (SÓ desenvolvimento, dados fictícios). NÃO copie para o Git, chat, e-mail ou documentos.',
    `# Gerado pelo npm run db:seed:dev em ${now.toISOString()}; versão ${version}; ${url}`,
    '# perfil | login | senha',
    ...users.map((user, index) => {
      const sameProfileBefore = users.slice(0, index).filter((other) => other.profile === user.profile).length;
      const label = sameProfileBefore === 0 ? user.profile : `${user.profile}${sameProfileBefore + 1}`;
      return `${label} | ${user.login} | ${password}`;
    }),
  ];
  return `${lines.join('\n')}\n`;
}

/** Confere que o arquivo está ignorado pelo Git antes de gravar; devolve o caminho gravado. */
export function writeQaCredentials({ root, users, password, url, version, now = new Date(), isIgnored = gitIgnores }) {
  const file = join(root, QA_CREDENTIALS_FILE);
  if (!isIgnored(root, relative(root, file))) {
    throw new Error(`${QA_CREDENTIALS_FILE} não está no .gitignore: credenciais NÃO gravadas.`);
  }

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, qaCredentialsText({ users, password, url, version, now }), { mode: 0o600 });
  return file;
}

/**
 * E9.0.1 (Bruno, 17/11/2026): em desenvolvimento, o arquivo da senha do --recuperar só pode ficar DENTRO de .qa/ e ignorado
 * pelo Git (achado do QA: no Bash, ".qa\arquivo" virou ".qaarquivo" na raiz do repositório). Devolve o caminho absoluto.
 */
export function assertDevRecoveryFile({ root, file, isIgnored = gitIgnores }) {
  const target = resolve(root, file);
  const inside = relative(join(root, '.qa'), target);
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
    throw new Error(
      `Em desenvolvimento, o arquivo da senha precisa ficar dentro de .qa/ (recebido "${file}"). Use barra normal: .qa/nome.txt`,
    );
  }

  if (!isIgnored(root, relative(root, target))) {
    throw new Error(`${relative(root, target)} não está no .gitignore: nada foi recuperado.`);
  }

  return target;
}

function gitIgnores(root, path) {
  try {
    execFileSync('git', ['check-ignore', '-q', path.replaceAll('\\', '/')], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
