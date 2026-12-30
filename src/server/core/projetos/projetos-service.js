// NSI-36 (PROJETOS/GEP): casos de uso do módulo de projetos (docs/planos/nsi36-projetos-gep.md, seções 2.3 e 6).
// Base (15/12/2026): permissão no servidor (GEP-B1), nada apagado — arquivar e reativar com justificativa (GEP-B3), trilha na
// mesma transação (GEP-B4), versão lida (GEP-B5), sem fila de aprovação (GEP-B6; o SIGA também grava direto, v39.68:71),
// arquivado não se edita (GEP-B7), nome não único (GEP-B8; o código GEP-NNN é que identifica, v39.68:418-421).
// Regras do SIGA v39.68 (30/12/2026): campos, 7 etapas, avanço, fase, status sugerido e manual, diário — contas em ./gep.js.
// Os pesos, os dias sem atualização, a janela da pauta e a assinatura vêm dos parâmetros com vigência (`settings`).
// Toda gravação (etapa, status, diário) sobe a versão do projeto: é ela que protege a gravação concorrente e marca a última
// atualização que o sinaleiro usa.
import { lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { ConcurrencyError, NotFoundError, StateConflictError, ValidationError } from '../shared/errors.js';
import {
  GEP_DIARIO_TIPOS,
  GEP_ETAPAS,
  GEP_PRIORIDADES,
  GEP_STATUS,
  GEP_STATUS_MANUAIS,
  conferirPesos,
  dataBR,
  diaEmSaoPaulo,
  GEP_DIARIO_ABERTOS,
  entregue,
  infoProjeto,
  isIsoDate,
  reais,
  resumoCarteira,
  statusEtapa,
} from './gep.js';

export const PROJETO_SITUACOES = Object.freeze({ ATIVO: 'Ativo', ARQUIVADO: 'Arquivado' });
export const PROJETO_LIMITES = Object.freeze({
  nome: 120,
  descricao: 4000,
  motivoMin: 10,
  motivoMax: 500,
  codigo: 20,
  curto: 120,
  proximaEntrega: 300,
  observacao: 1000,
  diario: 2000,
  statusMotivo: 500,
  // Teto técnico do orçamento (R$ 999 bilhões em centavos): cabe com folga num inteiro exato do JavaScript e no BIGINT.
  centavosMax: 99_999_999_999_999,
});
const FILTROS = Object.freeze(['ATIVO', 'ARQUIVADO', 'TODOS']);
const MODULE = 'projetos';
const ENTITY = 'projeto';
const CODIGO_GEP = /^GEP-(\d+)$/i;

const text = (raw) => (typeof raw === 'string' ? raw.normalize('NFC').trim() : '');
const oneLine = (raw) => text(raw).replace(/\s+/g, ' ');

function parseNome(raw) {
  const nome = oneLine(raw);
  if (!nome) throw new ValidationError('required', 'Informe o nome do projeto.', { field: 'nome' });
  if (nome.length > PROJETO_LIMITES.nome) {
    throw new ValidationError('too-long', `Nome com até ${PROJETO_LIMITES.nome} caracteres.`, { field: 'nome' });
  }

  return nome;
}

function parseTexto(raw, field, max, label, { multiline = false } = {}) {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') {
    throw new ValidationError('invalid-text', `${label}: texto inválido.`, { field });
  }

  const value = multiline ? text(raw) : oneLine(raw);
  if (value.length > max) throw new ValidationError('too-long', `${label} com até ${max} caracteres.`, { field });
  return value || null;
}

const parseDescricao = (raw) => parseTexto(raw, 'descricao', PROJETO_LIMITES.descricao, 'Descrição', { multiline: true });

function parseMotivo(raw) {
  const motivo = text(raw);
  if (motivo.length < PROJETO_LIMITES.motivoMin || motivo.length > PROJETO_LIMITES.motivoMax) {
    throw new ValidationError(
      'invalid-reason',
      `Justificativa com ${PROJETO_LIMITES.motivoMin} a ${PROJETO_LIMITES.motivoMax} caracteres.`,
      { field: 'justificativa' },
    );
  }

  return motivo;
}

function parseData(raw, field, label) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (!isIsoDate(raw)) throw new ValidationError('invalid-date', `${label}: data inválida (AAAA-MM-DD).`, { field });
  return raw;
}

