/* global process, console, URL, setTimeout -- script Node avulso (.mjs) da imagem do pacote do TI */
// HTTPS da homologação na porta 8543 (a única publicada). Certificado do TI em certificado/cert.pem e key.pem; sem
// eles, gera um AUTOASSINADO para o endereço do .env (o navegador avisa até o TI instalar um certificado da empresa) e o gera
// de novo se o endereço mudar. Encaminha ao app na rede interna do Docker, com o IP do cliente (X-Forwarded-For) e o esquema.
// Revisão técnica de 07/11/2026 (3.7): em produção (PULSO_ENV=production) não sobe com autoassinado (certificado-politica.mjs).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { isIP } from 'node:net';
import { createServer } from 'node:https';
import { request } from 'node:http';
import { certificatePolicy } from './certificado-politica.mjs';

const OWN = { cert: '/certificado/cert.pem', key: '/certificado/key.pem' };
const GENERATED = { cert: '/certificado-gerado/cert.pem', key: '/certificado-gerado/key.pem', host: '/certificado-gerado/endereco.txt' };
const host = new URL(process.env.PULSO_PUBLIC_ORIGIN ?? 'https://localhost:8543').hostname.replace(/^\[|\]$/g, '');

const ownExists = existsSync(OWN.cert) && existsSync(OWN.key);
let decision;
try {
  decision = certificatePolicy({ ownExists, ownCertPem: ownExists ? readFileSync(OWN.cert) : null });
} catch (error) {
  decision = { refuse: `Não foi possível ler o certificado em "certificado" (${error.code}). Confira cert.pem e key.pem e reinicie.` };
}

if (decision.refuse) {
  console.error(decision.refuse);
  setTimeout(() => process.exit(1), 60_000); // espera 1 min antes de sair (o Docker tenta de novo), sem laço apressado
  await new Promise(() => {});
}

let files = OWN;
if (decision.use === 'generate') {
  files = GENERATED;
  const previous = existsSync(GENERATED.host) ? readFileSync(GENERATED.host, 'utf8').trim() : null;
  if (!existsSync(GENERATED.cert) || previous !== host) {
    // endereço por nome (DNS) ou por IP; "localhost" e 127.0.0.1 também, para conferir na própria máquina
    const names = [...new Set([host, 'localhost', '127.0.0.1'])].map((name) => (isIP(name) ? `IP:${name}` : `DNS:${name}`)).join(',');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '825',
        '-subj',
        `/CN=${host}`,
        '-addext',
        `subjectAltName=${names}`,
      ].concat(['-keyout', GENERATED.key, '-out', GENERATED.cert]),
      { stdio: 'ignore' },
    );
    writeFileSync(GENERATED.host, host);
    console.log(`Certificado autoassinado gerado para ${host} (sem certificado do TI na pasta "certificado").`);
  }
}

// Lê o certificado ainda como root (a chave da empresa costuma vir só para o dono: 0600) e só então passa ao usuário comum
// "node", antes de aceitar conexões. Arquivo ilegível: mensagem clara, sem reiniciar em laço.
let tls;
try {
  tls = { cert: readFileSync(files.cert), key: readFileSync(files.key), minVersion: 'TLSv1.2' };
} catch (error) {
  console.error(`Não foi possível ler o certificado em "certificado" (${error.code}). Confira cert.pem e key.pem e reinicie.`);
  setTimeout(() => process.exit(1), 60_000); // espera 1 min antes de sair (o Docker tenta de novo), sem laço apressado
  await new Promise(() => {});
}

if (process.getuid?.() === 0) {
  process.initgroups('node', 'node');
  process.setgid('node');
  process.setuid('node');
}

const server = createServer(tls, (incoming, outgoing) => {
  const upstream = request(
    {
      host: 'app',
      port: 5190,
      method: incoming.method,
      path: incoming.url,
      headers: { ...incoming.headers, 'x-forwarded-for': incoming.socket.remoteAddress, 'x-forwarded-proto': 'https' },
    },
    (response) => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
      response.on('error', () => outgoing.destroy());
    },
  );
  upstream.on('error', () => {
    // o app caiu no meio da resposta (ex.: reinício): fecha só esta conexão; antes de responder, avisa
    if (outgoing.headersSent) {
      outgoing.destroy();
      return;
    }

    outgoing.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    outgoing.end('Pulso: o sistema está subindo ou fora do ar. Tente de novo em instantes.');
  });
  incoming.on('error', () => upstream.destroy());
  outgoing.on('error', () => upstream.destroy());
  incoming.pipe(upstream);
});
server.on('clientError', (_error, socket) => socket.destroy());

server.listen(8543, '0.0.0.0', () =>
  console.log(`HTTPS em https://${host}:8543 (${files === OWN ? 'certificado do TI' : 'autoassinado'})`),
);
