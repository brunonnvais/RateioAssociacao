// F37 — Projeção de leitura da trilha. Única forma de expor a trilha a alguém:
// - ver a trilha exige "auditoria × ver" (F35);
// - ver os valores SENSÍVEIS (antes/depois classificados como sensíveis) exige também "valores sensíveis da auditoria × ver";
//   sem isso, esses campos chegam mascarados. Quem recebe cada permissão está em aberto (P-40, P-48): nenhum perfil inicial as tem.
import { projectAuditEntry } from './audit-trail.js';

/** @param {{ audit: { list(filter?: object): Promise<object[]> }, authorizer: object }} deps */
export function createAuditQueryService({ audit, authorizer }) {
  return Object.freeze({
    async list(identity, filter = {}) {
      await authorizer.ensure(identity, 'audit', 'view');
      const canSeeSensitive = await authorizer.can(identity, 'audit-sensitive', 'view');
      return (await audit.list(filter)).map((entry) => projectAuditEntry(entry, { canSeeSensitive }));
    },
  });
}