/** Orçamento: texto pt-BR (tela) ou número (planilha) → centavos inteiros (CLAUDE.md: dinheiro em centavos). Vazio = 0. */
export function parseCentavos(raw, field, label) {
  if (raw === undefined || raw === null || raw === '') return 0;
  const lido = lerNumeroPtBr(raw, { tipo: 'reais', negativo: false });
  if (!lido.ok) throw new ValidationError('invalid-money', `${label}: ${lido.erro}`, { field });
  const [inteiro, fracao = ''] = lido.valor.split('.');
  const centavos = Number(inteiro) * 100 + Number(fracao.padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos) || centavos > PROJETO_LIMITES.centavosMax) {
    throw new ValidationError('too-big', `${label}: valor alto demais.`, { field });
  }

  return centavos;
}

function parsePrioridade(raw) {
  if (raw === undefined || raw === null || raw === '') return 'MEDIA'; // padrão do SIGA (v39.68:49)
  if (!Object.hasOwn(GEP_PRIORIDADES, raw)) throw new ValidationError('invalid-priority', 'Prioridade inválida.', { field: 'prioridade' });
  return raw;
}

function parsePct(raw) {
  const pct = typeof raw === 'string' && /^\d{1,3}$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new ValidationError('invalid-pct', 'Percentual de 0 a 100.', { field: 'pct' });
  return pct;
}

export function parseCodigo(raw) {
  const codigo = oneLine(raw).toUpperCase();
  if (!codigo || codigo.length > PROJETO_LIMITES.codigo) {
    throw new ValidationError('invalid-code', `Código com 1 a ${PROJETO_LIMITES.codigo} caracteres.`, { field: 'codigo' });
  }

  return codigo;
}

function assertVersion(version) {
  if (!Number.isInteger(version) || version < 1) {
    throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
  }
}

/** Próximo código GEP-NNN (maior número já usado + 1, como o SIGA). */
export function proximoCodigo(projetos) {
  const max = Math.max(0, ...projetos.map((p) => Number(CODIGO_GEP.exec(p.codigo ?? '')?.[1] ?? 0)));
  return `GEP-${String(max + 1).padStart(3, '0')}`;
}

/** Campos do projeto que a ficha grava (a ordem é a da ficha do SIGA, v39.68:321-327). */
export function parseCampos(input) {
  return {
    nome: parseNome(input?.nome),
    descricao: parseDescricao(input?.descricao),
    area: parseTexto(input?.area, 'area', PROJETO_LIMITES.curto, 'Área / local'),
    responsavel: parseTexto(input?.responsavel, 'responsavel', PROJETO_LIMITES.curto, 'Responsável'),
    patrocinador: parseTexto(input?.patrocinador, 'patrocinador', PROJETO_LIMITES.curto, 'Patrocinador / aprovador'),
    prioridade: parsePrioridade(input?.prioridade),
    inicioPrevisto: parseData(input?.inicioPrevisto, 'inicioPrevisto', 'Início previsto'),
    terminoPrevisto: parseData(input?.terminoPrevisto, 'terminoPrevisto', 'Término previsto'),
    terminoReal: parseData(input?.terminoReal, 'terminoReal', 'Término realizado'),
    orcamentoPrevistoCentavos: parseCentavos(input?.orcamentoPrevisto, 'orcamentoPrevisto', 'Orçamento previsto'),
    orcamentoRealCentavos: parseCentavos(input?.orcamentoReal, 'orcamentoReal', 'Orçamento realizado'),
    proximaEntrega: parseTexto(input?.proximaEntrega, 'proximaEntrega', PROJETO_LIMITES.proximaEntrega, 'Próxima entrega'),
  };
}

export const CAMPOS_PROJETO = Object.freeze(Object.keys(parseCampos({ nome: 'x' })));

export const etapaVazia = () => ({ responsavel: null, inicio: null, fim: null, pct: 0, observacao: null, concluidaEm: null });
/** As 7 etapas de um projeto (a que não tem linha no banco é vazia: projeto da base, antes das regras). */
export const etapasDe = (linhas) =>
  GEP_ETAPAS.map((_, i) => {
    const linha = { ...(linhas.find((e) => e.ordem === i) ?? {}) };
    delete linha.projetoId;
    return { ...etapaVazia(), ...linha, ordem: i };
  });

