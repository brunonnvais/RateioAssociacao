// Ambiente de teste da E1: a fila de aprovação de verdade (approval-world) + cadastros, parâmetros e competência sobre os
// repositórios em memória, ligados como na composição. Clientes FICTÍCIOS (CLI-xx, DA-35); nenhum valor real.
import { createApprovalWorld } from './approval-world.js';
import { sequentialIds } from './synthetic.js';
import {
  createMemoryCompetenceStore,
  createMemoryParameterStore,
  createMemoryRegistryStore,
} from '../../src/server/adapters/memory/memory-e1-stores.js';
import { createRegistryService, registryExecutor } from '../../src/server/core/registry/registry-service.js';
import { cargaSigaExecutor, createCargaSigaService } from '../../src/server/core/carga-siga/carga-service.js';
import { createParametersService, parametersExecutor } from '../../src/server/core/parameters/parameters-service.js';
import { competencesExecutor, createCompetencesService, listClosedMonths } from '../../src/server/core/competences/competences-service.js';
import { createMonthAuthors } from '../../src/server/core/competences/month-authors.js';
import { PendingApprovalError } from '../../src/server/core/shared/errors.js';
import {
  createMemoryG3CalcStore,
  createMemoryG3EntriesStore,
  createMemoryG3SetupStore,
} from '../../src/server/adapters/memory/memory-g3-stores.js';
import { createG3CalcService } from '../../src/server/core/g3/calc-service.js';
import { createG3EntriesService } from '../../src/server/core/g3/entries-service.js';
import { createG3SetupService, createSetupService, g3SetupExecutor } from '../../src/server/core/g3/setup-service.js';
import { createMemoryG1G2EntriesStore } from '../../src/server/adapters/memory/memory-g1g2-stores.js';
import { createG1G2EntriesService } from '../../src/server/core/g1g2/entries-service.js';
import { createG1G2CalcService } from '../../src/server/core/g1g2/calc-service.js';
import { createMemoryAblStore } from '../../src/server/adapters/memory/memory-abl-stores.js';
import { ablLancamentoExecutor, createAblLancamentosService } from '../../src/server/core/abl/lancamentos-service.js';
import {
  createMemoryDocumentStore,
  createMemoryGeradorEntriesStore,
  createMemoryLixoEntriesStore,
} from '../../src/server/adapters/memory/memory-e5-stores.js';
import { createGeradorEntriesService } from '../../src/server/core/gerador/entries-service.js';
import { createGeradorCalcService } from '../../src/server/core/gerador/calc-service.js';
import { createLixoEntriesService } from '../../src/server/core/lixo/entries-service.js';
import { createLixoCalcService } from '../../src/server/core/lixo/calc-service.js';
import { createEmissionService, emissionExecutor } from '../../src/server/core/emissions/emission-service.js';
import { createDocumentBuilders } from '../../src/server/core/documents/builders.js';
import { renderDocumentPdf } from '../../src/server/adapters/pdf/document-pdf.js';
import { loadDocumentLogo } from '../../src/server/adapters/pdf/document-logo.js';
import { renderWorkbook } from '../../src/server/adapters/xlsx/workbook.js';
import { createSpreadsheetBuilders } from '../../src/server/core/spreadsheets/builders.js';
import { cryptoShuffle } from '../../src/server/adapters/crypto-shuffle.js';

import { createConferenceService, shareFromList } from '../../src/server/core/conference/conference-service.js';
import { calculateG3 } from '../../src/server/core/g3/calculation.js';
import { calculateG1G2 } from '../../src/server/core/g1g2/calculation.js';
import { calculateGerador } from '../../src/server/core/gerador/calculation.js';
import { calculateLixo } from '../../src/server/core/lixo/calculation.js';
import { SETOR_GERAL_KEYS, setorGeralRule } from '../../src/server/core/abl/setor-geral.js';

/**
 * travaDoFechamento: false só nos testes sobre OUTRA proteção do mês fechado (cadastro, entradas, vigências), que fecham
 * meses sem cálculo; a trava (QA da E4, defeito 1) tem os testes próprios em e4-qa-fechamento.test.js.
 */
