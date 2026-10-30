// Entradas do mês do G3 (docs/planos/e2-energia-g3.md, seção 4): espelho da fatura ENEL, custos por categoria, leituras dos
// relógios, consumos e CM % da planilha por cliente, câmaras (o kWh entra no ajuste AC do modo "regra") e os campos do mês
// (base AJ9 digitada, DA-09; fonte do CM %, DA-11; kWh do VUC; manutenção designada, DA-06).
// Lançar não vai para a fila (a revisão é o fechamento, que é aprovado), mas só com o G3 do mês ABERTO ou EM CONFERÊNCIA
// (porta assertWritable da E1, com a trava do fechamento pendente) e sempre com a trilha na mesma transação.
// Cada seção é gravada inteira (substitui a anterior), com versão otimista do mês. Números pelo leitor pt-BR único, em texto
// canônico; clientes e itens dos cadastros sempre por id, e só os itens que valem no mês (DA-49). As semanas 1 a 5 de
// consumos e câmaras não entram no cálculo: vão para o demonstrativo e o Excel interno, como no SIGA (15:467-728, 14:455-495).
import { ConcurrencyError, NotFoundError, ValidationError } from '../shared/errors.js';
import { isMonth, monthLabel } from '../shared/vigencia.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { DEFINITION_BY_KEY } from '../parameters/definitions.js';

const MODULE = 'g3';
const RATEIO = 'G3';
const MAX_ROWS = 500;
const CM_SOURCES = DEFINITION_BY_KEY.get('g3.cm_fonte_padrao').opcoes;

/** As seções do mês e o rótulo da trilha. */
export const ENTRY_SECTIONS = Object.freeze({
  espelho: 'Espelho da fatura ENEL',
  custos: 'Custos do mês',
  relogios: 'Leituras dos relógios',
  consumos: 'Consumos e CM % da planilha',
  camaras: 'Câmaras',
  mes: 'Campos do mês',
});

const fieldError = (field, label, message) => new ValidationError('invalid-value', `${label}: ${message}`, { field });

/** Número obrigatório pelo leitor pt-BR único (texto canônico). */
function number(raw, { tipo, negativo = false, field, label }) {
  const parsed = lerNumeroPtBr(raw, { tipo, negativo });
  if (!parsed.ok) throw fieldError(field, label, parsed.erro);
  return parsed.valor;
}

/** Número opcional: vazio → null. */
const optional = (raw, options) =>
  raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '') ? null : number(raw, options);

/** Campo exato de uma linha da seção ("itens.2.quantidade"): a tela abre a seção e leva o foco a ele (QA da E2, item 4). */
const at = (index, campo) => `itens.${index}.${campo}`;

/** Semanas 1 a 5 (kWh); ausentes ou em branco valem 0, como no SIGA. */
function weeks(raw, label, index) {
  const list = raw === undefined || raw === null ? [] : raw;
  if (!Array.isArray(list) || list.length > 5) {
    throw new ValidationError('invalid-weeks', `${label}: informe até 5 semanas.`, { field: at(index, 'sem1') });
  }

  return [0, 1, 2, 3, 4].map((week) => {
    const value = list[week];
    const blank = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    return blank ? '0' : number(value, { tipo: 'kwh', field: at(index, `sem${week + 1}`), label: `${label} — SEM ${week + 1}` });
  });
}

const show = (value, casas) => (value === null || value === undefined ? '—' : formatarNumeroPtBr(value, casas ? { casas } : {}));
const money = (value) => (value === null || value === undefined ? '—' : `R$ ${formatarNumeroPtBr(value, { casas: 2 })}`);

/**
 * @param {{ store: object, setup: { setupAt(month: string): Promise<object> },
 *           clients: { getClient(id: string): Promise<object|null> },
 *           competences: { assertWritable(month: string, rateio: string): Promise<object>, stateOf?(month: string, rateio: string): Promise<string|null> },
 *           authorizer: object, audit: object, transaction?: Function }} deps
 */