const etapaTexto = (e) =>
  [
    `${e.pct}%`,
    e.responsavel ? `resp. ${e.responsavel}` : '',
    e.inicio || e.fim ? `${dataBR(e.inicio) || '—'} → ${dataBR(e.fim) || '—'}` : '',
    e.observacao ?? '',
  ]
    .filter(Boolean)
    .join(' · ');

const semVazios = (view) => Object.fromEntries(Object.entries(view).filter(([, v]) => v !== ''));

/** O que vai para a trilha, sem os campos vazios (rótulos em português; o histórico mostra o de → para). */
export const viewProjeto = (p, etapas = null) =>
  semVazios({
    Código: p.codigo ?? '',
    Nome: p.nome,
    Descrição: p.descricao ?? '',
    'Área / local': p.area ?? '',
    Responsável: p.responsavel ?? '',
    'Patrocinador / aprovador': p.patrocinador ?? '',
    Prioridade: GEP_PRIORIDADES[p.prioridade ?? 'MEDIA'],
    'Início previsto': dataBR(p.inicioPrevisto),
    'Término previsto': dataBR(p.terminoPrevisto),
    'Término realizado': dataBR(p.terminoReal),
    'Orçamento previsto': reais(p.orcamentoPrevistoCentavos ?? 0),
    'Orçamento realizado': reais(p.orcamentoRealCentavos ?? 0),
    'Próxima entrega': p.proximaEntrega ?? '',
    'Status manual': p.statusManual ? GEP_STATUS[p.statusManual] : '',
    'Motivo do status': p.statusMotivo ?? '',
    Situação: PROJETO_SITUACOES[p.situacao],
    ...(p.motivoSituacao ? { Justificativa: p.motivoSituacao } : {}),
    ...(etapas ? Object.fromEntries(etapas.map((e, i) => [`Etapa ${GEP_ETAPAS[i].nome}`, etapaTexto(e)])) : {}),
  });

const diarioRotulo = (d) => `Diário · ${GEP_DIARIO_TIPOS[d.tipo]} de ${dataBR(d.data)}`;
const iguais = (a, b, campos) => campos.every((k) => (a[k] ?? null) === (b[k] ?? null));

/** Ordem do SIGA: pelo código, com número (GEP-2 antes de GEP-10); sem código no fim, pelo cadastro. */
export function porCodigo(a, b) {
  const ca = a.projeto.codigo;
  const cb = b.projeto.codigo;
  if (ca && cb) return ca.localeCompare(cb, 'pt-BR', { numeric: true }) || a.projeto.id.localeCompare(b.projeto.id);
  if (ca || cb) return ca ? -1 : 1;
  return a.projeto.criadoEm.localeCompare(b.projeto.criadoEm) || a.projeto.id.localeCompare(b.projeto.id);
}

/**
 * @param {{ store: object, authorizer: object, audit: object, transaction?: Function, clock: () => Date, newId: () => string,
 *           settings: (month: string) => Promise<{ pesos: unknown[], diasSemAtualizar: unknown, janela: unknown,
 *                                                  assinatura: unknown }> }} deps
 *   store: list/get/create/update (projeto, versão otimista), etapasOf/allEtapas/saveEtapa, diarioOf/allDiario/addDiario/
 *   updateDiario. settings: os parâmetros do GEP vigentes no mês (null quando não há valor).
 */