export async function createE1World({
  clock = () => new Date('2026-10-15T12:00:00.000Z'),
  conference,
  travaDoFechamento = true,
  approvalClock = undefined, // E9 (1.1): o relógio da fila, para os testes da janela da senha provisória
  selfApproval = false, // E9.4.1 (DA-83)
} = {}) {
  const env = await createApprovalWorld({ ...(approvalClock ? { approvalClock } : {}), selfApproval });
  const { world, approvals, gate } = env;
  const registryStore = world.track(createMemoryRegistryStore());
  const parameterStore = world.track(createMemoryParameterStore());
  const competenceStore = world.track(createMemoryCompetenceStore());
  const deps = { authorizer: world.authorizer, gate, audit: world.audit, transaction: world.transaction, clock };
  const registry = createRegistryService({
    ...deps,
    store: registryStore,
    newId: sequentialIds('cad'),
    closedMonths: () => listClosedMonths(competenceStore),
  });
  approvals.registerExecutor('clients', registryExecutor(registry));
  const competences = createCompetencesService({
    ...deps,
    store: competenceStore,
    clients: registryStore,
    newId: sequentialIds('comp'),
    pendingByLock: (lockKey) => env.approvalStore.findPendingByLock(lockKey),
    // E9, item 8 (revisão técnica, 2.1): quem lançou (pela trilha) ou ajustou o mês vai no pedido de fechamento.
    monthAuthors: createMonthAuthors({
      auditReader: world.audit,
      ablStore: { listByMonth: (month) => ablStore.listByMonth(month) }, // criado mais abaixo; lido só no pedido
      loginOf: (id) => env.credentials.findLoginByUserId(id),
    }),
    ...(conference ? { conference } : {}),
  });
  approvals.registerExecutor('competences', competencesExecutor(competences));
  const parameters = createParametersService({
    ...deps,
    store: parameterStore,
    clients: registryStore,
    competences,
    newId: sequentialIds('par'),
    pendingByLock: (lockKey) => env.approvalStore.findPendingByLock(lockKey),
  });
  approvals.registerExecutor('parameters', parametersExecutor(parameters));
  // E2: cadastros do G3, pela mesma fila (aprovação de cadastro).
  const g3SetupStore = world.track(createMemoryG3SetupStore());
  // Revisão técnica de 07/11/2026 (2.3): o pedido de inativação mostra o valor lançado (como na composição).
  const postedIn = (storeOf, sections) => async (kind, itemId, month) => {
    const section = sections[kind];
    if (!section) return null;
    return (await storeOf().listSection(section.name, month)).find((row) => row[section.key] === itemId) ?? null;
  };
  const g3Setup = createG3SetupService({
    ...deps,
    store: g3SetupStore,
    clients: registryStore,
    competences,
    newId: sequentialIds('g3'),
    postedValue: postedIn(() => g3EntriesStore, {
      linha: { name: 'espelho', key: 'linhaId' },
      categoria: { name: 'custos', key: 'categoriaId' },
      relogio: { name: 'relogios', key: 'relogioId' },
    }),
  });
  approvals.registerExecutor('g3-setup', g3SetupExecutor(g3Setup));
  const g3EntriesStore = world.track(createMemoryG3EntriesStore());
  const g3Entries = createG3EntriesService({ ...deps, store: g3EntriesStore, setup: g3Setup, clients: registryStore, competences });
  const g3CalcStore = world.track(createMemoryG3CalcStore());
  const g3Calc = createG3CalcService({
    ...deps,
    store: g3CalcStore,
    setup: g3Setup,
    entries: g3Entries,
    parameters,
    competences,
    clients: registryStore,
    newId: sequentialIds('calc'),
  });
  competences.registerCloseHook('G3', (month, actor) => g3Calc.snapshotOnClose(month, actor));
  if (travaDoFechamento) competences.registerCloseGuard('G3', (month) => g3Calc.closeCheck(month));
  // E3: G1+G2 — categorias no mesmo cadastro (por rateio), entradas, cálculo e foto.
  const g1g2Setup = createSetupService({
    ...deps,
    rateio: 'G1G2',
    store: g3SetupStore,
    clients: registryStore,
    competences,
    newId: sequentialIds('g12'),
    postedValue: postedIn(() => g1g2EntriesStore, { categoria: { name: 'custos', key: 'categoriaId' } }),
  });
  approvals.registerExecutor('g1g2-setup', g3SetupExecutor(g1g2Setup));
  const g1g2EntriesStore = world.track(createMemoryG1G2EntriesStore());
  const g1g2Entries = createG1G2EntriesService({
    ...deps,
    store: g1g2EntriesStore,
    setup: g1g2Setup,
    clients: registryStore,
    competences,
    parameters,
  });
  const g1g2Calc = createG1G2CalcService({
    ...deps,
    store: g3CalcStore,
    setup: g1g2Setup,
    entries: g1g2Entries,
    competences,
    clients: registryStore,
    parameters,
    newId: sequentialIds('calc12'),
  });
  competences.registerCloseHook('G1G2', (month, actor) => g1g2Calc.snapshotOnClose(month, actor));
  if (travaDoFechamento) competences.registerCloseGuard('G1G2', (month) => g1g2Calc.closeCheck(month));
  // E4: ABL — áreas e modelos no cadastro por rateio (fila), lançamentos sem fila, foto no fechamento.
  const ablSetup = createSetupService({
    ...deps,
    rateio: 'ABL',
    store: g3SetupStore,
    clients: registryStore,
    competences,
    newId: sequentialIds('abl'),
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
  const cargaSiga = createCargaSigaService({ ...deps, registry, registryStore, parameters, ablSetup, g3Setup, g1g2Setup, competences });
  approvals.registerExecutor('carga-siga', cargaSigaExecutor(cargaSiga));
  const ablStore = world.track(createMemoryAblStore());
  const abl = createAblLancamentosService({
    ...deps,
    store: ablStore,
    snapshots: g3CalcStore,
    setup: ablSetup,
    clients: registryStore,
    parameters,
    competences,
    newId: sequentialIds('lanc'),
    pendingByLock: (lockKey) => env.approvalStore.findPendingByLock(lockKey),
  });
  approvals.registerExecutor('abl', ablLancamentoExecutor(abl));
  // QA da E6 (parte 2): ajustes — o kWh de exibição só vale no G1+G2 (DA-22); no gerador, só os clientes da divisão do mês.
  competences.registerAdjustmentPolicy('G1G2', { tipos: ['VALOR', 'KWH_EXIBICAO'] });
  competences.registerAdjustmentPolicy('G3', { tipos: ['VALOR', 'KWH_EXIBICAO'] }); // C1 (E9.1), como na composição
  competences.registerAdjustmentPolicy('ABL', { tipos: [] }); // como na composição (revisão de 07/11/2026, 1.2; DA-74)
  competences.registerAdjustmentPolicy('GERADOR', {
    tipos: ['VALOR'],
    clientsOf: async (month) => ((await parameters.distributionAt('gerador.clientes', month)) ?? []).map((item) => item.clienteId),
  });
  competences.registerCloseHook('ABL', (month, actor) => abl.snapshotOnClose(month, actor));
  if (travaDoFechamento) competences.registerCloseGuard('ABL', (month, options) => abl.closeCheck(month, options));
  // E5: gerador e lixo.
  const geradorEntriesStore = world.track(createMemoryGeradorEntriesStore());
  const geradorEntries = createGeradorEntriesService({ ...deps, store: geradorEntriesStore, competences, newId: sequentialIds('oc') });
  const geradorCalc = createGeradorCalcService({
    ...deps,
    store: g3CalcStore,
    entries: geradorEntries,
    parameters,
    competences,
    clients: registryStore,
    newId: sequentialIds('ger'),
  });
  competences.registerCloseHook('GERADOR', (month, actor) => geradorCalc.snapshotOnClose(month, actor));
  if (travaDoFechamento) competences.registerCloseGuard('GERADOR', (month) => geradorCalc.closeCheck(month));
  const lixoEntriesStore = world.track(createMemoryLixoEntriesStore());
  const lixoEntries = createLixoEntriesService({ ...deps, store: lixoEntriesStore, competences });
  const lixoCalc = createLixoCalcService({
    ...deps,
    store: g3CalcStore,
    entries: lixoEntries,
    parameters,
    competences,
    clients: registryStore,
    newId: sequentialIds('lixo'),
  });
  competences.registerCloseHook('LIXO', (month, actor) => lixoCalc.snapshotOnClose(month, actor));
  if (travaDoFechamento) competences.registerCloseGuard('LIXO', (month) => lixoCalc.closeCheck(month));
  // E6: painel de conferência — o cálculo do mês refeito ao vivo; ERRO bloqueia o pedido e a aprovação do fechamento.
  const conference6 = createConferenceService({
    authorizer: world.authorizer,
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
  // O painel real só com a trava ligada e sem painel falso do teste (os testes antigos fecham meses sem dados).
  if (travaDoFechamento && !conference) competences.registerConference(conference6);
  const documentStore = world.track(createMemoryDocumentStore());
  // E6: emissão dos demonstrativos — pedido na fila (dupla aprovação), número RA-AAAA-NNNNNN, arquivos guardados com hash.
  const documentLogo = loadDocumentLogo();
  const emissions = createEmissionService({
    ...deps,
    newId: sequentialIds('doc'),
    store: documentStore,
    calcStore: g3CalcStore,
    competences,
    clients: registryStore,
    builders: createDocumentBuilders({ clients: registryStore, setups: { G1G2: g1g2Setup }, competences, parameters, abl }),
    render: (model, options) => renderDocumentPdf(model, { ...options, logo: documentLogo }),
    shuffle: cryptoShuffle,
    spreadsheets: createSpreadsheetBuilders({
      clients: registryStore,
      setups: { G1G2: g1g2Setup },
      abl,
      competences,
      loginOf: (userId) => env.credentials.findLoginByUserId(userId),
    }),
    renderSpreadsheet: renderWorkbook,
  });
  approvals.registerExecutor('demonstrativos', emissionExecutor(emissions));

  /** Envia para a fila e devolve o id do pedido. */
  async function submit(work) {
    try {
      await work();
    } catch (error) {
      if (error instanceof PendingApprovalError) return error.details.requestId;
      throw error;
    }

    throw new Error('Esperava o envio para aprovação.');
  }

  /** Aprova como `key` (padrão: o APROVADOR) e devolve o resultado do executor. */
  async function approve(id, key = 'aprovador') {
    const { version } = await env.approvalStore.get(id);
    return approvals.approve(env.as(key), id, { version, correlationId: `corr-${key}` });
  }

  /** Pede como OPERADOR e aprova como APROVADOR. */
  const passThrough = async (work) => approve(await submit(work));

  /** Fecha um rateio do mês pela fila (abre o mês se preciso). */
  async function closeMonth(month, rateio) {
    const operador = env.as('operador');
    if (!(await competenceStore.getByMonth(month))) await competences.open(operador, month, 'c');
    await competences.sendToReview(operador, month, rateio, 'c');
    await passThrough(() => competences.requestClose(operador, month, rateio, 'c'));
  }

  /** Grupo G3 e clientes CLI-01..n (fictícios) já aprovados. */
  async function seedClients(count = 3, { group = 'G3', start = '2026-01' } = {}) {
    await passThrough(() => registry.createGroup(env.as('operador'), { codigo: group, nome: `Galpão ${group}` }, 'c'));
    const groupId = (await registryStore.listGroups()).find((g) => g.code === group).id;
    const ids = [];
    for (let i = 1; i <= count; i += 1) {
      const nome = `CLI-${String(i).padStart(2, '0')}`;
      await passThrough(() => registry.createClient(env.as('operador'), { nome, grupos: [{ grupo: groupId, inicio: start }] }, 'c'));
      ids.push((await registryStore.findClientByShortName(nome)).id);
    }

    return { groupId, ids };
  }

  return {
    ...env,
    registry,
    parameters,
    competences,
    registryStore,
    parameterStore,
    competenceStore,
    g3Setup,
    g3SetupStore,
    g3Entries,
    g3EntriesStore,
    g3Calc,
    g3CalcStore,
    g1g2Setup,
    g1g2Entries,
    g1g2EntriesStore,
    g1g2Calc,
    ablSetup,
    ablStore,
    abl,
    cargaSiga,
    geradorEntries,
    geradorCalc,
    lixoEntries,
    lixoCalc,
    conference: conference6,
    emissions,
    documentStore,
    submit,
    approve,
    passThrough,
    closeMonth,
    seedClients,
  };
}
