// NSI-36 (SIGA v39.68): saídas e importação do GEP. Pauta semanal (tela, texto para WhatsApp e .eml para baixar; nada é
// enviado), resumo mensal em PDF, planilha no layout GEP e importação da planilha com prévia (gep-importacao.js).
// Permissões: "Projetos × ver" para as saídas; importar pede "criar" e "editar" (cria projetos e altera os existentes).
import { StateConflictError, ValidationError } from '../shared/errors.js';
import { pautaSemanal, textoPauta, textoProjeto } from './gep.js';
import { planejarImportacao } from './gep-importacao.js';
import { emlPauta, modeloPlanilha, modeloResumoMensal, pautaParaTela } from './gep-saidas.js';
import { etapasDe, novoDiario, viewProjeto } from './projetos-service.js';

const MODULE = 'projetos';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Planilha em base64 no corpo JSON (até 4 MB de corpo, como a carga do SIGA): ~3 MB de arquivo. */
export const ARQUIVO_MAX_BASE64 = 4_000_000;

/**
 * @param {{ projetos: object, store: object, authorizer: object, audit: object, transaction?: Function, clock: () => Date,
 *           newId: () => string, readWorkbook: (buffer: Buffer) => { nomes: string[], abas: object },
 *           renderWorkbook: (model: object) => Buffer, renderPdf: (model: object) => Promise<Buffer> }} deps
 */
