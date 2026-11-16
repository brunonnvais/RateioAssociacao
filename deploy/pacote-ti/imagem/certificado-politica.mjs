/* global process -- script Node avulso (.mjs) da imagem do pacote do TI */
// Política do certificado do proxy HTTPS (revisão técnica de 07/11/2026, 3.7). Na homologação, sem certificado do TI na pasta
// "certificado", o proxy gera um AUTOASSINADO (o navegador avisa até o TI instalar o da empresa ou distribuir o autoassinado
// como confiável por GPO). Em PRODUÇÃO (PULSO_ENV=production), o proxy NÃO sobe com autoassinado: exige o certificado da
// empresa (ou de uma CA interna) na pasta, e recusa um certificado autoassinado colocado lá.
import { X509Certificate } from 'node:crypto';

export const PRODUCTION = 'production';

/** O certificado em PEM é autoassinado (emissor = titular e assinado pela própria chave)? */
export function isSelfSigned(pem) {
  const certificate = new X509Certificate(pem);
  return certificate.issuer === certificate.subject && certificate.verify(certificate.publicKey);
}

/**
 * Decide o que o proxy usa. Devolve { use: 'own' | 'generate' } ou { refuse: mensagem } (o proxy espera 1 min e sai, sem laço).
 * @param {{ environment?: string, ownExists: boolean, ownCertPem?: string|Buffer|null }} input
 */
export function certificatePolicy({ environment = process.env.PULSO_ENV, ownExists, ownCertPem = null }) {
  const production = environment === PRODUCTION;
  if (!ownExists) {
    return production
      ? {
          refuse:
            'Produção sem o certificado da empresa: coloque cert.pem e key.pem (da empresa ou de uma CA interna) na pasta "certificado" e reinicie. O proxy não sobe com certificado autoassinado em produção.',
        }
      : { use: 'generate' };
  }

  if (production) {
    let selfSigned;
    try {
      selfSigned = isSelfSigned(ownCertPem);
    } catch {
      return { refuse: 'O cert.pem da pasta "certificado" não é um certificado válido (PEM). Confira o arquivo e reinicie.' };
    }

    if (selfSigned) {
      return {
        refuse:
          'O cert.pem da pasta "certificado" é autoassinado: em produção, use o certificado da empresa ou de uma CA interna e reinicie.',
      };
    }
  }

  return { use: 'own' };
}
