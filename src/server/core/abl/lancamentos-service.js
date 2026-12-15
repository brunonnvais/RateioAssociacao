// Lançamentos do rateio por área ABL (docs/planos/e4-abl.md, seções 3 a 5). Um lançamento é de UM mês (o da data), só com o
// ABL desse mês ABERTO ou EM CONFERÊNCIA (porta assertWritable, com a trava do fechamento pendente). Sem fila (a revisão é o
// fechamento, aprovado), sempre com a trilha na mesma transação. Participantes por id: a área (ou o % fixo) vem do cadastro
// de áreas que vale no mês, no grupo de origem escolhido (DA-21); NF e imposto vêm do cadastro fiscal do cliente (DA-47) e
// podem ser mudados no lançamento com justificativa (como o SIGA, 18:654). O resultado é gravado com versão e hash.
import { randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { ConcurrencyError, NotFoundError, StateConflictError, ValidationError } from '../shared/errors.js';
import { covers, isMonth, monthLabel } from '../shared/vigencia.js';
import { clientOrder, clientRegistryAt, hashOf, inputHash, reaisText, serialize } from '../shared/calculation-record.js';
import { fromCents, fromDecimal, mul, ratio, toCents, toFixed } from '../money/rational.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { calculateAbl } from './calculation.js';
import { MODEL_TYPES, modelTypeOf } from '../g3/setup-service.js';
import { applySetorGeral, SETOR_GERAL_KEYS, setorGeralRule } from './setor-geral.js';

const MODULE = 'abl';
const RATEIO = 'ABL';
const ATIVO = 'ATIVO';
// DA-53: a alteração do lançamento é decidida por quem aprova o fechamento do mês (a revisão do ABL é o fechamento, plano da E4).
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'competencia' })] });
const DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** NSI-28: {{mesAno}} do comunicado, pelo mês da data do lançamento ("2026-12-05" → "dezembro/2026"). */
export const mesAnoDe = (data) =>
  `${new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${data.slice(0, 7)}-01T00:00:00Z`))}/${data.slice(0, 4)}`;
/** NSI-28: o assunto do e-mail de cada tipo de comunicado (o "programado" é o aviso prévio do SIGA v39.51). */
export const assuntoDo = (tipo, { mes, numero, cliente }) =>
  tipo === 'PROGRAMADO' ? `COMUNICADO PRÉVIO — ${numero} — ${cliente}` : `Rateio ABL ${monthLabel(mes)} — ${numero} — ${cliente}`;
const reais = (cents) => formatarNumeroPtBr(toFixed(fromCents(BigInt(cents)), 2), { casas: 2 });

const textOf = (value, { field, label, max }) => {
  const typed = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (typed === '' || typed.length > max) throw new ValidationError('invalid-text', `${label} (até ${max} caracteres).`, { field });
  return typed;
};

function money(raw, field, label) {
  const parsed = lerNumeroPtBr(raw, { tipo: 'reais', negativo: false });
  if (!parsed.ok) throw new ValidationError('invalid-value', `${label}: ${parsed.erro}`, { field });
  return toCents(fromDecimal(parsed.valor)); // até 2 casas: exato
}

/**
 * @param {{ store: object, snapshots: { insertSnapshot(snapshot: object): Promise<void> }, setup: { setupAt(month: string): Promise<{ areas: object[], modelos: object[] }> },
 *           clients: { getClient(id: string): Promise<object|null>, listGroups(): Promise<object[]> },
 *           parameters: { valueAt(key: string, month: string): Promise<string|null> },
 *           competences: { assertWritable(month: string, rateio: string): Promise<object> },
 *           authorizer: object, audit: object, transaction?: Function, newId?: () => string, clock?: () => Date }} deps
 */
export function createAblLancamentosService({
  store,
  snapshots,
  setup,
  clients,
  parameters,
  competences,
  authorizer,
  audit,
  gate,
  pendingByLock = async () => null,
  transaction = (work) => work(),
  newId = randomUUID,
  clock = () => new Date(),
}) {
  const groupsById = async () => new Map((await clients.listGroups()).map((g) => [g.id, g]));

  /** NSI-34: a regra do Setor Geral automático no mês (parâmetros com vigência), ou null. */
  async function setorGeralAt(month) {
    return setorGeralRule(
      {
        grupo: await parameters.valueAt(SETOR_GERAL_KEYS.grupo, month),
        somados: await parameters.valueAt(SETOR_GERAL_KEYS.somados, month),
      },
      await clients.listGroups(),
    );
  }

  /** O cadastro do mês com as áreas que valem no cálculo: as do Setor Geral calculadas (NSI-34), as demais como digitadas. */
  async function effectiveSetup(month) {
    const monthSetup = await setup.setupAt(month);
    const setorGeral = await setorGeralAt(month);
    const { areas, avisos } = applySetorGeral(monthSetup.areas, setorGeral);
    return { ...monthSetup, areas, setorGeral, avisosSetorGeral: avisos };
  }

  /** Os candidatos dos grupos marcados: cada cliente com os grupos em que tem área no mês (DA-21). */
  async function candidates(month, grupoIds) {
    const { areas } = await effectiveSetup(month);
    const byClient = new Map();
    for (const grupoId of grupoIds) {
      for (const area of areas.filter((a) => a.grupoId === grupoId)) {
        if (!byClient.has(area.clienteId)) byClient.set(area.clienteId, []);
        byClient.get(area.clienteId).push(area);
      }
    }

    return byClient;
  }

  /** NF e imposto do cadastro fiscal do cliente que vale no mês (DA-47). */
  async function fiscalAt(clientId, month) {
    const client = await clients.getClient(clientId);
    const line = (client?.fiscal ?? []).find((f) => covers(f, month));
    return { emiteNf: line?.emiteNf === true, pctImposto: line?.emiteNf ? line.pctImposto : null };
  }

  /** Entrada da tela/API → lançamento validado e a entrada do cálculo puro. */
  async function normalize(input, existing) {
    const data = typeof input?.data === 'string' ? input.data : '';
    const real = DATE.test(data) && new Date(`${data}T00:00:00Z`).toISOString().slice(0, 10) === data; // 31/02 não existe
    if (!real) throw new ValidationError('invalid-date', 'Informe uma data válida (AAAA-MM-DD).', { field: 'data' });
    const month = data.slice(0, 7);
    if (existing && month !== existing.mes) {
      throw new ValidationError('other-month', 'A data precisa ficar no mês do lançamento (crie outro lançamento para outro mês).', {
        field: 'data',
      });
    }

    const descricao = textOf(input?.descricao, { field: 'descricao', label: 'Informe a descrição', max: 200 });
    // NSI-28: o modelo do comunicado escolhido (serviço realizado, o padrão, ou programado = aviso prévio).
    const comunicadoTipo =
      input?.comunicadoTipo === undefined || input?.comunicadoTipo === null || input?.comunicadoTipo === ''
        ? 'REALIZADO'
        : input.comunicadoTipo;
    if (!Object.hasOwn(MODEL_TYPES, comunicadoTipo)) {
      throw new ValidationError('invalid-type', 'Escolha o comunicado: serviço realizado ou programado.', { field: 'comunicadoTipo' });
    }
    const valorTotalCentavos = money(input?.valorTotal, 'valorTotal', 'Valor total');
    if (valorTotalCentavos <= 0n) throw new ValidationError('invalid-value', 'Valor total: maior que zero.', { field: 'valorTotal' });
    let txAdm = await parameters.valueAt('abl.tx_adm_padrao', month);
    if (!(input?.txAdm === undefined || input?.txAdm === null || String(input.txAdm).trim() === '')) {
      const parsed = lerNumeroPtBr(input.txAdm, { tipo: 'percentual', negativo: false });
      if (!parsed.ok) throw new ValidationError('invalid-value', `Taxa adm.: ${parsed.erro}`, { field: 'txAdm' });
      txAdm = parsed.valor;
    }

    if (txAdm === null)
      throw new ValidationError('missing-parameter', 'Falta o parâmetro "Taxa de administração padrão" vigente no mês.', {
        field: 'txAdm',
      });
    const groups = await groupsById();
    const grupos = Array.isArray(input?.grupos) ? [...new Set(input.grupos)] : [];
    if (grupos.length === 0 || grupos.some((id) => !groups.has(id))) {
      throw new ValidationError('invalid-group', 'Marque ao menos um grupo de referência.', { field: 'grupos' });
    }

    // Ressalva da E4: grupo inativo também é recusado pela API (a tela só lista os ativos). Na alteração, o grupo que o
    // lançamento já tinha continua valendo.
    const inactive = grupos.filter((id) => !groups.get(id).active && !existing?.grupos.includes(id));
    if (inactive.length > 0) {
      throw new ValidationError('inactive-group', `Grupo inativo: ${inactive.map((id) => groups.get(id).code).join(', ')}.`, {
        field: 'grupos',
      });
    }

    const pool = await candidates(month, grupos);
    const rows = Array.isArray(input?.participantes) ? input.participantes : [];
    if (rows.length === 0)
      throw new ValidationError('no-participants', 'Selecione ao menos um cliente participante.', { field: 'participantes' });
    const seen = new Set();
    const participantes = [];
    for (const [index, raw] of rows.entries()) {
      const at = (campo) => `participantes.${index}.${campo}`;
      const options = pool.get(raw?.cliente);
      if (!options)
        throw new ValidationError('not-in-groups', `Linha ${index + 1}: o cliente não tem área nos grupos marcados neste mês.`, {
          field: at('cliente'),
        });
      if (seen.has(raw.cliente))
        throw new ValidationError('duplicate-row', 'O mesmo cliente aparece duas vezes.', { field: at('cliente') });
      seen.add(raw.cliente);
      // Grupo de origem escolhido no lançamento (DA-21); sem escolha, o primeiro grupo marcado em que ele aparece (o SIGA).
      const area = raw?.grupo ? options.find((a) => a.grupoId === raw.grupo) : options[0];
      if (!area)
        throw new ValidationError('invalid-group', `Linha ${index + 1}: o grupo de origem não tem a área do cliente.`, {
          field: at('grupo'),
        });
      const fiscal = await fiscalAt(raw.cliente, month);
      let { emiteNf, pctImposto } = fiscal;
      let justificativaNf = null;
      if (typeof raw?.emiteNf === 'boolean') {
        let wanted = null;
        if (raw.emiteNf) {
          const parsed = lerNumeroPtBr(raw?.pctImposto ?? '', { tipo: 'percentual', negativo: false });
          if (!parsed.ok) throw new ValidationError('invalid-value', `% de imposto: ${parsed.erro}`, { field: at('pctImposto') });
          wanted = parsed.valor;
        }

        // Revisão da E4 (M4): o par (NF, % de imposto) diferente do cadastro é mudança — antes, o % mudado era ignorado.
        if (raw.emiteNf !== fiscal.emiteNf || (raw.emiteNf && wanted !== fiscal.pctImposto)) {
          justificativaNf = textOf(raw?.justificativaNf, {
            field: at('justificativaNf'),
            label: 'Informe por que a NF ou o imposto mudam neste lançamento',
            max: 500,
          });
          emiteNf = raw.emiteNf;
          pctImposto = wanted;
        }
      }

      let valorNegociadoCentavos = null;
      let justificativaExcecao = null;
      if (!(raw?.valorNegociado === undefined || raw?.valorNegociado === null || String(raw.valorNegociado).trim() === '')) {
        valorNegociadoCentavos = money(raw.valorNegociado, at('valorNegociado'), 'Valor negociado');
        justificativaExcecao = textOf(raw?.justificativaExcecao, {
          field: at('justificativaExcecao'),
          label: 'Informe a justificativa da exceção de pagamento',
          max: 500,
        });
      }

      participantes.push({
        clienteId: raw.cliente,
        grupoId: area.grupoId,
        area: area.areaM2,
        pctFixo: area.pctFixo,
        emiteNf,
        pctImposto,
        justificativaNf,
        valorNegociadoCentavos: valorNegociadoCentavos === null ? null : valorNegociadoCentavos.toString(),
        justificativaExcecao,
      });
    }

    const calcInput = {
      valorTotalCentavos: valorTotalCentavos.toString(),
      txAdm,
      participantes: participantes.map(({ clienteId, area, pctFixo, emiteNf, pctImposto, valorNegociadoCentavos }) => ({
        clienteId,
        area,
        pctFixo,
        emiteNf,
        pctImposto,
        valorNegociadoCentavos,
      })),
      ordemClientes: await clientOrder(
        clients,
        participantes.map((p) => p.clienteId),
      ),
    };
    const result = calculateAbl(calcInput); // recusas do cálculo (DA-19 e plano): ValidationError com a mensagem
    return { month, data, descricao, comunicadoTipo, valorTotalCentavos, txAdm, grupos, participantes, calcInput, result };
  }

  /** Texto da trilha de um lançamento (rótulos, sem id). */
  async function auditView(lanc, participantes) {
    const groups = await groupsById();
    const view = {
      Número: lanc.numero,
      Competência: monthLabel(lanc.mes),
      Descrição: lanc.descricao,
      Data: lanc.data,
      Comunicado: MODEL_TYPES[modelTypeOf({ tipo: lanc.comunicadoTipo })],
      'Valor total': `R$ ${reais(lanc.valorTotalCentavos)}`,
      'Taxa adm.': `${formatarNumeroPtBr(lanc.txAdm)}%`,
      Grupos: lanc.grupos.map((id) => groups.get(id)?.code ?? id).join(' + '),
    };
    for (const p of participantes) {
      const name = (await clients.getClient(p.clienteId))?.shortName ?? '(cliente removido)';
      view[name] = [
        `${groups.get(p.grupoId)?.code ?? ''}`,
        p.pctFixo !== null ? `${formatarNumeroPtBr(p.pctFixo)}% fixo` : `${formatarNumeroPtBr(p.area, { milhar: true })} m²`,
        p.emiteNf ? `NF ${formatarNumeroPtBr(p.pctImposto)}%` : 'sem NF',
        `R$ ${reais(p.valorFinalCentavos)}`,
        ...(p.valorNegociadoCentavos !== null ? [`negociado (${p.justificativaExcecao})`] : []),
        ...(p.justificativaNf ? [`NF mudada (${p.justificativaNf})`] : []),
      ].join(' · ');
    }

    return view;
  }

  /** Participantes com os valores calculados (centavos do maior resto). */
  const withValues = (participantes, result) =>
    participantes.map((p) => {
      const line = result.linhas.find((l) => l.clienteId === p.clienteId);
      return { ...p, valorBaseCentavos: line.baseCentavos.toString(), valorFinalCentavos: line.centavos.toString() };
    });

  async function requireActive(id) {
    const found = typeof id === 'string' ? await store.get(id) : null;
    if (!found) throw new NotFoundError();
    if (found.situacao !== ATIVO) throw new StateConflictError('removed', 'Este lançamento foi excluído.');
    return found;
  }

  /**
   * Revisão da E4 (B1): refaz a entrada do cálculo do lançamento gravado com o cadastro que vale HOJE no mês (áreas e NF do
   * cliente, salvo a NF mudada com justificativa) e compara com o hash gravado. Diferente = o lançamento ficou desatualizado.
   */
  async function matchesSetup(lanc, monthSetup) {
    const participantes = [];
    for (const p of lanc.participantes) {
      const area = monthSetup.areas.find((a) => a.clienteId === p.clienteId && a.grupoId === p.grupoId);
      if (!area) return false;
      const fiscal = p.justificativaNf ? { emiteNf: p.emiteNf, pctImposto: p.pctImposto } : await fiscalAt(p.clienteId, lanc.mes);
      participantes.push({
        clienteId: p.clienteId,
        area: area.areaM2,
        pctFixo: area.pctFixo,
        emiteNf: fiscal.emiteNf,
        pctImposto: fiscal.pctImposto,
        valorNegociadoCentavos: p.valorNegociadoCentavos,
      });
    }

    return inputHash({ valorTotalCentavos: lanc.valorTotalCentavos, txAdm: lanc.txAdm, participantes }) === lanc.hash;
  }

  /**
   * NSI-34: o total cobrado no lançamento original (centavos, texto), ou null quando não se sabe (lançamento alterado antes
   * da coluna existir). Na versão 1, o original é o próprio resultado gravado.
   */
  const originalOf = (lanc) =>
    lanc.totalOriginalCentavos ?? (lanc.versao === 1 ? String(JSON.parse(lanc.resultado).totalFinalCentavos) : null);

  /** Valor com sinal em reais pt-BR ("-12,34"). */
  const signedReais = (cents) => (cents < 0n ? `-${reais(-cents)}` : reais(cents));

  /** Lançamento gravado → contrato da tela, com os nomes e os comunicados. */
  async function present(lanc, monthSetup) {
    const groups = await groupsById();
    const result = JSON.parse(lanc.resultado);
    const tipo = modelTypeOf({ tipo: lanc.comunicadoTipo });
    const modelo = monthSetup.modelos.find((m) => modelTypeOf(m) === tipo) ?? null;
    const participantes = [];
    for (const p of lanc.participantes) {
      const name = (await clients.getClient(p.clienteId))?.shortName ?? '(cliente removido)';
      const line = result.linhas.find((l) => l.clienteId === p.clienteId);
      const [n, d] = line.participacao.exato.split('/');
      const participacao = formatarNumeroPtBr(toFixed(mul(ratio(BigInt(n), BigInt(d)), ratio(100n)), 2), { casas: 2 });
      const fields = {
        descricao: lanc.descricao,
        cliente: name,
        area: p.area !== null ? formatarNumeroPtBr(p.area, { milhar: true }) : '—',
        participacao,
        valor: reais(p.valorFinalCentavos),
        numOps: lanc.numero,
        data: `${lanc.data.slice(8, 10)}/${lanc.data.slice(5, 7)}/${lanc.data.slice(0, 4)}`,
        mesAno: mesAnoDe(lanc.data),
      };
      // NSI-34: "m² desatualizado" — a área (ou o % fixo) que vale hoje no cadastro do mês, se mudou desde o lançamento.
      const nowArea = monthSetup.areas.find((a) => a.clienteId === p.clienteId && a.grupoId === p.grupoId) ?? null;
      const areaMudou =
        lanc.situacao === ATIVO &&
        (!nowArea || (nowArea.areaM2 ?? null) !== (p.area ?? null) || (nowArea.pctFixo ?? null) !== (p.pctFixo ?? null));
      participantes.push({
        ...p,
        cliente: name,
        areaDesatualizada: areaMudou,
        areaAtual: areaMudou && nowArea ? (nowArea.areaM2 ?? null) : null,
        pctFixoAtual: areaMudou && nowArea ? (nowArea.pctFixo ?? null) : null,
        foraDoCadastro: areaMudou && !nowArea,
        grupo: groups.get(p.grupoId)?.code ?? '',
        participacao,
        valorBase: reais(p.valorBaseCentavos),
        valorFinal: reais(p.valorFinalCentavos),
        valorNegociado: p.valorNegociadoCentavos !== null ? reais(p.valorNegociadoCentavos) : null,
        // Comunicado (18:58-77): o modelo que vale no mês com os campos trocados; só texto (a tela não monta HTML).
        comunicado: modelo
          ? modelo.texto.replace(/\{\{(\w+)\}\}/g, (match, key) => (Object.hasOwn(fields, key) ? fields[key] : match))
          : null,
        assunto: assuntoDo(tipo, { mes: lanc.mes, numero: lanc.numero, cliente: name }),
      });
    }

    const original = originalOf(lanc);
    const diferenca = original === null ? null : BigInt(result.totalFinalCentavos) - BigInt(original);
    return {
      ...lanc,
      // NSI-34: "alterado após lançamento" (versão > 1) e "a cobrar" = total de hoje − total do lançamento original.
      alterado: lanc.versao > 1,
      totalOriginal: original === null ? null : reais(original),
      aCobrar: diferenca === null ? null : signedReais(diferenca),
      comunicadoTipo: tipo,
      comunicadoRotulo: MODEL_TYPES[tipo],
      atual: lanc.situacao !== ATIVO || (await matchesSetup(lanc, monthSetup)),
      grupos: lanc.grupos.map((id) => ({ id, codigo: groups.get(id)?.code ?? id })),
      valorTotal: reais(lanc.valorTotalCentavos),
      totalFinal: reais(result.totalFinalCentavos),
      participantes,
    };
  }

  const service = Object.freeze({
    /** Para o formulário: os candidatos dos grupos marcados, com a área de cada grupo, a NF do cadastro e a tx adm. padrão. */
    async prepare(identity, month, grupoIds) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      const groups = await groupsById();
      const pool = await candidates(
        month,
        (grupoIds ?? []).filter((id) => groups.has(id)),
      );
      const rows = [];
      for (const [clienteId, options] of pool) {
        rows.push({
          clienteId,
          cliente: (await clients.getClient(clienteId))?.shortName ?? '(cliente removido)',
          grupos: options.map((a) => ({
            grupoId: a.grupoId,
            codigo: groups.get(a.grupoId)?.code ?? '',
            area: a.areaM2,
            pctFixo: a.pctFixo,
            calculada: a.calculada === true,
          })),
          // DA-21: vacância e "Outros" (e quem mais estiver assim no cadastro) não começam marcados. Teste do Pedro de 12/12
          // (item 1): basta UMA área do cliente nos grupos marcados estar desmarcada (antes valia só a do primeiro grupo).
          marcado: options.every((a) => a.marcadoPorPadrao !== false),
          ...(await fiscalAt(clienteId, month)),
        });
      }

      // NSI-34: com o grupo do Setor Geral marcado, a soma usada e os valores digitados antes que não batem.
      const regra = await setorGeralAt(month);
      let setorGeral = null;
      if (regra && (grupoIds ?? []).includes(regra.grupoId)) {
        const { avisosSetorGeral } = await effectiveSetup(month);
        const avisos = [];
        for (const aviso of avisosSetorGeral) {
          avisos.push({ ...aviso, cliente: (await clients.getClient(aviso.clienteId))?.shortName ?? '(cliente removido)' });
        }
        setorGeral = { grupoId: regra.grupoId, rotulo: regra.rotulo, faltando: regra.faltando, avisos };
      }

      return {
        month,
        setorGeral,
        txAdmPadrao: await parameters.valueAt('abl.tx_adm_padrao', month),
        // Teste do Pedro (12/12), item 18: o % sugerido ao marcar NF (parâmetro com vigência; null sem vigência).
        impostoPadrao: await parameters.valueAt('abl.imposto_padrao', month),
        grupos: [...groups.values()].filter((g) => g.active).map((g) => ({ id: g.id, codigo: g.code, nome: g.name })),
        candidatos: rows.sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR')),
      };
    },

    /**
     * NSI-34: prévia do recálculo, sem gravar — o que a tela manda (novo ou alteração) com as áreas de HOJE no cadastro do mês
     * ("Recalcular m²"), a tx adm. digitada ou a padrão; % e valores de cada participante e, na alteração, a diferença para o
     * total cobrado hoje e para o do lançamento original.
     */
    async preview(identity, input, id = null) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const current = id ? await requireActive(id) : null;
      const parsed = await normalize(input, current);
      const names = new Map();
      for (const p of parsed.participantes)
        names.set(p.clienteId, (await clients.getClient(p.clienteId))?.shortName ?? '(cliente removido)');
      const linhas = parsed.result.linhas.map((line) => {
        const p = parsed.participantes.find((x) => x.clienteId === line.clienteId);
        return {
          clienteId: line.clienteId,
          cliente: names.get(line.clienteId),
          area: p.area,
          pctFixo: p.pctFixo,
          participacao: formatarNumeroPtBr(toFixed(mul(line.participacao, ratio(100n)), 2), { casas: 2 }),
          valorBase: reais(line.baseCentavos),
          valorFinal: reais(line.centavos),
        };
      });
      const total = BigInt(parsed.result.totalFinalCentavos);
      const hoje = current ? BigInt(JSON.parse(current.resultado).totalFinalCentavos) : null;
      const original = current ? originalOf(current) : null;
      return {
        txAdm: parsed.txAdm,
        totalFinal: reais(total),
        linhas,
        diferencaHoje: hoje === null ? null : signedReais(total - hoje),
        aCobrar: original === null ? null : signedReais(total - BigInt(original)),
      };
    },

    /** Os lançamentos do mês (ativos e excluídos), com valores e comunicados. */
    async list(identity, month) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      const monthSetup = await effectiveSetup(month);
      const out = [];
      for (const lanc of await store.listByMonth(month)) out.push(await present(lanc, monthSetup));
      let canEdit = false;
      if (await authorizer.can(identity, MODULE, 'edit')) {
        try {
          await competences.assertWritable(month, RATEIO);
          canEdit = true;
        } catch {
          canEdit = false;
        }
      }

      return { month, lancamentos: out, canEdit };
    },

    /** Novo lançamento: número OPS-AAAA-NNNN (DA-34), resultado gravado, trilha. */
    async create(identity, input, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const parsed = await normalize(input, null);
      await competences.assertWritable(parsed.month, RATEIO);
      const year = Number(parsed.data.slice(0, 4));
      // Revisão da E4 (B5): dois lançamentos ao mesmo tempo disputam o número; quem perde tenta de novo uma vez.
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await transaction(async () => {
            await competences.assertWritable(parsed.month, RATEIO); // de novo na transação
            const sequencia = (await store.lastSequence(year)) + 1;
            const lanc = {
              id: newId(),
              numero: `OPS-${year}-${String(sequencia).padStart(4, '0')}`,
              ano: year,
              sequencia,
              mes: parsed.month,
              descricao: parsed.descricao,
              comunicadoTipo: parsed.comunicadoTipo,
              data: parsed.data,
              valorTotalCentavos: parsed.valorTotalCentavos.toString(),
              txAdm: parsed.txAdm,
              grupos: parsed.grupos,
              situacao: ATIVO,
              versao: 1,
              hash: inputHash(parsed.calcInput),
              resultado: JSON.stringify(serialize(parsed.result)),
              totalOriginalCentavos: parsed.result.totalFinalCentavos.toString(),
              criadoEm: clock().toISOString(),
              criadoPor: identity.userId,
            };
            const participantes = withValues(parsed.participantes, parsed.result).map((p, ordem) => ({ id: newId(), ordem, ...p }));
            await store.insert(lanc, participantes);
            await audit.record({
              actorUserId: identity.userId,
              operation: 'create',
              entityType: 'abl-lancamento',
              entityId: lanc.id,
              before: null,
              after: await auditView(lanc, participantes),
              correlationId,
              context: { actorLogin: identity.login },
            });
            return { id: lanc.id, numero: lanc.numero };
          });
        } catch (error) {
          if (!(error instanceof ConcurrencyError) || attempt > 0) throw error;
        }
      }
    },

    /**
     * Altera um lançamento ativo (mesmo número e mês), com a versão lida e justificativa; recalcula. DA-53 (Bruno, aprovação da
     * E4): a alteração vai PELA FILA (quem pede não aprova), para não precisar excluir e relançar; gravar e excluir seguem sem
     * fila (plano da E4). Aprovado, roda de novo: o mês ainda aberto, a mesma versão e o cálculo refeito com o cadastro de então.
     */
    async update(identity, id, input, version, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const current = await requireActive(id);
      if (current.versao !== version) throw new ConcurrencyError();
      await competences.assertWritable(current.mes, RATEIO);
      const justificativa = textOf(input?.justificativa, {
        field: 'justificativa',
        label: 'Informe a justificativa da alteração',
        max: 500,
      });
      const parsed = await normalize(input, current);
      const next = {
        ...current,
        descricao: parsed.descricao,
        comunicadoTipo: parsed.comunicadoTipo,
        data: parsed.data,
        valorTotalCentavos: parsed.valorTotalCentavos.toString(),
        txAdm: parsed.txAdm,
        grupos: parsed.grupos,
        versao: current.versao + 1,
        hash: inputHash(parsed.calcInput),
        resultado: JSON.stringify(serialize(parsed.result)),
        totalOriginalCentavos: originalOf(current),
      };
      const participantes = withValues(parsed.participantes, parsed.result).map((p, ordem) => ({ id: newId(), ordem, ...p }));
      const before = await auditView(current, current.participantes);
      const after = await auditView(next, participantes);
      if (JSON.stringify(before) === JSON.stringify(after)) return { unchanged: true };
      const justified = { ...after, Justificativa: justificativa };
      return applyChange(
        { gate, audit, transaction },
        {
          actorUserId: identity.userId,
          actorLogin: identity.login,
          module: MODULE,
          operation: 'update',
          entityType: 'abl-lancamento',
          entityId: id,
          correlationId,
          approval,
          proposal: {
            label: `Alterar o lançamento ${current.numero} (ABL de ${monthLabel(current.mes)})`,
            lockKey: `abl-lancamento:${id}`,
            before,
            after: justified,
            routing: ROUTING,
            replay: { action: 'update', args: { id, input, version } },
          },
        },
        async () => {
          await competences.assertWritable(current.mes, RATEIO);
          await store.update(next, participantes, version);
          return { before, after: justified, result: { id, versao: next.versao } };
        },
      );
    },

    /** Excluir = marcar com motivo (nada se apaga; o número nunca é reaproveitado). */
    async remove(identity, id, motivo, version, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const current = await requireActive(id);
      if (current.versao !== version) throw new ConcurrencyError();
      await competences.assertWritable(current.mes, RATEIO);
      const reason = textOf(motivo, { field: 'motivo', label: 'Informe o motivo da exclusão', max: 500 });
      return transaction(async () => {
        await competences.assertWritable(current.mes, RATEIO);
        const next = {
          ...current,
          situacao: 'EXCLUIDO',
          motivoExclusao: reason,
          excluidoEm: clock().toISOString(),
          excluidoPor: identity.userId,
          versao: current.versao + 1,
        };
        await store.update(next, current.participantes, version);
        await audit.record({
          actorUserId: identity.userId,
          operation: 'update',
          entityType: 'abl-lancamento',
          entityId: id,
          before: { Número: current.numero, Situação: 'Ativo' },
          after: { Número: current.numero, Situação: 'Excluído', 'Motivo da exclusão': reason },
          correlationId,
          context: { actorLogin: identity.login },
        });
        return { id };
      });
    },

    /**
     * Trava do fechamento (QA da E4 na tela, defeitos 1 e 5): 409 se algum lançamento ativo não confere com o cadastro do mês
     * (o resultado gravado ficou para trás) e, sem nenhum lançamento, 409 pedindo a confirmação "nenhum lançamento neste
     * mês". Passando, devolve o resumo que o gestor vê no pedido.
     */
    async closeCheck(month, { confirmEmpty = false } = {}) {
      const lancamentos = (await store.listByMonth(month)).filter((l) => l.situacao === ATIVO);
      if (lancamentos.length === 0) {
        if (!confirmEmpty) {
          throw new StateConflictError(
            'abl-no-entries',
            `Nenhum lançamento do ABL em ${monthLabel(month)}. Para fechar mesmo assim, confirme "nenhum lançamento neste mês".`,
          );
        }

        return { Lançamentos: 'nenhum (confirmado por quem pediu)', 'Total cobrado': reaisText('0') };
      }

      const monthSetup = await effectiveSetup(month);
      const divergentes = [];
      for (const lanc of lancamentos) if (!(await matchesSetup(lanc, monthSetup))) divergentes.push(lanc.numero);
      if (divergentes.length > 0) {
        throw new StateConflictError(
          'calculation-outdated',
          `O cadastro do ABL de ${monthLabel(month)} mudou depois destes lançamentos: ${divergentes.join(', ')}. Altere esses lançamentos (pela fila) antes de fechar.`,
        );
      }

      const final = lancamentos.reduce((sum, l) => sum + BigInt(JSON.parse(l.resultado).totalFinalCentavos), 0n);
      const total = lancamentos.reduce((sum, l) => sum + BigInt(l.valorTotalCentavos), 0n);
      return {
        Lançamentos: lancamentos.map((l) => `${l.numero} v${l.versao}`).join(', '),
        'Valor dos lançamentos': reaisText(total),
        'Total cobrado': reaisText(final),
        'Cobrado − valor dos lançamentos': reaisText(final - total),
        'Lançamentos conferem com o cadastro do mês': 'Sim',
      };
    },

    /** Para os orçamentos (E6): os lançamentos ativos do mês com o resultado gravado de cada participante (sem identidade). */
    async documentData(month) {
      const groups = await groupsById();
      const out = [];
      for (const lanc of (await store.listByMonth(month)).filter((l) => l.situacao === ATIVO)) {
        const result = JSON.parse(lanc.resultado);
        out.push({
          id: lanc.id,
          numero: lanc.numero,
          descricao: lanc.descricao,
          data: lanc.data,
          valorTotalCentavos: lanc.valorTotalCentavos,
          participantes: lanc.participantes.map((p) => ({
            clienteId: p.clienteId,
            grupo: groups.get(p.grupoId)?.code ?? '',
            area: p.area,
            pctFixo: p.pctFixo,
            emiteNf: p.emiteNf,
            pctImposto: p.pctImposto,
            valorBaseCentavos: p.valorBaseCentavos,
            valorNegociadoCentavos: p.valorNegociadoCentavos,
            valorFinalCentavos: p.valorFinalCentavos,
            participacao: result.linhas.find((l) => l.clienteId === p.clienteId)?.participacao ?? null,
          })),
        });
      }

      return out;
    },

    /** Painel de conferência (E6): lançamento que não confere com o cadastro do mês é ERRO; mês sem lançamento, INFO. */
    async conferenceSignals(month) {
      const lancamentos = (await store.listByMonth(month)).filter((l) => l.situacao === ATIVO);
      if (lancamentos.length === 0) return [{ codigo: 'sem-lancamentos', nivel: 'INFO', texto: 'Nenhum lançamento do ABL no mês.' }];
      const monthSetup = await effectiveSetup(month);
      const out = [{ codigo: 'lancamentos', nivel: 'INFO', texto: `${lancamentos.length} lançamento(s) no mês.` }];
      // NSI-34: área digitada no Setor Geral antes da regra que não bate com a soma dos grupos (vale a soma).
      for (const aviso of monthSetup.avisosSetorGeral ?? []) {
        const name = (await clients.getClient(aviso.clienteId))?.shortName ?? '(cliente removido)';
        out.push({
          codigo: 'setor-geral-diferente',
          nivel: 'ALERTA',
          texto: `${name}: área digitada no Setor Geral (${formatarNumeroPtBr(aviso.digitada, { milhar: true })} m²) não bate com a soma dos grupos (${formatarNumeroPtBr(aviso.soma, { milhar: true })} m²); vale a soma.`,
        });
      }
      for (const lanc of lancamentos) {
        if (!(await matchesSetup(lanc, monthSetup))) {
          out.push({
            codigo: 'lancamento-desatualizado',
            nivel: 'ERRO',
            texto: `${lanc.numero}: o cadastro do mês mudou depois do lançamento.`,
          });
        }

        // Revisão da E6 (B6): alteração pela fila ainda pendente — fechar agora deixaria o pedido sem como ser aprovado (DA-57).
        if (await pendingByLock(`abl-lancamento:${lanc.id}`)) {
          out.push({
            codigo: 'alteracao-pendente',
            nivel: 'ERRO',
            texto: `${lanc.numero}: há uma alteração aguardando aprovação. Aprove ou recuse o pedido antes de fechar.`,
          });
        }
      }

      return out;
    },

    /** DA-49: a foto do mês fechado — lançamentos ativos (com o resultado gravado), áreas vigentes e cadastro do cliente. */
    async snapshotOnClose(month, { userId }) {
      const lancamentos = (await store.listByMonth(month)).filter((l) => l.situacao === ATIVO);
      const monthSetup = await effectiveSetup(month);
      const entradas = {
        month,
        lancamentos: lancamentos.map(({ numero, versao, hash, valorTotalCentavos, txAdm, grupos, participantes }) => ({
          numero,
          versao,
          hash,
          valorTotalCentavos,
          txAdm,
          grupos,
          participantes,
        })),
        areas: monthSetup.areas.map(({ id, vigenciaId, clienteId, grupoId, areaM2, pctFixo, marcadoPorPadrao }) => ({
          id,
          vigenciaId,
          clienteId,
          grupoId,
          areaM2,
          pctFixo,
          marcadoPorPadrao,
        })),
      };
      const divergentes = [];
      for (const lanc of lancamentos) if (!(await matchesSetup(lanc, monthSetup))) divergentes.push(lanc.numero);
      entradas.divergentes = divergentes;
      const hash = hashOf(entradas);
      const snapshot = {
        id: newId(),
        mes: month,
        rateio: RATEIO,
        hash,
        entradas: {
          ...entradas,
          cadastroClientes: await clientRegistryAt(
            clients,
            lancamentos.flatMap((l) => l.participantes.map((p) => p.clienteId)),
            month,
            RATEIO,
          ),
        },
        calculoId: null,
        calculoVersao: null,
        calculoConfere: divergentes.length === 0, // B1: cada lançamento refeito com o cadastro do mês confere com o gravado?
        criadoEm: clock().toISOString(),
        criadoPor: userId,
      };
      await snapshots.insertSnapshot(snapshot);
      await audit.record({
        actorUserId: userId,
        operation: 'create',
        entityType: 'abl-foto-fechamento',
        entityId: month,
        before: null,
        after: {
          Competência: monthLabel(month),
          'Hash da foto': hash,
          Lançamentos: lancamentos.map((l) => `${l.numero} v${l.versao}`).join(', ') || 'nenhum',
        },
        correlationId: `fechamento-${month}-${RATEIO}`,
        context: {},
      });
      return snapshot;
    },
  });
  return service;
}

/** Executor da fila (DA-53): a alteração aprovada roda de novo com o pedido, como quem pediu. */
export const ablLancamentoExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  if (action === 'update') return service.update(identity, args.id, args.input, args.version, request.correlationId, { approval });
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};
