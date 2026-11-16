// [DECISÃO TÉCNICA] Invólucro do servidor do E2E (E9, aprovado pelo Bruno em 16/11/2026): só infraestrutura de teste.
// Motivo: o servidor do E2E morreu sem mensagem em 13/11 e 16/11 (ver docs/planos/e9-revisao-tecnica.md, "Instabilidade
// do E2E"). O Playwright sobe este arquivo em vez de src/server/index.js; ele sobe o servidor sem mudar nada nele e grava
// em logs/e2e/ (fora do Git): início e fim, PIDs, a saída do servidor e o código de saída ou sinal com que ele terminou.
// - "servidor terminou: code=… signal=…" = o servidor caiu sozinho ou foi derrubado só ele (o código diz como);
// - "encerramento normal" (gravado pelo global-teardown) antes do fim = o Playwright encerrou ao terminar os testes;
// - nenhuma das duas linhas = o invólucro inteiro foi derrubado de fora.
// Não grava variável de ambiente (tem a senha do usuário de teste do MySQL); o servidor roda com PULSO_LOG_LEVEL=warn e o
// logger já não registra dado pessoal, senha, token ou e-mail. Guarda as 10 últimas execuções; cada arquivo tem teto.
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { logDirectory, logFileName, MAX_BYTES, pruneOldRuns } from './servidor-e2e-log.js';

function main() {
  const entry = process.argv[2] || 'src/server/index.js';
  const directory = logDirectory();
  mkdirSync(directory, { recursive: true });
  pruneOldRuns(directory);
  const file = process.env.PULSO_E2E_LOG_FILE ? resolve(process.env.PULSO_E2E_LOG_FILE) : join(directory, logFileName());
  const fd = openSync(file, 'a');
  let written = 0;
  let truncated = false;
  const line = (text) => writeSync(fd, `${new Date().toISOString()} [invólucro] ${text}\n`);
  const output = (chunk) => {
    if (truncated) return;
    if (written + chunk.length > MAX_BYTES) {
      truncated = true;
      line(`saída do servidor passou de ${MAX_BYTES} bytes: o resto não é gravado`);
      return;
    }
    written += chunk.length;
    writeSync(fd, chunk);
  };

  line(`início: invólucro pid ${process.pid}, node ${process.version}, entrada ${entry}`);
  const child = spawn(process.execPath, [entry], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  line(`servidor pid ${child.pid}`);
  child.stdout.on('data', output);
  child.stderr.on('data', (chunk) => {
    output(chunk);
    process.stderr.write(chunk); // o Playwright continua mostrando os erros do servidor
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
    process.on(signal, () => {
      line(`invólucro recebeu ${signal}; repassando ao servidor`);
      child.kill(signal);
    });
  }
  child.on('error', (error) => {
    line(`falha ao iniciar o servidor: ${error.code ?? error.message}`);
    line('fim');
    closeSync(fd);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    line(`servidor terminou: code=${code} signal=${signal}`);
    line('fim');
    closeSync(fd);
    process.exit(code ?? 1);
  });
}

main();