export function createGepArquivosService({
  projetos,
  store,
  authorizer,
  audit,
  transaction = (work) => work(),
  clock,
  newId,
  readWorkbook,
  renderWorkbook,
  renderPdf,
}) {
  async function pautaDoDia() {
    const { hoje, cfg, itens } = await projetos.carteira();
    if (cfg.janela === null) {
      throw new StateConflictError('no-window', 'Defina a janela da pauta em Parâmetros (Projetos: "entregas nos próximos dias").');
    }

    const grupos = pautaSemanal(itens, { hoje, janela: cfg.janela, diasSemAtualizar: cfg.diasSemAtualizar });
    return { hoje, grupos, texto: textoPauta(grupos, { hoje, assinatura: cfg.assinatura }) };
  }

  function lerArquivo(input) {
    const arquivo = input?.arquivo;
    if (typeof arquivo !== 'string' || !arquivo || arquivo.length > ARQUIVO_MAX_BASE64 || !/^[A-Za-z0-9+/]+=*$/.test(arquivo)) {
      throw new ValidationError('invalid-file', 'Envie a planilha GEP (.xlsx) com até 3 MB.', { field: 'arquivo' });
    }

    const nome = typeof input?.nome === 'string' ? input.nome.replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 120) : '';
    try {
      return { nome: nome || 'planilha.xlsx', planilha: readWorkbook(Buffer.from(arquivo, 'base64')) };
    } catch {
      throw new ValidationError('invalid-file', 'O arquivo não é uma planilha que o Pulso consiga ler.', { field: 'arquivo' });
    }
  }

  /** Todos os projetos (ativos e arquivados), montados para a importação comparar. */
  async function carteiraCompleta() {
    const [lista, etapas, diario] = await Promise.all([store.list(), store.allEtapas(), store.allDiario()]);
    return lista.map((projeto) => ({
      projeto,
      etapas: etapasDe(etapas.filter((e) => e.projetoId === projeto.id)),
      diario: diario.filter((d) => d.projetoId === projeto.id),
    }));
  }

  const resumoPlano = (nome, plano) => ({
    arquivo: nome,
    abas: plano.abas,
    novos: plano.itens.filter((i) => i.novo).length,
    atualizados: plano.itens.filter((i) => !i.novo && i.mudancas.length).length,
    semMudanca: plano.itens.filter((i) => !i.novo && !i.mudancas.length).length,
    itens: plano.itens.map((i) => ({ codigo: i.codigo, nome: i.nome, novo: i.novo, mudancas: i.mudancas, marcouAte: i.marcouAte })),
    avisos: plano.avisos,
    erros: plano.erros,
    errosOcultos: plano.errosOcultos,
  });

  async function aplicarItem(identity, item, hoje, arquivo, correlationId) {
    const agora = clock().toISOString();
    const evento = { Evento: `Importado da planilha ${arquivo}` };
    const novaEtapa = (antiga, mudanca) => {
      const e = { ...antiga, ...mudanca };
      if (mudanca.pct !== undefined) e.concluidaEm = mudanca.pct >= 100 ? (antiga.concluidaEm ?? hoje) : antiga.concluidaEm;
      return e;
    };

    const registrarRisco = async (projetoId) =>
      item.riscoNovo &&
      store.addDiario(
        novoDiario({
          id: newId(),
          projetoId,
          data: hoje,
          tipo: 'RISCO',
          texto: item.riscoNovo,
          criadoEm: agora,
          criadoPor: identity.userId,
        }),
      );

    if (item.novo) {
      const projeto = {
        id: newId(),
        codigo: item.codigo,
        nome: item.nome,
        descricao: null,
        area: null,
        responsavel: null,
        patrocinador: null,
        prioridade: 'MEDIA',
        inicioPrevisto: null,
        terminoPrevisto: null,
        terminoReal: null,
        orcamentoPrevistoCentavos: 0,
        orcamentoRealCentavos: 0,
        proximaEntrega: null,
        ...item.campos,
        statusManual: item.status?.statusManual ?? null,
        statusMotivo: item.status?.statusMotivo ?? null,
        situacao: 'ATIVO',
        motivoSituacao: null,
        versao: 1,
        criadoEm: agora,
        criadoPor: identity.userId,
        atualizadoEm: agora,
        atualizadoPor: identity.userId,
      };
      await store.create(projeto);
      const etapas = etapasDe([]).map((e, i) => (item.etapas[i] ? novaEtapa(e, item.etapas[i]) : e));
      for (const [i, e] of etapas.entries()) if (item.etapas[i]) await store.saveEtapa(projeto.id, i, e);
      await registrarRisco(projeto.id);
      await audit.record({
        actorUserId: identity.userId,
        operation: 'create',
        entityType: 'projeto',
        entityId: projeto.id,
        before: null,
        after: { ...viewProjeto(projeto, etapas), ...evento },
        correlationId,
        context: { actorLogin: identity.login, importacao: arquivo },
      });
      return;
    }

    if (!item.mudancas.length) return;
    const before = await store.get(item.id);
    const etapas = etapasDe(await store.etapasOf(item.id));
    const depois = etapas.map((e, i) => (item.etapas[i] ? novaEtapa(e, item.etapas[i]) : e));
    const after = {
      ...before,
      ...item.campos,
      ...(item.status ?? {}),
      versao: before.versao + 1,
      atualizadoEm: agora,
      atualizadoPor: identity.userId,
    };
    for (const [i, e] of depois.entries()) if (item.etapas[i]) await store.saveEtapa(item.id, i, e);
    await store.update(after, before.versao);
    await registrarRisco(item.id);
    await audit.record({
      actorUserId: identity.userId,
      operation: 'update',
      entityType: 'projeto',
      entityId: item.id,
      before: viewProjeto(before, etapas),
      after: { ...viewProjeto(after, depois), ...evento, ...(item.riscoNovo ? { 'Diário · Risco importado': item.riscoNovo } : {}) },
      correlationId,
      context: { actorLogin: identity.login, importacao: arquivo },
    });
  }

  return Object.freeze({
    /** Pauta da reunião semanal (tela e texto para copiar no WhatsApp). */
    async pauta(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      const { hoje, grupos, texto } = await pautaDoDia();
      return { hoje, grupos: pautaParaTela(grupos), texto };
    },

    /** A pauta em .eml (rascunho sem destinatário): quem baixa escolhe para quem mandar. */
    async pautaEml(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      const { hoje, texto } = await pautaDoDia();
      return emlPauta(texto, hoje);
    },

    /** Texto de um projeto para WhatsApp (v39.68:428-434). */
    async textoProjeto(identity, id) {
      const ficha = await projetos.get(identity, id);
      return { texto: textoProjeto(ficha) };
    },

    /** Resumo mensal em PDF (padrão: o mês de hoje). */
    async resumoPdf(identity, mes) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (mes !== undefined && mes !== null && mes !== '' && !MONTH.test(mes)) {
        throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      }

      const { hoje, cfg, itens } = await projetos.carteira();
      const modelo = modeloResumoMensal({
        hoje,
        itens,
        mes: mes || hoje.slice(0, 7),
        janela: cfg.janela,
        diasSemAtualizar: cfg.diasSemAtualizar,
      });
      return { nomeArquivo: modelo.nomeArquivo, conteudo: await renderPdf(modelo) };
    },

    /** Planilha no layout GEP (a carteira ativa). */
    async planilha(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      const { hoje, cfg, itens } = await projetos.carteira();
      const modelo = modeloPlanilha({ hoje, itens, pesos: cfg.pesos, diasSemAtualizar: cfg.diasSemAtualizar });
      return { nomeArquivo: modelo.nomeArquivo, conteudo: renderWorkbook(modelo) };
    },

    /** Prévia da importação: o que cada projeto ganharia. Nada é gravado. */
    async previaImportacao(identity, input) {
      await authorizer.ensure(identity, MODULE, 'create');
      await authorizer.ensure(identity, MODULE, 'edit');
      const { nome, planilha } = lerArquivo(input);
      const hoje = (await projetos.carteira()).hoje;
      return resumoPlano(nome, planejarImportacao(planilha, await carteiraCompleta(), hoje));
    },

    /** Importa: refaz o plano dentro da transação (com o que está gravado agora) e grava. Erro na planilha impede tudo. */
    async importar(identity, input, correlationId) {
      await authorizer.ensure(identity, MODULE, 'create');
      await authorizer.ensure(identity, MODULE, 'edit');
      const { nome, planilha } = lerArquivo(input);
      const hoje = (await projetos.carteira()).hoje;
      return transaction(async () => {
        const plano = planejarImportacao(planilha, await carteiraCompleta(), hoje);
        if (plano.erros.length) {
          throw new ValidationError(
            'invalid-sheet',
            `A planilha tem ${plano.erros.length + plano.errosOcultos} erro(s): corrija e envie de novo.`,
            {
              field: 'arquivo',
            },
          );
        }

        for (const item of plano.itens) await aplicarItem(identity, item, hoje, nome, correlationId);
        return resumoPlano(nome, plano);
      });
    },
  });
}