export function createG3EntriesService({ store, setup, clients, competences, authorizer, audit, transaction = (work) => work() }) {
  const assertMonth = (month) => {
    if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
  };

  const rowsOf = (input) => {
    if (!Array.isArray(input)) throw new ValidationError('invalid-body', 'Envie a lista de linhas da seção.', { field: 'itens' });
    if (input.length > MAX_ROWS) throw new ValidationError('too-many', `No máximo ${MAX_ROWS} linhas por seção.`, { field: 'itens' });
    return input;
  };

  /** Linhas de uma seção validadas contra o cadastro do mês. `setupAt`: o cadastro do G3 que vale no mês. */
  async function parseSection(section, input, setupAt) {
    /** Sem repetição; o erro aponta a linha repetida. */
    const unique = (items, keyOf, campo, message) => {
      const seen = new Set();
      for (const item of items) {
        if (seen.has(keyOf(item))) throw new ValidationError('duplicate-row', message, { field: at(item.index, campo) });
        seen.add(keyOf(item));
      }

      return items.map((item) => {
        const row = { ...item };
        delete row.index;
        return row;
      });
    };
    const itemOf = (list, id, label, index, campo) => {
      const item = list.find((candidate) => candidate.id === id);
      if (!item) {
        throw new ValidationError('invalid-item', `${label}: escolha um item do cadastro que vale no mês.`, { field: at(index, campo) });
      }

      return item;
    };
    const clientOf = async (id, index) => {
      const client = typeof id === 'string' ? await clients.getClient(id) : null;
      if (!client) {
        throw new ValidationError('invalid-client', `Linha ${index + 1}: escolha um cliente cadastrado.`, { field: at(index, 'cliente') });
      }

      return client;
    };

    if (section === 'espelho') {
      const rows = [];
      for (const [index, raw] of rowsOf(input).entries()) {
        const line = itemOf(setupAt.linhas, raw?.linha, 'Linha do espelho', index, 'valor');
        const valor = optional(raw?.valor, { tipo: 'reais', negativo: true, field: at(index, 'valor'), label: `${line.nome} (R$)` });
        const quantidade =
          line.unidade === ''
            ? null
            : optional(raw?.quantidade, { tipo: 'kwh', field: at(index, 'quantidade'), label: `${line.nome} (${line.unidade})` });
        if (valor !== null || quantidade !== null) rows.push({ index, linhaId: line.id, quantidade, valor: valor ?? '0' });
      }

      return unique(rows, (r) => r.linhaId, 'valor', 'A mesma linha do espelho aparece duas vezes.');
    }

    if (section === 'custos') {
      const rows = [];
      for (const [index, raw] of rowsOf(input).entries()) {
        const category = itemOf(setupAt.categorias, raw?.categoria, 'Categoria', index, 'valor');
        const valor = optional(raw?.valor, { tipo: 'reais', negativo: true, field: at(index, 'valor'), label: category.nome });
        if (valor !== null) rows.push({ index, categoriaId: category.id, valor });
      }

      return unique(rows, (r) => r.categoriaId, 'valor', 'A mesma categoria aparece duas vezes.');
    }

    if (section === 'relogios') {
      const rows = [];
      for (const [index, raw] of rowsOf(input).entries()) {
        const meter = itemOf(setupAt.relogios, raw?.relogio, 'Relógio', index, 'valor');
        const valor = optional(raw?.valor, { tipo: 'kwh', field: at(index, 'valor'), label: meter.nome });
        if (valor !== null) rows.push({ index, relogioId: meter.id, valor });
      }

      return unique(rows, (r) => r.relogioId, 'valor', 'O mesmo relógio aparece duas vezes.');
    }

    if (section === 'consumos') {
      const rows = [];
      for (const [index, raw] of rowsOf(input).entries()) {
        const client = await clientOf(raw?.cliente, index);
        const label = (what) => `${client.shortName} — ${what}`;
        rows.push({
          index,
          clienteId: client.id,
          apoioKwh: number(raw?.apoioKwh ?? '0', { tipo: 'kwh', field: at(index, 'apoioKwh'), label: label('apoio (kWh)') }),
          cmKwh: number(raw?.cmKwh ?? '0', { tipo: 'kwh', field: at(index, 'cmKwh'), label: label('CM (kWh)') }),
          cmPct: optional(raw?.cmPct, { tipo: 'percentual', field: at(index, 'cmPct'), label: label('CM % da planilha') }),
          semanas: weeks(raw?.semanas, client.shortName, index),
        });
      }

      return unique(rows, (r) => r.clienteId, 'cliente', 'O mesmo cliente aparece duas vezes nos consumos.');
    }

    if (section === 'camaras') {
      const rows = [];
      for (const [index, raw] of rowsOf(input).entries()) {
        const client = await clientOf(raw?.cliente, index);
        const codigo = typeof raw?.codigo === 'string' ? raw.codigo.normalize('NFC').trim() : '';
        if (codigo === '' || codigo.length > 40) {
          throw new ValidationError('invalid-code', `Linha ${index + 1}: informe o código da câmara (até 40 caracteres).`, {
            field: at(index, 'codigo'),
          });
        }

        rows.push({
          index,
          clienteId: client.id,
          codigo,
          kwh: number(raw?.kwh ?? '0', { tipo: 'kwh', field: at(index, 'kwh'), label: codigo }),
          semanas: weeks(raw?.semanas, codigo, index),
        });
      }

      return unique(rows, (r) => `${r.clienteId}|${r.codigo.toLocaleUpperCase('pt-BR')}`, 'codigo', 'A mesma câmara aparece duas vezes.');
    }

    throw new NotFoundError();
  }

  /** Campos do mês (seção "mes"). */
  function parseMonthFields(input) {
    const cmFonte = input?.cmFonte === null || input?.cmFonte === undefined || input?.cmFonte === '' ? null : input.cmFonte;
    if (cmFonte !== null && !Object.hasOwn(CM_SOURCES, cmFonte)) {
      throw new ValidationError('invalid-option', 'Fonte do CM %: escolha uma das opções.', { field: 'cmFonte' });
    }

    return {
      baseAj9: optional(input?.baseAj9, { tipo: 'kwh', field: 'baseAj9', label: 'Base AJ9 (kWh)' }),
      cmFonte,
      vucKwh: optional(input?.vucKwh, { tipo: 'kwh', field: 'vucKwh', label: 'kWh do VUC' }),
      manutencaoDesignada: optional(input?.manutencaoDesignada, {
        tipo: 'reais',
        field: 'manutencaoDesignada',
        label: 'Manutenção designada',
      }),
    };
  }

  /** Texto da trilha de uma seção: um item por linha, com os rótulos e números da tela (sem id). */
  async function auditView(section, rows, at) {
    if (section === 'mes') {
      if (!rows) return null;
      return {
        'Base AJ9 (kWh)': show(rows.baseAj9),
        'Fonte do CM %': rows.cmFonte ? CM_SOURCES[rows.cmFonte] : 'Padrão do parâmetro',
        'kWh do VUC': show(rows.vucKwh),
        'Manutenção designada': money(rows.manutencaoDesignada),
      };
    }

    if (rows.length === 0) return null;
    const name = (list, id) => list.find((item) => item.id === id)?.nome ?? '(item fora do cadastro do mês)';
    const view = {};
    for (const row of rows) {
      if (section === 'espelho') {
        view[name(at.linhas, row.linhaId)] = `${row.quantidade === null ? '' : `${show(row.quantidade)} · `}${money(row.valor)}`;
      } else if (section === 'custos') {
        view[name(at.categorias, row.categoriaId)] = money(row.valor);
      } else if (section === 'relogios') {
        view[name(at.relogios, row.relogioId)] = show(row.valor);
      } else {
        const client = (await clients.getClient(row.clienteId))?.shortName ?? '(cliente removido)';
        const semanas = row.semanas.map((week, index) => `SEM ${index + 1} ${show(week)}`).join(' · ');
        if (section === 'consumos') {
          const pct = row.cmPct === null ? '—' : `${show(row.cmPct)}%`;
          view[client] = `apoio ${show(row.apoioKwh)} kWh · CM ${show(row.cmKwh)} kWh · CM % ${pct} · ${semanas}`;
        } else {
          view[`${client} ${row.codigo}`] = `${show(row.kwh)} kWh · ${semanas}`;
        }
      }
    }

    return view;
  }

  const service = Object.freeze({
    /** Tudo o que foi lançado no mês, com o cadastro do G3 que vale nele. */
    async get(identity, month) {
      await authorizer.ensure(identity, MODULE, 'view');
      assertMonth(month);
      const entries = await service.entriesAt(month);
      let writable = false;
      if (await authorizer.can(identity, MODULE, 'edit')) {
        try {
          await competences.assertWritable(month, RATEIO);
          writable = true;
        } catch {
          writable = false;
        }
      }

      return { ...entries, setup: await setup.setupAt(month), canEdit: writable };
    },

    /** As entradas do mês para o cálculo e a foto do fechamento (sem identidade: quem chama já autorizou). */
    async entriesAt(month) {
      assertMonth(month);
      const header = await store.getMonth(month);
      return {
        month,
        version: header?.version ?? 0,
        mes: header
          ? { baseAj9: header.baseAj9, cmFonte: header.cmFonte, vucKwh: header.vucKwh, manutencaoDesignada: header.manutencaoDesignada }
          : { baseAj9: null, cmFonte: null, vucKwh: null, manutencaoDesignada: null },
        espelho: await store.listSection('espelho', month),
        custos: await store.listSection('custos', month),
        relogios: await store.listSection('relogios', month),
        consumos: await store.listSection('consumos', month),
        camaras: await store.listSection('camaras', month),
      };
    },

    /** Grava uma seção inteira do mês (substitui a anterior), com a versão lida. */
    async save(identity, month, section, input, version, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      assertMonth(month);
      if (!Object.hasOwn(ENTRY_SECTIONS, section)) throw new NotFoundError();
      if (!Number.isInteger(version) || version < 0) {
        throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
      }

      await competences.assertWritable(month, RATEIO);
      const monthSetup = await setup.setupAt(month);
      const parsed = section === 'mes' ? parseMonthFields(input) : await parseSection(section, input, monthSetup);
      const current = await service.entriesAt(month);
      if (current.version !== version) throw new ConcurrencyError();
      const before = await auditView(section, section === 'mes' ? (current.version ? current.mes : null) : current[section], monthSetup);
      const after = await auditView(section, parsed, monthSetup);
      if (JSON.stringify(before) === JSON.stringify(after)) return { unchanged: true };
      return transaction(async () => {
        await competences.assertWritable(month, RATEIO); // de novo na transação: o mês não pode ter fechado no meio
        const header = await store.getMonth(month);
        if ((header?.version ?? 0) !== version) throw new ConcurrencyError();
        const fields = section === 'mes' ? parsed : (current.mes ?? {});
        await store.saveMonth({ mes: month, ...fields, version: version + 1 }, header ? version : null);
        if (section !== 'mes') await store.replaceSection(section, month, parsed);
        await audit.record({
          actorUserId: identity.userId,
          operation: before ? 'update' : 'create',
          entityType: `g3-entrada-${section}`,
          entityId: month,
          before: before ? { Competência: monthLabel(month), Seção: ENTRY_SECTIONS[section], ...before } : null,
          after: after ? { Competência: monthLabel(month), Seção: ENTRY_SECTIONS[section], ...after } : null,
          correlationId,
          context: { actorLogin: identity.login },
        });
        return { version: version + 1 };
      });
    },
  });
  return service;
}
