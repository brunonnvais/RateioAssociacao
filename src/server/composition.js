// Raiz de composição: liga Prisma/MySQL, repositórios, casos de uso e rotas HTTP. Nenhuma regra de negócio aqui.
// Base: PeopleFlow v21 (login, acesso, trilha, fila de aprovação e usuários), sem os módulos de RH.
import { createPrismaContext } from './adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from './adapters/prisma/prisma-access-store.js';
import { createPrismaCredentialStore } from './adapters/prisma/prisma-credential-store.js';
import { createPrismaAuditStore } from './adapters/prisma/prisma-audit-store.js';
import { createPrismaApprovalStore } from './adapters/prisma/prisma-approval-store.js';
import { createJwtSessions } from './adapters/auth/jwt-sessions.js';
import { createAttemptLimiter } from './core/auth/attempt-limiter.js';
import { createDisabledLimiter, createProgressiveDelay } from './core/auth/progressive-delay.js';
import { createAuthenticationService } from './core/auth/authentication-service.js';
import { createCurrentUserReader } from './core/auth/current-user.js';
import { createAccountService } from './core/auth/account-service.js';
import { createAuthorizer, unionOfActiveProfiles } from './core/access/authorizer.js';
import { accessAdminExecutor, createAccessAdminService } from './core/access/access-admin-service.js';
import { createProfileListService } from './core/access/profile-list.js';
import { createProfileHistoryService } from './core/access/profile-history.js';
import { createAuditTrail } from './core/audit/audit-trail.js';
import { createMonthAuthors } from './core/competences/month-authors.js';
import { createApprovalService } from './core/approvals/approval-service.js';
import { createApprovalQueueGate } from './core/approvals/approval-queue-gate.js';
import { createApprovalListService } from './core/approvals/approval-list-service.js';
import { createUserAdminService, userAdminExecutor } from './core/users/user-admin-service.js';
import { createUserDirectory } from './user-directory.js';
import { createPrismaCompetenceStore, createPrismaParameterStore, createPrismaRegistryStore } from './adapters/prisma/prisma-e1-stores.js';
import { createRegistryService, registryExecutor } from './core/registry/registry-service.js';
import { createParametersService, parametersExecutor } from './core/parameters/parameters-service.js';
import { competencesExecutor, createCompetencesService, listClosedMonths } from './core/competences/competences-service.js';
import { createFlatHistoryService } from './core/audit/flat-history.js';
import { SETOR_GERAL_KEYS, setorGeralRule } from './core/abl/setor-geral.js';
import { clientMergeExecutor, createClientMergeService } from './core/registry/client-merge.js';
import { createPrismaClientMergeStore } from './adapters/prisma/prisma-client-merge-store.js';
import { createClientMergeRoutes } from './http/client-merge-routes.js';
import { randomUUID } from 'node:crypto';
import { createProjetosService } from './core/projetos/projetos-service.js';
import { GEP_ETAPAS } from './core/projetos/gep.js';
import { createPrismaProjetosStore } from './adapters/prisma/prisma-projetos-store.js';
import { createProjetosRoutes } from './http/projetos-routes.js';
import { createApp } from './http/app.js';
import { createProfileRoutes } from './http/profile-routes.js';
import { createApprovalRoutes } from './http/approval-routes.js';
import { createUserRoutes } from './http/user-routes.js';
import { createE1Routes } from './http/e1-routes.js';
import { createG3Routes } from './http/g3-routes.js';
import { createG3SetupService, createSetupService, g3SetupExecutor } from './core/g3/setup-service.js';
import { createPrismaG1G2EntriesStore } from './adapters/prisma/prisma-g1g2-stores.js';
import { createG1G2EntriesService } from './core/g1g2/entries-service.js';
import { createG1G2CalcService } from './core/g1g2/calc-service.js';
import { createG1G2Routes } from './http/g1g2-routes.js';
import { createPrismaAblStore } from './adapters/prisma/prisma-abl-stores.js';
import { ablLancamentoExecutor, createAblLancamentosService } from './core/abl/lancamentos-service.js';
import { createAblRoutes } from './http/abl-routes.js';
import { createPrismaG3CalcStore, createPrismaG3EntriesStore, createPrismaG3SetupStore } from './adapters/prisma/prisma-g3-stores.js';
import { createG3CalcService } from './core/g3/calc-service.js';
import { createG3EntriesService } from './core/g3/entries-service.js';
import { createPrismaGeradorEntriesStore, createPrismaLixoEntriesStore } from './adapters/prisma/prisma-e5-stores.js';
import { createGeradorEntriesService } from './core/gerador/entries-service.js';
import { createGeradorCalcService } from './core/gerador/calc-service.js';
import { createLixoEntriesService } from './core/lixo/entries-service.js';
import { createLixoCalcService } from './core/lixo/calc-service.js';
import { createE5Routes } from './http/e5-routes.js';
import { cargaSigaExecutor, createCargaSigaService } from './core/carga-siga/carga-service.js';
import { createCargaSigaRoutes } from './http/carga-siga-routes.js';
import { createE6Routes } from './http/e6-routes.js';
import { createEmissionService, emissionExecutor } from './core/emissions/emission-service.js';
import { createDocumentBuilders } from './core/documents/builders.js';
import { renderDocumentPdf } from './adapters/pdf/document-pdf.js';
import { loadDocumentLogo } from './adapters/pdf/document-logo.js';
import { renderWorkbook } from './adapters/xlsx/workbook.js';
import { readWorkbook } from './adapters/xlsx/read-workbook.js';
import { renderGepResumoPdf } from './adapters/pdf/projetos-pdf.js';
import { createGepArquivosService } from './core/projetos/gep-arquivos-service.js';
import { createSpreadsheetBuilders } from './core/spreadsheets/builders.js';
import { cryptoShuffle } from './adapters/crypto-shuffle.js';
import { createPrismaDocumentStore } from './adapters/prisma/prisma-e5-stores.js';

