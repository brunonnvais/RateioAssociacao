// F37 — Histórico de UM registro (colaborador, perfil, ...), só LEITURA da trilha append-only. Genérico: cada tipo de
// registro informa a permissão de ver o registro, como saber se ele existe e como apresentar cada entrada (lição B15).
// Regras comuns: ver exige a permissão do registro E "auditoria × ver" (P-40 provisória: ADMIN e DP); sensíveis mascarados
// sem "valores sensíveis da auditoria × ver" (P-48); quem alterou = login gravado no momento (nunca um id); 20 por página.
import { NotFoundError, ValidationError } from '../shared/errors.js';
import { projectAuditEntry } from './audit-trail.js';

export const HISTORY_PAGE_SIZE = 20;
const MAX_PAGE = 10_000;
const DATE_TIME = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Data e hora no fuso America/Sao_Paulo: dd/mm/aaaa hh:mm. */
export function formatDateTime(iso) {
  const parts = Object.fromEntries(DATE_TIME.formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** Campos comuns de um item do histórico (o tipo de registro acrescenta operação e mudanças). */
export function historyItemBase(entry, who) {
  return {
    quando: formatDateTime(entry.occurredAt),
    quandoIso: entry.occurredAt,
    quem: who,
    // Sem referência de aprovação nem exceção registrada: gravada sem passar pela fila.
    aplicadaDireto: !entry.context?.approvalRef && !entry.context?.exception,
    // 1.1-A8 (U-1): exceção explícita à dupla checagem (ex.: reenvio do e-mail de acesso), não "aplicada direto"
    ...(entry.context?.exception ? { excecaoDuplaChecagem: entry.context.exception } : {}),
    // QA da E0: gravada pela semente ou pelo comando inicial (perfis oficiais, primeiros administradores), antes de existir
    // quem aprove — não é 'aplicada direto' por falta da fila.
    cargaDoSistema: entry.context?.origin === 'seed' || entry.context?.origin === 'bootstrap',
    // b1 (D51): quem aprovou o pedido — o login gravado no momento da aprovação (quem gerou é o "quem").
    aprovadoPor: entry.context?.approvedBy ?? null,
    // b4 (R2 do F40): gravado pela carga inicial — o histórico mostra "Carga inicial · arquivo X".
    cargaInicial:
      entry.context?.origin === 'initial-load'
        ? { arquivo: entry.context.fileName ?? null, origem: entry.context.dataOrigin ?? null } // b8: origem do arquivo
        : null,
  };
}

/**
 * @param {{ audit: { listPage(filter: object): Promise<{ total: number, entries: object[] }> }, authorizer: object,
 *           currentLoginOf: (userId: string) => Promise<string|null>, entityType: string,
 *           viewPermission: { module: string, action: string }, exists: (id: string) => Promise<boolean>,
 *           present: (entry: object, who: string, viewer: object) => object,
 *           viewerContext?: (identity: object, id: string) => Promise<object>,
 *           allowWithoutAudit?: (identity: object) => Promise<boolean>,
 *           canSeeSensitive?: (identity: object, id: string) => Promise<boolean> }} deps
 *   currentLoginOf: só para entradas antigas, gravadas antes do login no contexto (mostra "(login atual)").
 *   viewerContext: o que esta identidade pode ver na apresentação (ex.: CPF sem máscara), calculado uma vez por página.
 *   allowWithoutAudit: quem pode ver o histórico SEM "Auditoria × ver" (1.1-B, P-125: quem mantém os cadastros do RH).
 *   canSeeSensitive: quem vê os campos sensíveis sem máscara (padrão: "valores sensíveis da auditoria × ver", P-48; 1.1-F8:
 *     o salário do cargo, para quem tem "Salário × ver").
 */
export function createEntityHistoryService({
  audit,
  authorizer,
  currentLoginOf,
  entityType,
  viewPermission,
  exists,
  present,
  viewerContext = async () => ({}),
  allowWithoutAudit = async () => false,
  canSeeSensitive: sensitiveViewer = null,
}) {
  async function who(entry, cache) {
    if (entry.context?.actorLogin) return entry.context.actorLogin;
    if (!cache.has(entry.actorUserId)) cache.set(entry.actorUserId, await currentLoginOf(entry.actorUserId));
    const current = cache.get(entry.actorUserId);
    return current ? `${current} (login atual)` : 'usuário não identificado';
  }

  return Object.freeze({
    /** @returns {Promise<{ itens: object[], total: number, temMais: boolean, pagina: number }>} */
    async history(identity, id, page = 1) {
      // Permissões primeiro (403 igual para qualquer falta); "não encontrado" só para quem pode ver.
      await authorizer.ensure(identity, viewPermission.module, viewPermission.action);
      if (!(await allowWithoutAudit(identity))) await authorizer.ensure(identity, 'audit', 'view');
      if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
        throw new ValidationError('invalid-page', 'Página inválida.', { field: 'pagina' });
      }

      if (typeof id !== 'string' || !(await exists(id))) {
        throw new NotFoundError();
      }

      const canSeeSensitive = sensitiveViewer
        ? await sensitiveViewer(identity, id)
        : await authorizer.can(identity, 'audit-sensitive', 'view');
      const offset = (page - 1) * HISTORY_PAGE_SIZE;
      const { total, entries } = await audit.listPage({ entityType, entityId: id, offset, limit: HISTORY_PAGE_SIZE });
      const cache = new Map();
      const viewer = await viewerContext(identity, id);
      const itens = [];
      for (const entry of entries) {
        // O registro sem máscara vai junto só para saber O QUE mudou (dois valores mascarados parecem iguais); a tela mostra o
        // projetado.
        itens.push(present(projectAuditEntry(entry, { canSeeSensitive }), await who(entry, cache), viewer, entry));
      }

      return { itens, total, temMais: offset + entries.length < total, pagina: page };
    },
  });
}