export function createProjetosService({ store, authorizer, audit, transaction = (work) => work(), clock, newId, settings }) {
  const record = (identity, before, after, id, correlationId, operation = 'update') =>
    audit.record({
      actorUserId: identity.userId,
      operation,
      entityType: ENTITY,
      entityId: id,
      before,
      after,
      correlationId,
      context: { actorLogin: identity.login },
    });

  const hoje = () => diaEmSaoPaulo(clock());
  const stamp = (identity) => ({ atualizadoEm: clock().toISOString(), atualizadoPor: identity.userId });
  const inteiroOuNull = (v) => (v === null || v === undefined || v === '' || !Number.isInteger(Number(v)) ? null : Number(v));

  /** Parâmetros do GEP vigentes no dia (pesos conferidos; dias e janela inteiros ou null). */
  async function config(dia) {
    const raw = await settings(dia.slice(0, 7));
    const { pesos, problema } = conferirPesos(raw.pesos);
    return {
      pesos,
      problema,
      diasSemAtualizar: inteiroOuNull(raw.diasSemAtualizar),
      janela: inteiroOuNull(raw.janela),
      assinatura: typeof raw.assinatura === 'string' && raw.assinatura.trim() ? raw.assinatura.trim() : null,
    };
  }

  const montar = (projeto, etapas, diario, dia, cfg) => {
    const x = { projeto, etapas, diario, ultimaAtualizacao: diaEmSaoPaulo(new Date(projeto.atualizadoEm)) };
    x.info = infoProjeto({ ...x, hoje: dia, pesos: cfg.pesos, diasSemAtualizar: cfg.diasSemAtualizar });
    return x;
  };

  async function montarTodos(dia, cfg, filtro) {
    const [projetos, todasEtapas, todoDiario] = await Promise.all([store.list(), store.allEtapas(), store.allDiario()]);
    return projetos.filter(filtro).map((p) =>
      montar(
        p,
        etapasDe(todasEtapas.filter((e) => e.projetoId === p.id)),
        todoDiario.filter((d) => d.projetoId === p.id),
        dia,
        cfg,
      ),
    );
  }

  async function load(id) {
    const projeto = typeof id === 'string' && id ? await store.get(id) : null;
    if (!projeto) throw new NotFoundError();
    return projeto;
  }

  /** Lê de novo dentro da transação e confere a versão (GEP-B5). */
  async function current(id, version) {
    const projeto = await load(id);
    if (projeto.versao !== version) throw new ConcurrencyError();
    return projeto;
  }

  /** Gravação num projeto ativo, com a versão lida: `work(before, bump)`; `bump` sobe a versão e carimba quem e quando. */
  async function mutate(identity, id, input, work) {
    await authorizer.ensure(identity, MODULE, 'edit');
    assertVersion(input?.versao);
    return transaction(async () => {
      const before = await current(id, input.versao);
      if (before.situacao !== 'ATIVO') throw new StateConflictError('archived', 'Projeto arquivado não é alterado. Reative antes.');
      return work(before, (after) => ({ ...after, versao: before.versao + 1, ...stamp(identity) }));
    });
  }

  async function changeSituation(identity, id, input, correlationId, { from, to }) {
    await authorizer.ensure(identity, MODULE, 'edit');
    assertVersion(input?.versao);
    const motivo = parseMotivo(input?.justificativa);
    return transaction(async () => {
      const before = await current(id, input.versao);
      if (before.situacao !== from) {
        throw new StateConflictError(
          'invalid-state',
          to === 'ARQUIVADO' ? 'O projeto já está arquivado.' : 'O projeto não está arquivado.',
        );
      }

      const after = { ...before, situacao: to, motivoSituacao: motivo, versao: before.versao + 1, ...stamp(identity) };
      await store.update(after, before.versao);
      await record(identity, viewProjeto(before), viewProjeto(after), id, correlationId);
      return after;
    });
  }

  /** Grava o diário e sobe a versão do projeto, com a trilha do registro. */
  async function diarioMuda(identity, id, input, correlationId, diarioId, change) {
    return mutate(identity, id, input, async (before, bump) => {
      const d = (await store.diarioOf(id)).find((z) => z.id === diarioId);
      if (!d) throw new NotFoundError('Registro do diário não encontrado.');
      if (d.anuladoEm) throw new StateConflictError('annulled', 'Registro anulado não muda.');
      const { novo, antes, depois } = change(d);
      await store.updateDiario(novo);
      const after = bump(before);
      await store.update(after, before.versao);
      await record(identity, { [diarioRotulo(d)]: antes }, { [diarioRotulo(d)]: depois }, id, correlationId);
      return { projeto: after };
    });
  }

  return Object.freeze({
    /**
     * Carteira (painel, quadro, lista, cronograma): filtro de situação, busca (código, nome, área, responsável) e filtros do
     * SIGA (status, responsável, área, prioridade; v39.68:115-124). Ordem pelo código, como o SIGA.
     */
    async list(identity, filtros = {}) {
      await authorizer.ensure(identity, MODULE, 'view');
      const { situacao = 'ATIVO', busca = '', status = '', responsavel = '', area = '', prioridade = '' } = filtros;
      if (!FILTROS.includes(situacao)) throw new ValidationError('invalid-filter', 'Filtro de situação inválido.', { field: 'situacao' });
      if (status && !Object.hasOwn(GEP_STATUS, status))
        throw new ValidationError('invalid-filter', 'Filtro de status inválido.', { field: 'status' });
      if (prioridade && !Object.hasOwn(GEP_PRIORIDADES, prioridade)) {
        throw new ValidationError('invalid-filter', 'Filtro de prioridade inválido.', { field: 'prioridade' });
      }

      for (const [field, value] of Object.entries({ busca, responsavel, area })) {
        if (typeof value !== 'string' || value.length > PROJETO_LIMITES.curto) {
          throw new ValidationError('too-long', 'Filtro longo demais.', { field });
        }
      }

      const termo = oneLine(busca).toLocaleLowerCase('pt-BR');
      const dia = hoje();
      const cfg = await config(dia);
      const todos = await montarTodos(dia, cfg, (p) => situacao === 'TODOS' || p.situacao === situacao);
      const itens = todos
        .filter((x) => !status || x.info.status === status)
        .filter((x) => !responsavel || x.projeto.responsavel === responsavel)
        .filter((x) => !area || x.projeto.area === area)
        .filter((x) => !prioridade || x.projeto.prioridade === prioridade)
        .filter(
          (x) =>
            !termo ||
            [x.projeto.codigo, x.projeto.nome, x.projeto.area, x.projeto.responsavel]
              .filter(Boolean)
              .join(' ')
              .toLocaleLowerCase('pt-BR')
              .includes(termo),
        )
        .sort(porCodigo);
      const unicos = (campo) =>
        [...new Set(todos.map((x) => x.projeto[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      return {
        hoje: dia,
        itens,
        // Os indicadores contam a carteira da situação escolhida, sem os outros filtros: clicar num deles filtra (v39.68:126).
        resumo: resumoCarteira(todos),
        opcoes: { responsaveis: unicos('responsavel'), areas: unicos('area') },
        problemaPesos: cfg.problema,
        podeCriar: await authorizer.can(identity, MODULE, 'create'),
      };
    },

    /** A ficha: projeto, etapas (com a situação de cada uma), diário e o que quem pede pode fazer. */
    async get(identity, id) {
      await authorizer.ensure(identity, MODULE, 'view');
      const projeto = await load(id);
      const dia = hoje();
      const cfg = await config(dia);
      const x = montar(projeto, etapasDe(await store.etapasOf(id)), await store.diarioOf(id), dia, cfg);
      return {
        ...x,
        hoje: dia,
        statusEtapas: x.etapas.map((e) => statusEtapa(e, dia)),
        pesos: cfg.pesos,
        problemaPesos: cfg.problema,
        podeEditar: await authorizer.can(identity, MODULE, 'edit'),
      };
    },

    /** Novo projeto: o código é o próximo GEP-NNN; só o nome é obrigatório (o SIGA cria só com o nome, v39.68:418-421). */
    async create(identity, input, correlationId) {
      await authorizer.ensure(identity, MODULE, 'create');
      const campos = parseCampos(input);
      const now = clock().toISOString();
      return transaction(async () => {
        const projeto = {
          id: newId(),
          codigo: proximoCodigo(await store.list()),
          ...campos,
          statusManual: null,
          statusMotivo: null,
          situacao: 'ATIVO',
          motivoSituacao: null,
          versao: 1,
          criadoEm: now,
          criadoPor: identity.userId,
          atualizadoEm: now,
          atualizadoPor: identity.userId,
        };
        await store.create(projeto);
        await record(identity, null, viewProjeto(projeto), projeto.id, correlationId, 'create');
        return projeto;
      });
    },

    /** Campos da ficha, com a versão lida. Sem mudança → { unchanged: true }. Arquivado não se edita (GEP-B7). */
    async update(identity, id, input, correlationId) {
      const campos = parseCampos(input);
      return mutate(identity, id, input, async (before, bump) => {
        if (iguais(before, campos, CAMPOS_PROJETO)) return { unchanged: true, projeto: before };
        const after = bump({ ...before, ...campos });
        await store.update(after, before.versao);
        await record(identity, viewProjeto(before), viewProjeto(after), id, correlationId);
        return { projeto: after };
      });
    },

    /**
     * Status manual (v39.68:373-378): uma das situações da ficha do SIGA, com motivo obrigatório (DA-88). Vazio volta ao
     * automático. Projeto entregue fica Concluído (o sinaleiro manda) e o manual não é aceito.
     */
    async setStatus(identity, id, input, correlationId) {
      const statusManual = input?.statusManual || null;
      if (statusManual !== null && !GEP_STATUS_MANUAIS.includes(statusManual)) {
        throw new ValidationError('invalid-status', 'Status inválido.', { field: 'statusManual' });
      }

      const motivo = statusManual ? parseTexto(input?.motivo, 'motivo', PROJETO_LIMITES.statusMotivo, 'Motivo do status') : null;
      if (statusManual && !motivo) throw new ValidationError('required', 'Informe o motivo do status.', { field: 'motivo' });
      return mutate(identity, id, input, async (before, bump) => {
        if (statusManual && entregue(etapasDe(await store.etapasOf(id)))) {
          throw new StateConflictError('delivered', 'Projeto entregue fica Concluído: o status manual não vale.');
        }

        const novo = { statusManual, statusMotivo: motivo };
        if (iguais(before, novo, ['statusManual', 'statusMotivo'])) return { unchanged: true, projeto: before };
        const after = bump({ ...before, ...novo });
        await store.update(after, before.versao);
        await record(identity, viewProjeto(before), viewProjeto(after), id, correlationId);
        return { projeto: after };
      });
    },

    /**
     * Uma etapa (v39.68:380-397): responsável, início, fim, % e observação. Concluir (100%) conclui as anteriores; virou
     * entregue → término realizado (se vazio) e o status manual sai; deixou de ser → "reaberto" fica na trilha.
     */
    async setEtapa(identity, id, ordem, input, correlationId) {
      if (!Number.isInteger(ordem) || ordem < 0 || ordem >= GEP_ETAPAS.length) throw new NotFoundError('Etapa não encontrada.');
      const nova = {
        responsavel: parseTexto(input?.responsavel, 'responsavel', PROJETO_LIMITES.curto, 'Responsável da etapa'),
        inicio: parseData(input?.inicio, 'inicio', 'Início da etapa'),
        fim: parseData(input?.fim, 'fim', 'Fim da etapa'),
        pct: parsePct(input?.pct),
        observacao: parseTexto(input?.observacao, 'observacao', PROJETO_LIMITES.observacao, 'Observação', { multiline: true }),
      };
      return mutate(identity, id, input, async (before, bump) => {
        const etapas = etapasDe(await store.etapasOf(id));
        if (iguais(etapas[ordem], nova, Object.keys(nova))) return { unchanged: true, projeto: before };
        const { depois, after, evento } = aplicarEtapas(before, etapas, { [ordem]: nova }, hoje(), bump);
        for (const [k, e] of depois.entries()) {
          if (JSON.stringify(e) !== JSON.stringify(etapas[k])) await store.saveEtapa(id, k, e);
        }

        await store.update(after, before.versao);
        await record(identity, viewProjeto(before, etapas), { ...viewProjeto(after, depois), ...evento }, id, correlationId);
        return { projeto: after };
      });
    },

    /** Novo registro no diário (v39.68:399-406): tipo, data (padrão hoje) e texto. */
    async addDiario(identity, id, input, correlationId) {
      const tipo = input?.tipo;
      if (!Object.hasOwn(GEP_DIARIO_TIPOS, tipo))
        throw new ValidationError('invalid-type', 'Tipo de registro inválido.', { field: 'tipo' });
      const texto = parseTexto(input?.texto, 'texto', PROJETO_LIMITES.diario, 'Registro', { multiline: true });
      if (!texto) throw new ValidationError('required', 'Escreva o registro.', { field: 'texto' });
      const data = parseData(input?.data, 'data', 'Data do registro') ?? hoje();
      return mutate(identity, id, input, async (before, bump) => {
        const entrada = novoDiario({
          id: newId(),
          projetoId: id,
          data,
          tipo,
          texto,
          criadoEm: clock().toISOString(),
          criadoPor: identity.userId,
        });
        await store.addDiario(entrada);
        const after = bump(before);
        await store.update(after, before.versao);
        await record(identity, { [diarioRotulo(entrada)]: '' }, { [diarioRotulo(entrada)]: texto }, id, correlationId);
        return { projeto: after, registro: entrada };
      });
    },

    /** Marca risco/pendência como resolvido, ou reabre (v39.68:408-412). Registro anulado não muda. */
    resolverDiario: (identity, id, diarioId, input, correlationId) =>
      diarioMuda(identity, id, input, correlationId, diarioId, (d) => {
        if (!GEP_DIARIO_ABERTOS.includes(d.tipo)) {
          throw new StateConflictError('not-resolvable', 'Só risco e pendência se marcam como resolvidos.');
        }

        const resolvidoEm = d.resolvidoEm ? null : hoje();
        const estado = (r) => (r ? `resolvido em ${dataBR(r)}` : 'em aberto');
        return { novo: { ...d, resolvidoEm }, antes: estado(d.resolvidoEm), depois: estado(resolvidoEm) };
      }),

    /** Anula um registro do diário com justificativa (DA-88: no SIGA ele é apagado, v39.68:413-417). Continua visível. */
    async anularDiario(identity, id, diarioId, input, correlationId) {
      const motivo = parseMotivo(input?.justificativa);
      return diarioMuda(identity, id, input, correlationId, diarioId, (d) => ({
        novo: { ...d, anuladoEm: clock().toISOString(), anuladoPor: identity.userId, motivoAnulacao: motivo },
        antes: d.texto,
        depois: `anulado: ${motivo}`,
      }));
    },

    /** Arquivar (nada é apagado), com justificativa (GEP-B3). */
    archive: (identity, id, input, correlationId) =>
      changeSituation(identity, id, input, correlationId, { from: 'ATIVO', to: 'ARQUIVADO' }),

    /** Reativar um arquivado, com justificativa (GEP-B3). */
    reactivate: (identity, id, input, correlationId) =>
      changeSituation(identity, id, input, correlationId, { from: 'ARQUIVADO', to: 'ATIVO' }),

    /** Existe? (histórico; sem identidade: quem chama já autorizou). */
    async exists(id) {
      return typeof id === 'string' && id !== '' && (await store.get(id)) !== null;
    },

    /** Para as saídas e a importação (quem chama já autorizou): a carteira ativa montada e os parâmetros do dia. */
    async carteira() {
      const dia = hoje();
      const cfg = await config(dia);
      const itens = (await montarTodos(dia, cfg, (p) => p.situacao === 'ATIVO')).sort(porCodigo);
      return { hoje: dia, cfg, itens };
    },
  });
}

export const novoDiario = (campos) => ({
  resolvidoEm: null,
  anuladoEm: null,
  anuladoPor: null,
  motivoAnulacao: null,
  ...campos,
});

/**
 * Aplica mudanças de etapas (`mudancas`: ordem → campos novos) com as regras do SIGA (v39.68:383-391): concluída ganha a data
 * (mantém a antiga), concluir conclui as anteriores, entregue → término realizado (se vazio) e sem status manual. Usado pela
 * ficha e pela importação da planilha.
 */
export function aplicarEtapas(before, etapas, mudancas, dia, bump) {
  const depois = etapas.map((e) => ({ ...e }));
  for (const [chave, nova] of Object.entries(mudancas)) {
    const ordem = Number(chave);
    const antes = depois[ordem];
    const junta = { ...antes, ...nova };
    depois[ordem] = { ...junta, concluidaEm: junta.pct >= 100 ? (antes.concluidaEm ?? dia) : null };
    if (junta.pct >= 100) {
      for (let k = 0; k < ordem; k += 1)
        if (depois[k].pct < 100) depois[k] = { ...depois[k], pct: 100, concluidaEm: depois[k].concluidaEm ?? dia };
    }
  }

  const era = entregue(etapas);
  const ficou = entregue(depois);
  const projeto = !era && ficou ? { ...before, terminoReal: before.terminoReal ?? dia, statusManual: null, statusMotivo: null } : before;
  const evento =
    !era && ficou ? { Evento: 'Projeto concluído (entrega e encerramento)' } : era && !ficou ? { Evento: 'Projeto reaberto' } : {};
  return { depois, after: bump(projeto), evento };
}
