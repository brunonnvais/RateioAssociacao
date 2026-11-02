// Entradas do mês de um rateio (E5: gerador e lixo), com as regras das entradas do G3 e do G1+G2: sem fila (a revisão é o
// fechamento, aprovado), só com o rateio do mês ABERTO ou EM CONFERÊNCIA, uma seção inteira por vez com a versão do mês,
// trilha na mesma transação e o campo exato do erro. Cada rateio descreve as seções: as que mudam campos do cabeçalho do
// mês (ex.: os valores do lixo) e a que troca a lista de linhas (ex.: as ocorrências do gerador).
import { ConcurrencyError, NotFoundError, ValidationError } from './errors.js';
import { isMonth, monthLabel } from './vigencia.js';

/**
 * @param {{ rateio: string, module: string, entityPrefix: string, store: object,
 *           competences: { assertWritable(month: string, rateio: string): Promise<object> },
 *           authorizer: object, audit: object, transaction?: Function, newId?: () => string,
 *           sections: Record<string, { label: string, rows?: boolean, parse(input: unknown, month: string): Promise<unknown>|unknown,
 *                                       current(entries: object): unknown, view(value: unknown): object|null,
 *                                       header?(value: unknown): object }>,
 *           shape(header: object|null, rows: object[]): object }} config
 *   shape: cabeçalho e linhas do repositório → as entradas do mês (sem a versão).
 */
export function createMonthEntriesService({
  rateio,
  module,
  entityPrefix,
  store,
  competences,
  authorizer,
  audit,
  transaction = (work) => work(),
  sections,
  shape,
}) {
  const assertMonth = (month) => {
    if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
  };

  const service = Object.freeze({
    /** O que foi lançado no mês e se quem pede pode lançar agora. */
    async get(identity, month) {
      await authorizer.ensure(identity, module, 'view');
      assertMonth(month);
      let writable = false;
      if (await authorizer.can(identity, module, 'edit')) {
        try {
          await competences.assertWritable(month, rateio);
          writable = true;
        } catch {
          writable = false;
        }
      }

      return { ...(await service.entriesAt(month)), canEdit: writable };
    },

    /** As entradas do mês para o cálculo e a foto (sem identidade: quem chama já autorizou). */
    async entriesAt(month) {
      assertMonth(month);
      const header = await store.getMonth(month);
      const rows = store.listRows ? await store.listRows(month) : [];
      return { month, version: header?.version ?? 0, ...shape(header, rows) };
    },

    /** Grava uma seção inteira do mês, com a versão lida. */
    async save(identity, month, section, input, version, correlationId) {
      await authorizer.ensure(identity, module, 'edit');
      assertMonth(month);
      if (!Object.hasOwn(sections, section)) throw new NotFoundError();
      if (!Number.isInteger(version) || version < 0) {
        throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
      }

      await competences.assertWritable(month, rateio);
      const definition = sections[section];
      const parsed = await definition.parse(input, month);
      const current = await service.entriesAt(month);
      if (current.version !== version) throw new ConcurrencyError();
      const before = definition.view(definition.current(current));
      const after = definition.view(parsed);
      if (JSON.stringify(before) === JSON.stringify(after)) return { unchanged: true };
      return transaction(async () => {
        await competences.assertWritable(month, rateio); // de novo na transação
        const header = await store.getMonth(month);
        if ((header?.version ?? 0) !== version) throw new ConcurrencyError();
        const fields = definition.rows ? {} : definition.header(parsed);
        await store.saveMonth({ ...(header ?? {}), ...fields, mes: month, version: version + 1 }, header ? version : null);
        if (definition.rows) await store.replaceRows(month, parsed);
        const frame = { Competência: monthLabel(month), Seção: definition.label };
        await audit.record({
          actorUserId: identity.userId,
          operation: before ? 'update' : 'create',
          entityType: `${entityPrefix}-${section}`,
          entityId: month,
          before: before ? { ...frame, ...before } : null,
          after: after ? { ...frame, ...after } : null,
          correlationId,
          context: { actorLogin: identity.login },
        });
        return { version: version + 1 };
      });
    },
  });
  return service;
}
