// Sessão do login próprio (F-03): JWT HS256 com validade curta, renovado com o uso (deslizante), e com:
// - duração máxima absoluta desde o login (claim "at"): renovar não prolonga a sessão para sempre;
// - versão de sessão do usuário (claim "sv"), conferida no banco a cada requisição: "Sair" (e, no futuro, troca de
//   senha) incrementa a versão e invalida todos os tokens anteriores, inclusive um token copiado.
// O token só carrega a identidade (sub = userId): perfis e permissões vêm do banco a cada requisição (F35).
// Biblioteca: jsonwebtoken — [ASSUNÇÃO TÉCNICA TEMPORÁRIA] (a casa usa JWT; a biblioteca não foi informada).
import jwt from 'jsonwebtoken';

const ALGORITHM = 'HS256';
const ISSUER = 'rateio-associacao';

/**
 * @param {{ secret: string, sessionMinutes: number, maxSessionHours: number, clock?: () => Date }} options
 */
export function createJwtSessions({ secret, sessionMinutes, maxSessionHours, clock = () => new Date() }) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('Segredo de sessão ausente ou curto demais.');
  }

  const ttlSeconds = sessionMinutes * 60;
  const maxSeconds = maxSessionHours * 3600;
  const nowSeconds = () => Math.floor(clock().getTime() / 1000);

  return Object.freeze({
    ttlSeconds,

    /** @param {{ userId: string, sessionVersion: number, authTime?: number }} session authTime: instante do login (renovação o preserva) */
    issue({ userId, sessionVersion, authTime }) {
      const iat = nowSeconds();
      const at = authTime ?? iat;
      // A validade nunca passa do limite absoluto desde o login.
      const exp = Math.min(iat + ttlSeconds, at + maxSeconds);
      // iat e exp vêm do relógio injetado (o jsonwebtoken preserva o iat informado; noTimestamp o apagaria).
      return jwt.sign({ sub: userId, sv: sessionVersion, at, iat, exp }, secret, { algorithm: ALGORITHM, issuer: ISSUER });
    },

    /** Sessão do token válido; null para ausente, adulterado, expirado, além do limite absoluto, outro emissor ou algoritmo. */
    verify(token) {
      if (typeof token !== 'string' || token === '') {
        return null;
      }

      try {
        const payload = jwt.verify(token, secret, { algorithms: [ALGORITHM], issuer: ISSUER, clockTimestamp: nowSeconds() });
        const valid =
          typeof payload.sub === 'string' &&
          payload.sub !== '' &&
          Number.isInteger(payload.sv) &&
          Number.isInteger(payload.at) &&
          nowSeconds() - payload.at <= maxSeconds;
        return valid ? { userId: payload.sub, sessionVersion: payload.sv, authTime: payload.at, issuedAt: payload.iat } : null;
      } catch {
        return null;
      }
    },

    /** Renova quando já passou metade da validade (sessão deslizante sem reemitir a cada requisição). */
    shouldRenew(session) {
      return nowSeconds() - session.issuedAt >= ttlSeconds / 2;
    },
  });
}
