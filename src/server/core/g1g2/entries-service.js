// Entradas do mês da Energia G1+G2 (docs/planos/e3-energia-g1g2.md, seção 2): os custos por categoria (as que valem no
// mês, cadastro com vigência) e o kWh de cada cliente. Mesmas regras das entradas do G3: sem fila (a revisão é o fechamento,
// aprovado), só com o G1+G2 do mês ABERTO ou EM CONFERÊNCIA, seção inteira por vez com a versão do mês, leitor pt-BR único,
// clientes e categorias por id, trilha na mesma transação e o campo exato do erro ("itens.2.kwh").
import { ConcurrencyError, NotFoundError, ValidationError } from '../shared/errors.js';
import { isMonth, monthLabel } from '../shared/vigencia.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { MANUTENCAO_G1G2 } from './calculation.js';
import { compare, fromDecimal } from '../money/rational.js';

const MODULE = 'g1g2';
const RATEIO = 'G1G2';
const MAX_ROWS = 500;

export const ENTRY_SECTIONS = Object.freeze({ custos: 'Custos do mês', consumos: 'Consumos (kWh)' });

const at = (index, campo) => `itens.${index}.${campo}`;
const blank = (raw) => raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');

function number(raw, { tipo, negativo = false, field, label }) {
  const parsed = lerNumeroPtBr(raw, { tipo, negativo });
  if (!parsed.ok) throw new ValidationError('invalid-value', `${label}: ${parsed.erro}`, { field });
  return parsed.valor;
}

/**
 * @param {{ store: object, setup: { setupAt(month: string): Promise<{ categorias: object[] }> },
 *           clients: { getClient(id: string): Promise<object|null> },
 *           competences: { assertWritable(month: string, rateio: string): Promise<object> },
 *           parameters: { valueAt(key: string, month: string): Promise<string|null> },
 *           authorizer: object, audit: object, transaction?: Function }} deps
 */
/**
 * Teste do Pedro de 12/12/2026 (item 3): o que falta para lançar a manutenção G1/G2, dito AO ABRIR o mês (antes, o erro só
 * aparecia ao gravar e os rótulos mostravam "de 0 a ?%"). Null quando nada falta ou o mês não tem a categoria.
 */
export function manutencaoAviso(monthSetup, padrao, maximo, month) {
  const categoria = (monthSetup?.categorias ?? []).find((c) => c.papel === MANUTENCAO_G1G2);
  if (!categoria) return null;
  const faltam = [
    ...(padrao === null ? ['"Manutenção G1/G2: % padrão do lançamento"'] : []),
    ...(maximo === null ? ['"Manutenção G1/G2: % máximo do lançamento"'] : []),
  ];
  if (faltam.length) {
    return `Para lançar "${categoria.nome}", falta${faltam.length > 1 ? 'm' : ''} o${faltam.length > 1 ? 's' : ''} parâmetro${faltam.length > 1 ? 's' : ''} ${faltam.join(' e ')} vigente${faltam.length > 1 ? 's' : ''} em ${monthLabel(month)}. Cadastre em Parâmetros (rateio Energia G1+G2) antes de gravar os custos.`;
  }

  if (compare(fromDecimal(padrao), fromDecimal(maximo)) > 0) {
    return `Os parâmetros da manutenção G1/G2 de ${monthLabel(month)} não fecham: o % padrão (${formatarNumeroPtBr(padrao)}%) passa do máximo (${formatarNumeroPtBr(maximo)}%). Corrija em Parâmetros.`;
  }

  return null;
}

