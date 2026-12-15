/* global process, console, Buffer, URL -- script Node avulso (.mjs) da estação */
// Pulso: o resumo (sha256) da pasta deploy/servidor, para o primeira-vez.sh conferir no CT105 que os scripts que vão rodar
// como root são os mesmos que saíram da estação (revisão independente de 14/12/2026, M3: /tmp/pulso-servidor é do deploy,
// e quem tem a chave dele poderia trocar um script antes da rodada com sudo).
//
//   node deploy/servidor/resumo-scripts.mjs        → o resumo da pasta, o sha256 do primeira-vez.sh e a linha pronta
//                                                    para o Bruno rodar no PowerShell dele (com a senha do deploy)
//
// A conta é a mesma do servidor: para cada arquivo comum da pasta, em ordem de nome (bytes), a linha "<sha256>  <nome>\n"
// do sha256sum; o resumo é o sha256 dessas linhas juntas. Conta os bytes como estão no disco, os mesmos que o scp leva.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** @param {string} pasta */
export function resumoDaPasta(pasta) {
  const nomes = readdirSync(pasta)
    .filter((nome) => lstatSync(`${pasta}/${nome}`).isFile())
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const linhas = nomes.map((nome) => `${sha256(readFileSync(`${pasta}/${nome}`))}  ${nome}\n`).join('');
  return sha256(linhas);
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const pasta = fileURLToPath(new URL('.', import.meta.url));
  const resumo = resumoDaPasta(pasta);
  const script = sha256(readFileSync(`${pasta}/primeira-vez.sh`));
  console.log(`Resumo da pasta deploy/servidor: ${resumo}`);
  console.log(`sha256 do primeira-vez.sh:      ${script}`);
  console.log('Linha para o PowerShell (depois do scp -r deploy/servidor pulso-hmg:/tmp/pulso-servidor):');
  console.log(
    `ssh -t pulso-hmg "sudo sh -c 'install -m 0700 -D /tmp/pulso-servidor/primeira-vez.sh /root/pulso-primeira-vez.sh && echo SHA256 \\(/root/pulso-primeira-vez.sh\\) = ${script} | sha256sum -c --quiet && bash /root/pulso-primeira-vez.sh ${resumo}'"`,
  );
}
