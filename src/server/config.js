// Configuração por ambiente, só por variáveis de ambiente (nenhum segredo no repositório). Base: PeopleFlow v21.
import { assertDatabaseMatchesEnvironment } from './db-guard.js';

const ENVIRONMENTS = new Set(['development', 'test', 'homologacao', 'production']);
/** Versão em uso (a tag aprovada), mostrada na faixa da homologação. Só caracteres de nome de tag. */
const VERSION = /^[A-Za-z0-9._/-]{1,80}$/;

/**
 * Lê e valida a configuração. Falha cedo, sem expor valores secretos na mensagem.
 * @param {Record<string, string | undefined>} env
 */
export function loadConfig(env = process.env) {
  // [DECISÃO TÉCNICA DE SEGURANÇA] PULSO_ENV é obrigatório, sem padrão: um servidor implantado sem a variável não pode cair em
  // "development". Falha fechada.
  const environment = env.PULSO_ENV;
  if (!ENVIRONMENTS.has(environment)) {
    throw new Error(`PULSO_ENV ausente ou inválido: use development, test, homologacao ou production.`);
  }

  const port = parsePort(env.PULSO_HTTP_PORT ?? '5190', 'PULSO_HTTP_PORT');
  // Endereço em que o servidor escuta. Padrão: só a própria máquina. No pacote Docker do TI é 0.0.0.0 DENTRO da rede interna
  // do Docker (a porta do app não é publicada; só o proxy HTTPS fica visível). Só IPv4 literal.
  const bindHost = env.PULSO_BIND_HOST ?? '127.0.0.1';
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(bindHost)) throw new Error('PULSO_BIND_HOST deve ser um endereço IPv4 (ex.: 127.0.0.1).');
  const database = Object.freeze({
    host: env.PULSO_DB_HOST ?? '127.0.0.1',
    port: parsePort(env.PULSO_DB_PORT ?? '3320', 'PULSO_DB_PORT'),
    name: env.PULSO_DB_NAME ?? '',
    user: env.PULSO_DB_USER ?? '',
    // A senha nunca tem valor padrão nem aparece em mensagens de erro ou logs.
    password: env.PULSO_DB_PASSWORD ?? '',
  });

  assertDatabaseMatchesEnvironment(environment, database.name);

  // Segredo de assinatura do JWT só por variável de ambiente. Opcional aqui (ferramentas como db:migrate não precisam dele);
  // o servidor exige (index.js). Nunca aparece em mensagem de erro.
  const jwtSecret = env.PULSO_JWT_SECRET ?? null;
  if (jwtSecret !== null && jwtSecret.length < 32) {
    throw new Error('PULSO_JWT_SECRET deve ter pelo menos 32 caracteres.');
  }

  // Origem pública (ex.: https://pulso.exemplo): com ela, a proteção CSRF compara a origem completa.
  const publicOrigin = env.PULSO_PUBLIC_ORIGIN ? parseOrigin(env.PULSO_PUBLIC_ORIGIN) : null;
  // Homologação e produção rodam atrás do proxy HTTPS — o endereço público é obrigatório e precisa ser https (a proteção de
  // origem compara com ele, não com o cabeçalho Host; revisão da E0, B5).
  if ((environment === 'homologacao' || environment === 'production') && !publicOrigin?.startsWith('https://')) {
    throw new Error(
      `${environment === 'production' ? 'Produção' : 'Homologação'} exige PULSO_PUBLIC_ORIGIN com https:// (o endereço do proxy na rede interna).`,
    );
  }

  const version = env.PULSO_VERSION && VERSION.test(env.PULSO_VERSION) ? env.PULSO_VERSION : null;
  // De quem aceitar X-Forwarded-For (IP real do cliente atrás do proxy). Padrão: só do próprio servidor (loopback).
  const trustProxy = env.PULSO_TRUST_PROXY || 'loopback';

  // E9 (revisão técnica de 07/11/2026, 2.5): falhas de login vindas de um mesmo IP (qualquer usuário) antes de começar a
  // espera progressiva. 0 = limite por IP desligado — para quando o IP que chega não identifica a pessoa (ex.: Docker Desktop
  // no Windows, em que todos chegam com o mesmo endereço). O limite por usuário continua valendo sempre.
  const loginLimitPerIp = parseLoginLimitPerIp(env.PULSO_LOGIN_LIMITE_POR_IP);
  const auth = Object.freeze({ jwtSecret, sessionMinutes: 30, maxSessionHours: 10, publicOrigin, loginLimitPerIp });
  // Opcional: outro logo para o cabeçalho dos PDFs (padrão: src/server/assets/logo-documentos.png).
  const documentLogo = env.PULSO_LOGO_DOCUMENTOS || null;
  const selfApproval = parseSelfApproval(env.PULSO_HOMOLOG_AUTOAPROVACAO, environment);
  return Object.freeze({ environment, port, bindHost, database, auth, trustProxy, version, documentLogo, selfApproval });
}

/**
 * E9.4.1 (DA-83): autoaprovação da homologação — com "1", quem fez o pedido pode aprová-lo. Vazio ou "0" = desligada.
 * [DECISÃO TÉCNICA DE SEGURANÇA] Em produção o servidor RECUSA subir com ela ligada (falha fechada): lá quem pede não aprova
 * (K06, DA-41). Fora da produção vale na homologação e no computador do TI (development e test, para os testes).
 */
function parseSelfApproval(value, environment) {
  const text = (value ?? '').trim();
  if (text === '' || text === '0') return false;
  if (text !== '1') throw new Error('PULSO_HOMOLOG_AUTOAPROVACAO inválida: use 1 (ligada) ou 0 (desligada).');
  if (environment === 'production') {
    throw new Error(
      'PULSO_HOMOLOG_AUTOAPROVACAO=1 não é aceita em produção: apague a linha ou use 0. Em produção, quem pede não aprova (DA-41).',
    );
  }

  return true;
}

function parseOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('PULSO_PUBLIC_ORIGIN inválida (ex.: https://pulso.exemplo).');
  }

  if (url.origin !== value.replace(/\/$/, '')) {
    throw new Error('PULSO_PUBLIC_ORIGIN deve ser só esquema, host e porta (sem caminho).');
  }

  return url.origin;
}

/** Padrão 30 (o valor de antes da E9); 0 desliga; inteiro de 0 a 10000. */
function parseLoginLimitPerIp(value) {
  if (value === undefined || value.trim() === '') return 30;
  const limit = Number(value.trim());
  if (!Number.isInteger(limit) || limit < 0 || limit > 10_000) {
    throw new Error('PULSO_LOGIN_LIMITE_POR_IP inválido: use um número inteiro de 0 (desligado) a 10000 (padrão 30).');
  }

  return limit;
}

function parsePort(value, name) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} inválida.`);
  }

  return port;
}