export function createG1G2EntriesService({
  store,
  setup,
  clients,
  competences,
  parameters,
  authorizer,
  audit,
  transaction = (work) => work(),
}) {
  const assertMonth = (month) => {
    if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
  };

  /**
   * DA-23 (Tadeu, 04/11/2026): na categoria da manutenção G1/G2, o valor é o TOTAL do serviço e o % do G1/G2 vem preenchido com
   * o padrão; vale de 0 ao máximo (parâmetros com vigência) e, diferente do padrão, pede justificativa.
   */
  async function maintenanceOf(raw, index, category, month) {
    const [padrao, maximo] = [
      await parameters.valueAt('g1g2.manutencao_pct_padrao', month),
      await parameters.valueAt('g1g2.manutencao_pct_maximo', month),
    ];
    if (padrao === null || maximo === null) {
      throw new ValidationError(
        'missing-parameter',
        `Faltam os parâmetros da manutenção G1/G2 vigentes em ${monthLabel(month)} (% padrão e % máximo).`,
        { field: at(index, 'pctManutencao') },
      );
    }

    if (compare(fromDecimal(padrao), fromDecimal(maximo)) > 0) {
      // Revisão da E7.2 (B3): os dois parâmetros se contradizem; quem corrige é a tela Parâmetros.
      throw new ValidationError(
        'inconsistent-parameters',
        `Parâmetros da manutenção G1/G2 inconsistentes em ${monthLabel(month)}: o % padrão (${formatarNumeroPtBr(padrao)}%) passa do máximo (${formatarNumeroPtBr(maximo)}%).`,
        { field: at(index, 'pctManutencao') },
      );
    }

    const pct = blank(raw?.pctManutencao)
      ? padrao
      : number(raw.pctManutencao, { tipo: 'percentual', field: at(index, 'pctManutencao'), label: `${category.nome} (% do G1/G2)` });
    if (compare(fromDecimal(pct), fromDecimal(maximo)) > 0) {
      throw new ValidationError('pct-above-max', `${category.nome}: o % do G1/G2 vai de 0 a ${formatarNumeroPtBr(maximo)}%.`, {
        field: at(index, 'pctManutencao'),
      });
    }

    const justificativa = typeof raw?.justificativaManutencao === 'string' ? raw.justificativaManutencao.normalize('NFC').trim() : '';
    if (justificativa.length > 500) {
      throw new ValidationError('too-long', 'A justificativa pode ter até 500 caracteres.', {
        field: at(index, 'justificativaManutencao'),
      });
    }

    // Revisão da E7.2 (B4): a justificativa escrita fica, mesmo com o % igual ao padrão (não some sem aviso).
    if (compare(fromDecimal(pct), fromDecimal(padrao)) === 0) {
      return justificativa === '' ? { pctManutencao: pct } : { pctManutencao: pct, justificativaManutencao: justificativa };
    }

    if (justificativa === '') {
      throw new ValidationError('justification-required', `${category.nome}: justifique o % diferente de ${formatarNumeroPtBr(padrao)}%.`, {
        field: at(index, 'justificativaManutencao'),
      });
    }

    return { pctManutencao: pct, justificativaManutencao: justificativa };
  }

  async function parse(section, input, monthSetup, month) {
    if (!Array.isArray(input)) throw new ValidationError('invalid-body', 'Envie a lista de linhas da seção.', { field: 'itens' });
    if (input.length > MAX_ROWS) throw new ValidationError('too-many', `No máximo ${MAX_ROWS} linhas por seção.`, { field: 'itens' });
    const rows = [];
    const seen = new Set();
    for (const [index, raw] of input.entries()) {
      if (section === 'custos') {
        const category = monthSetup.categorias.find((c) => c.id === raw?.categoria);
        if (!category) {
          throw new ValidationError('invalid-item', 'Categoria: escolha uma categoria do cadastro que vale no mês.', {
            field: at(index, 'valor'),
          });
        }

        if (seen.has(category.id)) {
          throw new ValidationError('duplicate-row', 'A mesma categoria aparece duas vezes.', { field: at(index, 'valor') });
        }

        seen.add(category.id);
        if (!blank(raw?.valor)) {
          rows.push({
            categoriaId: category.id,
            // Revisão da E7.2 (B1): o total do serviço da manutenção não é negativo (crédito vai como ajuste, DA-42).
            valor: number(raw.valor, {
              tipo: 'reais',
              negativo: category.papel !== MANUTENCAO_G1G2,
              field: at(index, 'valor'),
              label: category.nome,
            }),
            ...(category.papel === MANUTENCAO_G1G2 ? await maintenanceOf(raw, index, category, month) : {}),
          });
        }
      } else {
        const client = typeof raw?.cliente === 'string' ? await clients.getClient(raw.cliente) : null;
        if (!client) {
          throw new ValidationError('invalid-client', `Linha ${index + 1}: escolha um cliente cadastrado.`, {
            field: at(index, 'cliente'),
          });
        }

        if (seen.has(client.id)) {
          throw new ValidationError('duplicate-row', 'O mesmo cliente aparece duas vezes nos consumos.', { field: at(index, 'cliente') });
        }

        seen.add(client.id);
        rows.push({
          clienteId: client.id,
          kwh: number(raw?.kwh ?? '', { tipo: 'kwh', field: at(index, 'kwh'), label: `${client.shortName} (kWh)` }),
        });
      }
    }

    return rows;
  }

  /** Texto da trilha (rótulos e números da tela, sem id). */
  async function auditView(section, rows, monthSetup) {
    if (rows.length === 0) return null;
    const view = {};
    for (const row of rows) {
      if (section === 'custos') {
        const name = monthSetup.categorias.find((c) => c.id === row.categoriaId)?.nome ?? '(categoria fora do cadastro do mês)';
        view[name] =
          row.pctManutencao === undefined || row.pctManutencao === null
            ? `R$ ${formatarNumeroPtBr(row.valor, { casas: 2 })}`
            : `R$ ${formatarNumeroPtBr(row.valor, { casas: 2 })} (total do serviço) × ${formatarNumeroPtBr(row.pctManutencao)}% do G1/G2${row.justificativaManutencao ? ` — ${row.justificativaManutencao}` : ''}`;
      } else {
        view[(await clients.getClient(row.clienteId))?.shortName ?? '(cliente removido)'] = `${formatarNumeroPtBr(row.kwh)} kWh`;
      }
    }

    return view;
  }

  const service = Object.freeze({
    /** O que foi lançado no mês, com as categorias que valem nele. */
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

      const monthSetup = await setup.setupAt(month);
      const [padrao, maximo] = [
        await parameters.valueAt('g1g2.manutencao_pct_padrao', month),
        await parameters.valueAt('g1g2.manutencao_pct_maximo', month),
      ];
      return {
        ...entries,
        setup: monthSetup,
        canEdit: writable,
        manutencaoPctPadrao: padrao,
        manutencaoPctMaximo: maximo,
        manutencaoAviso: manutencaoAviso(monthSetup, padrao, maximo, month),
      };
    },

    /** As entradas do mês para o cálculo e a foto (sem identidade: quem chama já autorizou). */
    async entriesAt(month) {
      assertMonth(month);
      const header = await store.getMonth(month);
      return {
        month,
        version: header?.version ?? 0,
        custos: await store.listSection('custos', month),
        consumos: await store.listSection('consumos', month),
      };
    },

    /** Grava uma seção inteira do mês, com a versão lida. */
    async save(identity, month, section, input, version, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      assertMonth(month);
      if (!Object.hasOwn(ENTRY_SECTIONS, section)) throw new NotFoundError();
      if (!Number.isInteger(version) || version < 0) {
        throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
      }

      await competences.assertWritable(month, RATEIO);
      const monthSetup = await setup.setupAt(month);
      const parsed = await parse(section, input, monthSetup, month);
      const current = await service.entriesAt(month);
      if (current.version !== version) throw new ConcurrencyError();
      const before = await auditView(section, current[section], monthSetup);
      const after = await auditView(section, parsed, monthSetup);
      if (JSON.stringify(before) === JSON.stringify(after)) return { unchanged: true };
      return transaction(async () => {
        await competences.assertWritable(month, RATEIO); // de novo na transação
        const header = await store.getMonth(month);
        if ((header?.version ?? 0) !== version) throw new ConcurrencyError();
        await store.saveMonth({ mes: month, version: version + 1 }, header ? version : null);
        await store.replaceSection(section, month, parsed);
        const frame = { Competência: monthLabel(month), Seção: ENTRY_SECTIONS[section] };
        await audit.record({
          actorUserId: identity.userId,
          operation: before ? 'update' : 'create',
          entityType: `g1g2-entrada-${section}`,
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