import { createConferenceService, shareFromList } from './core/conference/conference-service.js';
import { calculateG3 } from './core/g3/calculation.js';
import { calculateG1G2 } from './core/g1g2/calculation.js';
import { calculateGerador } from './core/gerador/calculation.js';
import { calculateLixo } from './core/lixo/calculation.js';

/**
 * @param {{ prisma: object, logger: object,
 *           config: { environment: string, version?: string|null, trustProxy: string, documentLogo?: string|null,
 *                     auth: { jwtSecret: string, sessionMinutes: number, maxSessionHours: number, publicOrigin: string|null,
 *                             loginLimitPerIp?: number } } }} deps
 */
export function composeApp({ prisma, logger, config }) {
  const context = createPrismaContext(prisma);
  const accessStore = createPrismaAccessStore(context);
  const credentials = createPrismaCredentialStore(context);
  // União das permissões dos perfis ativos da pessoa (base: PeopleFlow P-47).
  const authorizer = createAuthorizer({ store: accessStore, combineProfiles: unionOfActiveProfiles });
  const auditReader = createPrismaAuditStore(context);
  const audit = createAuditTrail({ store: auditReader });
  const users = createUserDirectory({ accessStore, credentials });
  const transaction = context.transaction;

  // Dupla aprovação (K06): toda gravação de usuários e perfis vira pedido; outra pessoa aprova.
  const approvalStore = createPrismaApprovalStore(context);
  // E9.4.1 (DA-83): na homologação, com PULSO_HOMOLOG_AUTOAPROVACAO=1, quem pediu pode aprovar (nunca em produção: config.js).
  const approvals = createApprovalService({
    store: approvalStore,
    users,
    authorizer,
    audit,
    transaction,
    selfApproval: config.selfApproval === true,
  });
  const gate = createApprovalQueueGate({ approvals });
  const readUser = createCurrentUserReader({ accessStore, credentials, authorizer });

  const adminService = createAccessAdminService({ store: accessStore, authorizer, gate, audit, transaction, users });
  approvals.registerExecutor('access-profiles', accessAdminExecutor(adminService));

  // Relógio das regras de senha (90 dias, validade da provisória). Sempre o real: não há data simulada no Pulso.
  const passwordClock = () => new Date();
  // A troca de senha altera o cadastro do usuário: vai para a trilha (sem a senha nem o hash).
  const accountService = createAccountService({
    credentials,
    clock: passwordClock,
    audit,
    transaction,
    limiter: createAttemptLimiter({ maxAttempts: 5 }), // senha atual errada na troca (e na confirmação, E9): por usuário
  });
  const userService = createUserAdminService({
    accessStore,
    credentials,
    authorizer,
    gate,
    audit,
    transaction,
    clock: passwordClock,
    // E9 (revisão de 07/11/2026, 1.1): quem gera a senha provisória de outra pessoa confirma a própria senha antes.
    confirmPassword: (identity, password) => accountService.confirmPassword(identity, password),
  });
  approvals.registerExecutor('users', userAdminExecutor(userService));

  // E1: cadastros, parâmetros com vigência e competência. Gravações pela mesma fila (cadastro, parametros, competencia).
  const registryStore = createPrismaRegistryStore(context);
  const e1 = { authorizer, gate, audit, transaction };
  const competenceStore = createPrismaCompetenceStore(context);
  const ablStore = createPrismaAblStore(context); // também lido no pedido de fechamento (quem lançou o ABL do mês)
  // DA-47: o cadastro do cliente não reescreve mês fechado (os meses vêm da competência).
  const registry = createRegistryService({ store: registryStore, closedMonths: () => listClosedMonths(competenceStore), ...e1 });
  // NSI-231 (item 2): unir um cadastro duplicado no que fica — pedido de cadastro (ação "merge"), pela mesma fila de clientes.
  const clientMerge = createClientMergeService({ refs: createPrismaClientMergeStore(context), ...e1 });
  const registryReplay = registryExecutor(registry);
  const mergeReplay = clientMergeExecutor(clientMerge);
  approvals.registerExecutor('clients', (request, approval) =>
    request.replay?.action === 'merge' ? mergeReplay(request, approval) : registryReplay(request, approval),
  );
  const competences = createCompetencesService({
    store: competenceStore,
    clients: registryStore,
    // Fechamento pendente congela os ajustes do rateio (DA-42, achado A2 da revisão).
    pendingByLock: (lockKey) => approvalStore.findPendingByLock(lockKey),
    // Revisão técnica de 07/11/2026 (2.1): quem lançou o mês (pela trilha) e quem ajustou vão no pedido de fechamento.
    monthAuthors: createMonthAuthors({ auditReader, ablStore, loginOf: (id) => credentials.findLoginByUserId(id) }),
    ...e1,
  });
  approvals.registerExecutor('competences', competencesExecutor(competences));
  // Vigência nova não pode começar num mês já fechado (closedFrom vem da competência).
  const parameters = createParametersService({
    store: createPrismaParameterStore(context),
    clients: registryStore,
    competences,
    // E9.5 (revisão, M1): lote × pedido de um parâmetro na mesma chave.
    pendingByLock: (lockKey) => approvalStore.findPendingByLock(lockKey),
    ...e1,
  });
  approvals.registerExecutor('parameters', parametersExecutor(parameters));
  // E2: estrutura do G3 (espelho, custos, relógios), pela fila de cadastro, com vigência que não cobre mês fechado (DA-49).
  const g3SetupStore = createPrismaG3SetupStore(context); // cadastros com vigência de todos os rateios (por rateio)
  // Revisão técnica de 07/11/2026 (2.3): o pedido de inativação de um item mostra o valor já lançado nele (lido do store dos
  // lançamentos, sem passar pelo serviço deles, que depende do cadastro).
  const g3EntriesStore = createPrismaG3EntriesStore(context);
  const g1g2EntriesStore = createPrismaG1G2EntriesStore(context);
  const postedIn = (entriesStore, sections) => async (kind, itemId, month) => {
    const section = sections[kind];
    if (!section) return null;
    return (await entriesStore.listSection(section.name, month)).find((row) => row[section.key] === itemId) ?? null;
  };
  const g3Setup = createG3SetupService({
    store: g3SetupStore,
    clients: registryStore,
    competences,
    postedValue: postedIn(g3EntriesStore, {
      linha: { name: 'espelho', key: 'linhaId' },
      categoria: { name: 'custos', key: 'categoriaId' },
      relogio: { name: 'relogios', key: 'relogioId' },
    }),
    ...e1,
  });
  approvals.registerExecutor('g3-setup', g3SetupExecutor(g3Setup));
  // Entradas do mês do G3: sem fila, só com o G3 do mês aberto ou em conferência (a revisão é o fechamento aprovado).
  const g3Entries = createG3EntriesService({
    store: g3EntriesStore,
    setup: g3Setup,
    clients: registryStore,
    competences,
    ...e1,
  });
  // Cálculo do G3 (sem fila; a revisão é o fechamento) e a foto na transação do fechamento aprovado (DA-49).
  const g3CalcStore = createPrismaG3CalcStore(context); // cálculos e fotos de todos os rateios (por rateio)
  const g3Calc = createG3CalcService({
    store: g3CalcStore,
    setup: g3Setup,
    entries: g3Entries,
    parameters,
    competences,
    clients: registryStore,
    ...e1,
  });
  competences.registerCloseHook('G3', (month, actor) => g3Calc.snapshotOnClose(month, actor));
  competences.registerCloseGuard('G3', (month) => g3Calc.closeCheck(month));
  // E3: Energia G1+G2 — categorias no cadastro por rateio (fila), entradas e cálculo sem fila, foto no fechamento.
  const g1g2Setup = createSetupService({
    rateio: 'G1G2',
    store: g3SetupStore,
    clients: registryStore,
    competences,
    postedValue: postedIn(g1g2EntriesStore, { categoria: { name: 'custos', key: 'categoriaId' } }),
    ...e1,
  });
  approvals.registerExecutor('g1g2-setup', g3SetupExecutor(g1g2Setup));
  const g1g2Entries = createG1G2EntriesService({
    store: g1g2EntriesStore,
    setup: g1g2Setup,
    clients: registryStore,
    competences,
    parameters,
    ...e1,
  });
  const g1g2Calc = createG1G2CalcService({
    store: g3CalcStore,
    setup: g1g2Setup,
    entries: g1g2Entries,
    competences,
    clients: registryStore,
    parameters,
    ...e1,
  });
  competences.registerCloseHook('G1G2', (month, actor) => g1g2Calc.snapshotOnClose(month, actor));
  competences.registerCloseGuard('G1G2', (month) => g1g2Calc.closeCheck(month));
  // E4: ABL — áreas, % fixos e modelo do comunicado no cadastro por rateio (fila); lançamentos sem fila; foto no fechamento.
  const ablSetup = createSetupService({
    rateio: 'ABL',
    store: g3SetupStore,
    clients: registryStore,
    competences,
    ...e1,
    setorGeralAt: async (month) =>
      setorGeralRule(
        {
          grupo: await parameters.valueAt(SETOR_GERAL_KEYS.grupo, month),
          somados: await parameters.valueAt(SETOR_GERAL_KEYS.somados, month),
        },
        await registryStore.listGroups(),
      ),
  });
  approvals.registerExecutor('abl-setup', g3SetupExecutor(ablSetup));
  // E9.4 (DA-82): carga inicial do SIGA — um pedido; aprovado, reexecuta pelos casos de uso do cadastro, dos parâmetros e do ABL.
  const cargaSiga = createCargaSigaService({ registry, registryStore, parameters, ablSetup, g3Setup, g1g2Setup, competences, ...e1 });
  approvals.registerExecutor('carga-siga', cargaSigaExecutor(cargaSiga));
  const abl = createAblLancamentosService({
    store: ablStore,
    snapshots: g3CalcStore,
    setup: ablSetup,
    clients: registryStore,
    parameters,
    competences,
    pendingByLock: (lockKey) => approvalStore.findPendingByLock(lockKey), // DA-57: alteração pendente bloqueia o fechamento
    ...e1,
  });
  approvals.registerExecutor('abl', ablLancamentoExecutor(abl));
  // QA da E6 (parte 2): ajustes — o kWh de exibição só vale no G1+G2 (DA-22); no gerador, só os clientes da divisão do mês.
  competences.registerAdjustmentPolicy('G1G2', { tipos: ['VALOR', 'KWH_EXIBICAO'] });
  // C1 (E9.1; SIGA v39.45): o G3 também aceita o kWh de exibição (só o consumo total mostrado; R$ e % pelo real).
  competences.registerAdjustmentPolicy('G3', { tipos: ['VALOR', 'KWH_EXIBICAO'] });
  // Revisão de 07/11/2026 (1.2): o cálculo e o orçamento do ABL não leem ajustes; até a DA-74, o ABL não aceita ajuste.
  competences.registerAdjustmentPolicy('ABL', { tipos: [] });
  competences.registerAdjustmentPolicy('GERADOR', {
    tipos: ['VALOR'],
    clientsOf: async (month) => ((await parameters.distributionAt('gerador.clientes', month)) ?? []).map((item) => item.clienteId),
  });
  competences.registerCloseHook('ABL', (month, actor) => abl.snapshotOnClose(month, actor));
  competences.registerCloseGuard('ABL', (month, options) => abl.closeCheck(month, options));
  // E5: gerador e lixo — entradas do mês e cálculo sem fila (parâmetros pela fila, E1), trava e foto no fechamento.
  const geradorEntries = createGeradorEntriesService({ store: createPrismaGeradorEntriesStore(context), competences, ...e1 });
  const geradorCalc = createGeradorCalcService({
    store: g3CalcStore,
    entries: geradorEntries,
    parameters,
    competences,
    clients: registryStore,
    ...e1,
  });
  competences.registerCloseHook('GERADOR', (month, actor) => geradorCalc.snapshotOnClose(month, actor));
  competences.registerCloseGuard('GERADOR', (month) => geradorCalc.closeCheck(month));
  const lixoEntries = createLixoEntriesService({ store: createPrismaLixoEntriesStore(context), competences, ...e1 });
  const lixoCalc = createLixoCalcService({
    store: g3CalcStore,
    entries: lixoEntries,
    parameters,
    competences,
    clients: registryStore,
    ...e1,
  });
  competences.registerCloseHook('LIXO', (month, actor) => lixoCalc.snapshotOnClose(month, actor));
  competences.registerCloseGuard('LIXO', (month) => lixoCalc.closeCheck(month));
  // E6: painel de conferência — o cálculo do mês refeito ao vivo; ERRO bloqueia o pedido e a aprovação do fechamento.
  const conference = createConferenceService({
    authorizer: authorizer,
    competences,
    clients: registryStore,
    parameters,
    calcStore: g3CalcStore,
    rateios: {
      G3: {
        gather: g3Calc.gather,
        calculate: calculateG3,
        entriesAt: g3Entries.entriesAt,
        sameAsPrevious: { espelho: 'Espelho da fatura ENEL', custos: 'Custos', consumos: 'Consumos (kWh)' },
      },
      G1G2: {
        gather: g1g2Calc.gather,
        calculate: calculateG1G2,
        entriesAt: g1g2Entries.entriesAt,
        sameAsPrevious: { custos: 'Custos', consumos: 'Consumos (kWh)' },
      },
      ABL: { signals: (month) => abl.conferenceSignals(month) },
      GERADOR: { gather: geradorCalc.gather, calculate: calculateGerador, shareOf: (input, id) => shareFromList(input.clientes, id) },
      LIXO: { gather: lixoCalc.gather, calculate: calculateLixo, shareOf: (input, id) => shareFromList(input.clientes, id) },
    },
  });
  competences.registerConference(conference);
  // E6: emissão dos demonstrativos — pedido na fila (dupla aprovação), número RA-AAAA-NNNNNN, arquivos guardados com hash.
  // NSI-35 (SIGA v39.47): marca discreta da versão nos relatórios — "P" + a versão do Pulso (sem versão: desenvolvimento).
  const versionMark = `P ${config.version ?? 'dev'}`;
  const documentLogo = loadDocumentLogo(config.documentLogo); // o do SIGA por enquanto; trocável (PULSO_LOGO_DOCUMENTOS)
  const emissions = createEmissionService({
    ...e1,
    store: createPrismaDocumentStore(context),
    calcStore: g3CalcStore,
    competences,
    clients: registryStore,
    builders: createDocumentBuilders({ clients: registryStore, setups: { G1G2: g1g2Setup }, competences, parameters, abl }),
    render: (model, options) => renderDocumentPdf(model, { ...options, logo: documentLogo, marca: versionMark }),
    shuffle: cryptoShuffle,
    spreadsheets: createSpreadsheetBuilders({
      clients: registryStore,
      setups: { G1G2: g1g2Setup },
      abl,
      competences,
      loginOf: (userId) => credentials.findLoginByUserId(userId),
    }),
    renderSpreadsheet: (model) => renderWorkbook(model, { marca: versionMark }),
  });
  approvals.registerExecutor('demonstrativos', emissionExecutor(emissions));
  const clientHistory = createFlatHistoryService({
    audit: auditReader,
    authorizer,
    currentLoginOf: (userId) => credentials.findLoginByUserId(userId),
    entityType: 'client',
    viewPermission: { module: 'clients', action: 'view' },
    exists: async (id) => (await registryStore.getClient(id)) !== null,
  });

  // NSI-36 (Fase 2): base do módulo PROJETOS (GEP), sem fila por enquanto (GEP-B6); a trilha é o histórico do projeto.
  const projetosStore = createPrismaProjetosStore(context);
  const projetos = createProjetosService({
    store: projetosStore,
    authorizer,
    audit,
    transaction,
    clock: () => new Date(),
    newId: randomUUID,
    // NSI-36 (SIGA v39.68): pesos das etapas, dias sem atualização, janela e assinatura da pauta — parâmetros com vigência.
    settings: async (month) => ({
      pesos: await Promise.all(GEP_ETAPAS.map((etapa) => parameters.valueAt(etapa.parametro, month))),
      diasSemAtualizar: await parameters.valueAt('projetos.dias_sem_atualizacao', month),
      janela: await parameters.valueAt('projetos.pauta_janela_dias', month),
      assinatura: await parameters.valueAt('projetos.pauta_assinatura', month),
    }),
  });
  const projetoArquivos = createGepArquivosService({
    projetos,
    store: projetosStore,
    authorizer,
    audit,
    transaction,
    clock: () => new Date(),
    newId: randomUUID,
    readWorkbook,
    renderWorkbook: (model) => renderWorkbook(model, { marca: versionMark }),
    renderPdf: (model) => renderGepResumoPdf(model, { marca: versionMark }),
  });
  const projetoHistory = createFlatHistoryService({
    audit: auditReader,
    authorizer,
    currentLoginOf: (userId) => credentials.findLoginByUserId(userId),
    entityType: 'projeto',
    viewPermission: { module: 'projetos', action: 'view' },
    exists: (id) => projetos.exists(id),
    // Quem edita projetos vê o histórico do projeto mesmo sem "Auditoria × ver" (como o lançamento do ABL, NSI-34).
    allowWithoutAudit: (identity) => authorizer.can(identity, 'projetos', 'edit'),
  });

  const app = createApp({
    environmentInfo: { environment: config.environment, version: config.version ?? null, selfApproval: config.selfApproval === true },
    logger,
    trustProxy: config.trustProxy,
    apiRoutes: [
      createProfileRoutes({
        adminService,
        listService: createProfileListService({ store: accessStore, authorizer }),
        historyService: createProfileHistoryService({
          audit: auditReader,
          store: accessStore,
          authorizer,
          currentLoginOf: (userId) => credentials.findLoginByUserId(userId),
        }),
        authorizer,
        logger,
      }),
      createApprovalRoutes({ approvals, listService: createApprovalListService({ approvals }), logger, authorizer }),
      createUserRoutes({ userService, authorizer, logger }),
      createE1Routes({ registry, parameters, competences, clientHistory, authorizer, logger }),
      createG3Routes({ g3Setup, g3Entries, g3Calc, clients: registryStore, authorizer }),
      createG1G2Routes({ g1g2Setup, g1g2Entries, g1g2Calc, clients: registryStore, authorizer }),
      createAblRoutes({
        ablSetup,
        abl,
        clients: registryStore,
        authorizer,
        // NSI-34: histórico de alterações do lançamento (a trilha, só leitura).
        lancHistory: createFlatHistoryService({
          audit: auditReader,
          authorizer,
          currentLoginOf: (userId) => credentials.findLoginByUserId(userId),
          entityType: 'abl-lancamento',
          viewPermission: { module: 'abl', action: 'view' },
          exists: async (id) => (await ablStore.get(id)) !== null,
          // Quem lança no ABL vê o histórico do lançamento mesmo sem "Auditoria × ver" (NSI-34: a tela mostra as alterações).
          allowWithoutAudit: (identity) => authorizer.can(identity, 'abl', 'edit'),
        }),
      }),
      createE5Routes({ geradorEntries, geradorCalc, lixoEntries, lixoCalc, authorizer }),
      createCargaSigaRoutes({ cargaSiga, authorizer }),
      createClientMergeRoutes({ clientMerge, authorizer }),
      createE6Routes({ conference, emissions, authorizer }),
      createProjetosRoutes({
        projetos,
        arquivos: projetoArquivos,
        history: projetoHistory,
        authorizer,
        loginOf: (userId) => credentials.findLoginByUserId(userId),
      }),
    ],
    auth: {
      service: createAuthenticationService({
        credentials,
        // E9 (revisão técnica de 07/11/2026, 2.5): espera progressiva em vez de bloqueio de 15 min.
        accountLimiter: createProgressiveDelay({ freeAttempts: 5 }), // por origem + login (só login, com o limite por IP desligado)
        originLimiter:
          config.auth.loginLimitPerIp === 0
            ? createDisabledLimiter() // PULSO_LOGIN_LIMITE_POR_IP=0: o IP não identifica a pessoa
            : createProgressiveDelay({ freeAttempts: config.auth.loginLimitPerIp ?? 30 }), // por origem, qualquer login
        clock: passwordClock,
      }),
      sessions: createJwtSessions({
        secret: config.auth.jwtSecret,
        sessionMinutes: config.auth.sessionMinutes,
        maxSessionHours: config.auth.maxSessionHours,
      }),
      sessionState: credentials,
      describeUser: readUser,
      publicOrigin: config.auth.publicOrigin,
      accountService,
      passwordClock,
      recoveryNotices: credentials, // E9.0.1 (DA-79): confirmação do aviso de senha recuperada
    },
  });
  return app;
}
