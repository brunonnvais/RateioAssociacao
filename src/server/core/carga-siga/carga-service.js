// E9.4 (Bruno, 19/11/2026; DA-82): carga inicial a partir do backup JSON do SIGA — prévia, confirmar e UM pedido de
// aprovação. Nada é gravado antes da aprovação: o pedido guarda o plano (o que criar) e, aprovado, a fila reexecuta a carga
// pelos MESMOS casos de uso da tela (cadastro de grupos e clientes, contatos, áreas do ABL, parâmetros e tabelas de divisão),
// numa transação só, cada gravação com a sua linha de trilha apontando para o pedido. Clientes por ID: os nomes em texto
// do SIGA viram cadastro, e cada grafia vira um "nome na planilha" (alias) da origem em que apareceu.
import { applyChange } from '../shared/apply-change.js';
import { ValidationError } from '../shared/errors.js';
import { isMonth, monthLabel } from '../shared/vigencia.js';
import { RATEIO_KEYS } from '../shared/rateios.js';
import { add, compare, fromDecimal, ratio } from '../money/rational.js';
import { DEFINITION_BY_KEY } from '../parameters/definitions.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { cvCurtoValido, exigeCvCurto } from '../../../shared/codigo-cliente.js';
import { SigaBackupError, ptBr, readSigaBackup } from './siga-backup.js';
import { PALAVRAS_GENERICAS, SIGA_RENOMEACOES } from './siga-formato.js';

const MODULE = 'carga-siga';
const LOCK = 'carga-siga';
// Cadastro (clientes, grupos, áreas) e parâmetros: as duas etapas do gestor (DA-41), no mesmo pedido.
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'cadastro' }), Object.freeze({ kind: 'parametros' })] });
const NAME_MAX = 60;
const GROUP_NAME_MAX = 100;
const MAX_CLIENTS = 300;

/** Chave de comparação de nomes: sem acento, sem caixa, espaços únicos. */
export const foldName = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Código do grupo a partir do nome do SIGA ("G3 Fria" → "G3FRIA"): letras e números, até 20. */
export const groupCodeOf = (name) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 20);

/** Palavra que identifica o cliente: a primeira não genérica ("JBS - Swift" → "swift"; um código "CLI-21 Extra" → "cli-21"). */
const mainWord = (name) =>
  foldName(name)
    .split(/[^a-z0-9-]+/)
    .map((word) => word.replace(/^-+|-+$/g, ''))
    .find((word) => word !== '' && !PALAVRAS_GENERICAS.includes(word)) ?? '';

/**
 * Item 2 (Teste do Pedro, 12/12/2026): pares de nomes que parecem o mesmo cliente — um nome que não é do ABL × o nome do ABL.
 * Fontes, nesta ordem: as renomeações do próprio SIGA (siga-formato.js) e a palavra principal igual a um só nome do ABL.
 * Nunca junta dois nomes do ABL entre si (o ABL do SIGA tem, por exemplo, dois Xodó no mesmo grupo).
 * @param {{ nome: string, origens: string[] }[]} nomes
 * @param {Map<string, string>} preferredOf grafia → grafia escolhida do grupo sem acento e sem caixa
 * @returns {{ id: string, de: string, para: string, motivo: string }[]}
 */
export function sugestoesDePara(nomes, preferredOf = new Map()) {
  const reps = new Map();
  for (const item of nomes) {
    const key = foldName(item.nome);
    const rep = reps.get(key) ?? { nome: preferredOf.get(item.nome) ?? item.nome, origens: new Set() };
    for (const origem of item.origens) rep.origens.add(origem);
    reps.set(key, rep);
  }

  const abl = [...reps.values()].filter((rep) => rep.origens.has('ABL'));
  const out = [];
  for (const [key, rep] of reps) {
    if (rep.origens.has('ABL')) continue;
    let target = null;
    let motivo = null;
    const renamed = Object.entries(SIGA_RENOMEACOES).find(([antigo]) => foldName(antigo) === key);
    if (renamed) {
      target = reps.get(foldName(renamed[1])) ?? null;
      motivo = `o próprio SIGA renomeou "${renamed[0]}" para "${renamed[1]}" no ABL`;
    }

    if (!target) {
      const same = abl.filter((candidate) => mainWord(candidate.nome) !== '' && mainWord(candidate.nome) === mainWord(rep.nome));
      if (same.length === 1) {
        target = same[0];
        motivo = `mesmo nome principal ("${mainWord(rep.nome)}")`;
      }
    }

    if (!target || foldName(target.nome) === key) continue;
    const onde = [...rep.origens].sort().join(', ');
    out.push({
      id: `${key}>${foldName(target.nome)}`,
      de: rep.nome,
      para: target.nome,
      motivo: `${motivo}; "${rep.nome}" aparece em ${onde}`,
    });
  }

  return out.sort((a, b) => a.para.localeCompare(b.para, 'pt-BR') || a.de.localeCompare(b.de, 'pt-BR'));
}

/** Soma exata de percentuais em texto canônico (a tela de parâmetros exige a soma EXATA de 100). */
const exactSum = (values) => values.reduce((sum, value) => add(sum, fromDecimal(value)), ratio(0n));
const inRange = (canonical, min, max) =>
  (min === undefined || compare(fromDecimal(canonical), fromDecimal(min)) >= 0) &&
  (max === undefined || compare(fromDecimal(canonical), fromDecimal(max)) <= 0);

/**
 * @param {{ registry: object, registryStore: object, parameters: object, ablSetup: object, competences: object,
 *           authorizer: object, gate: object, audit: object, transaction?: Function }} deps
 */
export function createCargaSigaService({
  registry,
  registryStore,
  parameters,
  ablSetup,
  g3Setup = null,
  g1g2Setup = null,
  competences,
  authorizer,
  gate,
  audit,
  transaction = (work) => work(),
}) {
  /** Quem carrega precisa poder fazer cada parte pela tela (a carga não dá poder novo). */
  async function ensureCanLoad(identity) {
    for (const [module, action] of [
      ['clients', 'create'],
      ['client-contacts', 'edit'],
      ['parameters', 'edit'],
      ['abl-setup', 'edit'],
      ...(g3Setup ? [['g3-setup', 'edit']] : []),
      ...(g1g2Setup ? [['g1g2-setup', 'edit']] : []),
    ]) {
      await authorizer.ensure(identity, module, action);
    }
  }

  function readInput(input) {
    if (!isMonth(input?.inicio)) {
      throw new ValidationError('invalid-month', 'Escolha o mês inicial das vigências (AAAA-MM).', { field: 'inicio' });
    }

    let extract;
    try {
      extract = readSigaBackup(input?.backup);
    } catch (error) {
      if (error instanceof SigaBackupError) throw new ValidationError('invalid-backup', error.message, { field: 'backup' });
      throw error;
    }

    const mapa = input?.mapa && typeof input.mapa === 'object' && !Array.isArray(input.mapa) ? input.mapa : {};
    const depara = input?.depara && typeof input.depara === 'object' && !Array.isArray(input.depara) ? input.depara : {};
    return { inicio: input.inicio, extract, mapa, depara };
  }

  /**
   * O plano: a qual cliente vai cada nome do SIGA (o padrão junta as grafias iguais sem acento e sem caixa; `mapa` troca),
   * o que já existe no Pulso (reaproveitado, não muda) e o que será criado. `erros` impede o envio.
   */
  async function buildPlan(identity, { inicio, extract, mapa, depara }) {
    const erros = [];
    const existingGroups = await registryStore.listGroups();
    // Revisão da E9.4 (M2): o cliente existente é achado pela mesma comparação (sem acento e sem caixa) das grafias.
    const existingByFold = new Map((await registryStore.listClients()).map((client) => [foldName(client.shortName), client]));
    const groupByCode = new Map(existingGroups.map((group) => [group.code, group]));

    // ------------------------------------------------ nomes → clientes
    const byFold = new Map();
    for (const item of extract.nomes) {
      const key = foldName(item.nome);
      if (!byFold.has(key)) byFold.set(key, []);
      byFold.get(key).push(item);
    }

    const targetOf = new Map();
    for (const variants of byFold.values()) {
      // Padrão: a grafia que aparece em mais rateios; empate: a com mais maiúsculas ("CLI-02" ganha de "cli-02"), depois a
      // ordem alfabética.
      const capitals = (name) => (name.match(/\p{Lu}/gu) ?? []).length;
      const preferred = [...variants].sort(
        (a, b) => b.origens.length - a.origens.length || capitals(b.nome) - capitals(a.nome) || a.nome.localeCompare(b.nome, 'pt-BR'),
      )[0];
      for (const variant of variants) targetOf.set(variant.nome, preferred.nome);
    }

    // Item 2: o de-para sugerido (o mesmo cliente com nomes diferentes na energia e no ABL). Cada sugestão precisa de uma
    // decisão de quem carrega (juntar ou separar) antes do envio; juntar = todas as grafias vão para o nome do ABL.
    const sugestoes = sugestoesDePara(extract.nomes, targetOf).map((s) => ({
      ...s,
      decisao: Object.hasOwn(depara, s.id) ? depara[s.id] === true : null,
    }));
    for (const sugestao of sugestoes) {
      const decided =
        sugestao.decisao !== null || extract.nomes.some((n) => foldName(n.nome) === foldName(sugestao.de) && Object.hasOwn(mapa, n.nome));
      if (!decided) {
        erros.push(`De-para: decida se "${sugestao.de}" é o mesmo cliente que "${sugestao.para}" (juntar ou manter separado).`);
        continue;
      }

      if (sugestao.decisao === true) {
        for (const item of extract.nomes) if (foldName(item.nome) === foldName(sugestao.de)) targetOf.set(item.nome, sugestao.para);
      }
    }

    for (const [variant, target] of Object.entries(mapa)) {
      if (!targetOf.has(variant)) {
        erros.push(`"${variant}" não está no backup.`);
        continue;
      }

      const name = typeof target === 'string' ? target.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
      if (name === '' || name.length > NAME_MAX) erros.push(`Nome do cliente para "${variant}": de 1 a ${NAME_MAX} caracteres.`);
      else targetOf.set(variant, name);
    }

    const clients = new Map();
    for (const item of extract.nomes) {
      const target = targetOf.get(item.nome);
      const key = foldName(target);
      if (!clients.has(key)) {
        const existing = existingByFold.get(key) ?? null;
        clients.set(key, {
          nome: existing?.shortName ?? target,
          existenteId: existing?.id ?? null,
          variantes: [],
          grupos: new Set(),
          fiscal: null,
          codigos: [],
          contatos: [],
        });
      }

      clients.get(key).variantes.push(item);
    }

    if (clients.size > MAX_CLIENTS) erros.push(`O backup tem ${clients.size} clientes; o máximo de uma carga é ${MAX_CLIENTS}.`);
    for (const client of clients.values()) {
      if (client.nome.length > NAME_MAX) erros.push(`"${client.nome}": nome com mais de ${NAME_MAX} caracteres; dê um nome curto.`);
    }

    const clientOf = (name) => clients.get(foldName(targetOf.get(name) ?? name));

    // Nome na planilha (alias) de cada grafia, por origem; se outro cliente do Pulso já tem esse nome, a carga recusa.
    for (const client of clients.values()) {
      client.aliases = [];
      for (const variant of client.variantes) {
        for (const origem of variant.origens) {
          if (variant.nome === client.nome || client.existenteId) continue;
          // O índice dos nomes na planilha não diferencia caixa: uma grafia por origem (revisão da E9.4, B).
          if (client.aliases.some((a) => a.origem === origem && a.texto.toLowerCase() === variant.nome.toLowerCase())) continue;
          const owner = await registryStore.findAlias(origem, variant.nome);
          if (owner && owner.clientId !== client.existenteId)
            erros.push(`"${variant.nome}" (${origem}) já é nome de outro cliente do Pulso.`);
          else if (!owner) client.aliases.push({ origem, texto: variant.nome });
        }
      }
    }

    // ------------------------------------------------ grupos
    const groups = [];
    const groupCodeOfName = new Map();
    for (const name of extract.grupos) {
      const code = groupCodeOf(name);
      if (code === '') {
        erros.push(`Grupo "${name}": o nome não tem letras nem números para o código.`);
        continue;
      }

      if (groups.some((g) => g.codigo === code)) {
        erros.push(`Os grupos "${groups.find((g) => g.codigo === code).nome}" e "${name}" dariam o mesmo código ${code}.`);
        continue;
      }

      groupCodeOfName.set(name, code);
      groups.push({ codigo: code, nome: name.slice(0, GROUP_NAME_MAX), existe: groupByCode.has(code) });
    }

    // ------------------------------------------------ áreas, fiscal, códigos, contatos
    const areas = [];
    const kept = new Set();
    for (const area of extract.areas) {
      const client = clientOf(area.cliente);
      const codigo = groupCodeOfName.get(area.grupo);
      if (!client || !codigo) continue;
      if (client.existenteId) {
        kept.add(client.nome);
        continue;
      }

      if (areas.some((a) => a.cliente === client.nome && a.grupo === codigo)) {
        erros.push(`${client.nome} tem duas áreas no grupo ${codigo} (grafias diferentes juntadas): confira os nomes.`);
        continue;
      }

      // As mesmas regras da tela (Cadastros do ABL): área > 0 com até 6 casas; % fixo maior que 0 e menor que 100.
      if (area.pctFixo !== undefined) {
        const fixed = lerNumeroPtBr(ptBr(area.pctFixo), { tipo: 'percentual', negativo: false });
        if (!fixed.ok || !inRange(fixed.valor, '0.000000000000001', '99.999999999999999')) {
          erros.push(`Área do ABL de ${client.nome} no grupo ${codigo}: % fixo precisa ser maior que 0 e menor que 100.`);
          continue;
        }
      } else {
        const m2 = lerNumeroPtBr(ptBr(area.area), { tipo: 'kwh', negativo: false });
        if (!m2.ok || Number(m2.valor) <= 0) {
          erros.push(`Área do ABL de ${client.nome} no grupo ${codigo}: área (m²) maior que zero, com até 6 casas.`);
          continue;
        }
      }

      client.grupos.add(codigo);
      areas.push({
        cliente: client.nome,
        grupo: codigo,
        ...(area.pctFixo !== undefined ? { pctFixo: area.pctFixo } : { area: area.area }),
        // Item 1 (DA-21): vacância e "Outros" entram desmarcados no lançamento.
        ...(area.marcadoPorPadrao === false ? { marcadoPorPadrao: false } : {}),
      });
    }

    for (const rule of extract.fiscal) {
      const client = clientOf(rule.cliente);
      if (!client) continue;
      if (!client.existenteId && !inRange(rule.pctImposto, '0', '99.999999999999999')) {
        erros.push(`Regra fiscal de ${client.nome}: o % de imposto precisa ser menor que 100.`);
        continue;
      }

      client.fiscal = { emiteNf: rule.emiteNf, pctImposto: rule.pctImposto };
    }

    for (const code of extract.codigos) {
      const client = clientOf(code.cliente);
      if (client && !client.existenteId && code.codigo.length > 40) {
        erros.push(`Código CV de ${client.nome} (${code.rateio}): até 40 caracteres.`);
        continue;
      }

      // NSI-37 (SIGA v39.50): o CV do gerador e do lixo tem no máximo 4 dígitos numéricos — o que não cabe é listado.
      if (client && !client.existenteId && exigeCvCurto(code.rateio, code.tipo) && !cvCurtoValido(code.codigo)) {
        erros.push(
          `CV de ${client.nome} (${code.rateio}) "${code.codigo}": no máximo 4 dígitos, só números. Corrija no SIGA e gere o backup de novo.`,
        );
        continue;
      }

      if (client && !client.codigos.some((c) => c.rateio === code.rateio && c.tipo === code.tipo)) {
        client.codigos.push({ rateio: code.rateio, tipo: code.tipo, codigo: code.codigo });
      }
    }

    for (const { cliente, contatos } of extract.contatos) {
      const client = clientOf(cliente);
      if (!client) continue;
      for (const contato of contatos) {
        if (!client.contatos.some((c) => c.email === contato.email)) client.contatos.push(contato);
      }
    }

    for (const client of clients.values()) {
      if (client.existenteId && (client.contatos.length || client.fiscal || client.codigos.length)) kept.add(client.nome);
    }

    const notes = [...extract.naoImportado];
    if (kept.size) {
      notes.unshift(
        `Clientes que já existem no Pulso não mudam (áreas, contatos, regra fiscal, códigos e nomes na planilha do backup ficam de fora): ${[...kept].sort().join(', ')}.`,
      );
    }

    // ------------------------------------------------ parâmetros
    const valores = [];
    for (const item of extract.valores) {
      const definition = DEFINITION_BY_KEY.get(item.chave);
      if (!definition) continue; // parâmetro que esta versão do Pulso ainda não tem
      if (definition.tipo === 'cliente') {
        const client = clientOf(item.cliente);
        if (client) valores.push({ chave: item.chave, cliente: client.nome, origem: item.origem });
        continue;
      }

      if (definition.tipo === 'opcao') {
        valores.push({ chave: item.chave, valor: item.valor, origem: item.origem });
        continue;
      }

      const parsed = lerNumeroPtBr(ptBr(item.valor), {
        tipo: definition.tipo === 'percentual' || definition.tipo === 'reais' ? definition.tipo : 'decimal',
        casas: definition.casas,
        negativo: !definition.min || Number(definition.min) < 0,
      });
      if (!parsed.ok) erros.push(`${definition.label} (${item.origem}): ${parsed.erro}`);
      else if (!inRange(parsed.valor, definition.min, definition.max)) {
        erros.push(
          `${definition.label} (${item.origem}): ${formatarNumeroPtBr(parsed.valor)} fora da faixa${definition.min !== undefined ? ` (mínimo ${formatarNumeroPtBr(definition.min)})` : ''}${definition.max !== undefined ? ` (máximo ${formatarNumeroPtBr(definition.max)})` : ''}.`,
        );
      } else valores.push({ chave: item.chave, valor: parsed.valor, origem: item.origem });
    }

    const distribuicoes = [];
    for (const table of extract.distribuicoes) {
      const definition = DEFINITION_BY_KEY.get(table.chave);
      const itens = [];
      for (const item of table.itens) {
        const client = clientOf(item.cliente);
        if (!client) continue;
        if (itens.some((i) => i.cliente === client.nome)) {
          erros.push(`${definition.label}: ${client.nome} aparece duas vezes (grafias juntadas).`);
          continue;
        }

        const pct = lerNumeroPtBr(ptBr(item.percentual), { tipo: 'percentual', negativo: false });
        if (!pct.ok || !inRange(pct.valor, '0', '100')) {
          erros.push(`${definition.label}: o % de ${client.nome} precisa ficar entre 0 e 100.`);
          continue;
        }

        itens.push({ cliente: client.nome, percentual: pct.valor, ...(item.extras ? { extras: item.extras } : {}) });
      }

      if (definition.soma === 'soma-100' && compare(exactSum(itens.map((i) => i.percentual)), ratio(100n)) !== 0) {
        const total = itens.reduce((sum, i) => sum + Number(i.percentual), 0);
        erros.push(
          `${definition.label} (${table.origem}): a soma é ${formatarNumeroPtBr(String(Number(total.toPrecision(12))))}%, precisa dar exatamente 100%.`,
        );
      }

      distribuicoes.push({ chave: table.chave, itens, origem: table.origem });
    }

    const clientes = [...clients.values()]
      .map((client) => {
        const existe = client.existenteId !== null;
        // Cliente que já existe não muda: só entra (pelo id) nas tabelas de parâmetros.
        return {
          nome: client.nome,
          existe,
          ...(existe ? { id: client.existenteId } : {}),
          variantes: client.variantes.map((v) => ({ nome: v.nome, origens: v.origens })),
          grupos: existe ? [] : [...client.grupos].sort(),
          fiscal: existe ? null : client.fiscal,
          codigos: existe ? [] : client.codigos,
          aliases: existe ? [] : client.aliases,
          contatos: existe ? [] : client.contatos,
        };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

    // Itens 4, 5 e 8: os cadastros do G1+G2, do G3 e o modelo do comunicado. O que já existe no Pulso (mesmo nome, sem
    // acento e sem caixa) não muda; um papel já ocupado por outro item também não é tocado.
    const cadastros = { G1G2: { categorias: [] }, G3: { linhas: [], categorias: [], relogios: [] } };
    const setupPlan = async (service, rateio, kind, type, items) => {
      if (!service) {
        if (items.length) notes.push(`${rateio}: ${items.length} item(ns) de cadastro não entram (cadastro indisponível).`);
        return;
      }

      const current = (await service.list(identity, inicio))[type];
      for (const item of items) {
        const same = current.find((row) => foldName(row.nome) === foldName(item.nome));
        const roleTaken = item.papel && current.find((row) => row.papel === item.papel && row.ativo);
        if (same || roleTaken) {
          cadastros[rateio][type].push({ ...item, existe: true });
          continue;
        }

        if (kind === 'relogio' && item.cliente !== undefined) {
          const client = item.cliente ? clientOf(item.cliente) : null;
          if (!client) {
            notes.push(`G3: ${item.nome} sem o cliente no backup: cadastre o relógio na tela.`);
            continue;
          }

          cadastros[rateio][type].push({ ...item, cliente: client.nome, existe: false });
          continue;
        }

        cadastros[rateio][type].push({ ...item, existe: false });
      }
    };
    await setupPlan(g1g2Setup, 'G1G2', 'categoria', 'categorias', extract.cadastros.g1g2Categorias);
    await setupPlan(g3Setup, 'G3', 'linha', 'linhas', extract.cadastros.g3Linhas);
    await setupPlan(g3Setup, 'G3', 'categoria', 'categorias', extract.cadastros.g3Categorias);
    await setupPlan(g3Setup, 'G3', 'relogio', 'relogios', extract.cadastros.g3Relogios);

    let modelo = null;
    if (extract.modelo) {
      const ativo = (await ablSetup.list(identity, inicio)).modelos.find((m) => m.ativo);
      if (ativo) notes.push(`ABL: o modelo do comunicado do SIGA não entra: "${ativo.nome}" já é o modelo ativo (DA-58).`);
      else modelo = { nome: 'Comunicado do SIGA', texto: extract.modelo.texto };
    }

    const closed = await competences.closedFrom(inicio, RATEIO_KEYS);
    if (closed) {
      erros.push(`O mês ${monthLabel(closed)} já está fechado: o mês inicial precisa ser depois dele (o cadastro não muda mês fechado).`);
    }

    // A vigência nova de cada parâmetro precisa caber (depois da vigência atual e de mês fechado), como na tela.
    for (const chave of new Set([...valores.map((v) => v.chave), ...distribuicoes.map((d) => d.chave)])) {
      const problem = await parameters.startProblem(chave, inicio);
      if (problem) erros.push(`${DEFINITION_BY_KEY.get(chave).label}: ${problem}`);
    }

    return { inicio, clientes, grupos: groups, areas, valores, distribuicoes, cadastros, modelo, sugestoes, naoImportado: notes, erros };
  }

  /** O que o aprovador vê no pedido (sem e-mail: os contatos vão só em número). */
  function summary(plan, justificativa) {
    const novos = plan.clientes.filter((c) => !c.existe);
    const lines = {
      'Mês inicial das vigências': monthLabel(plan.inicio),
      [`Clientes novos (${novos.length})`]: novos.map((c) => c.nome).join('; ') || '—',
      'Clientes que já existiam (não mudam)':
        plan.clientes
          .filter((c) => c.existe)
          .map((c) => c.nome)
          .join('; ') || '—',
      [`Grupos novos (${plan.grupos.filter((g) => !g.existe).length})`]:
        plan.grupos
          .filter((g) => !g.existe)
          .map((g) => `${g.codigo} (${g.nome})`)
          .join('; ') || '—',
      'Áreas do ABL': String(plan.areas.length),
      'Regra fiscal (emite NF e % de imposto)':
        novos
          .filter((c) => c.fiscal)
          .map((c) => `${c.nome}: ${c.fiscal.emiteNf ? `NF ${formatarNumeroPtBr(c.fiscal.pctImposto)}%` : 'sem NF'}`)
          .join('; ') || '—',
      'Códigos CV': String(novos.reduce((sum, c) => sum + c.codigos.length, 0)),
      'Nomes na planilha (aliases)': String(novos.reduce((sum, c) => sum + c.aliases.length, 0)),
      Contatos: `${novos.reduce((sum, c) => sum + c.contatos.length, 0)} contato(s) de ${novos.filter((c) => c.contatos.length).length} cliente(s)`,
    };
    for (const item of plan.valores) {
      const definition = DEFINITION_BY_KEY.get(item.chave);
      lines[definition.label] =
        item.cliente ??
        (definition.tipo === 'opcao'
          ? definition.opcoes[item.valor]
          : `${formatarNumeroPtBr(item.valor, { milhar: true })}${definition.tipo === 'percentual' ? '%' : definition.unidade ? ` ${definition.unidade}` : ''}`);
    }

    for (const table of plan.distribuicoes) {
      lines[DEFINITION_BY_KEY.get(table.chave).label] = table.itens
        .map((i) => `${i.cliente} ${formatarNumeroPtBr(i.percentual)}%`)
        .join('; ');
    }

    const novosItens = (list) => (list ?? []).filter((item) => !item.existe).length;
    if (plan.cadastros) {
      lines['Cadastros do G1+G2 (categorias novas)'] = String(novosItens(plan.cadastros.G1G2.categorias));
      lines['Cadastros do G3 (linhas, categorias e relógios novos)'] = [
        novosItens(plan.cadastros.G3.linhas),
        novosItens(plan.cadastros.G3.categorias),
        novosItens(plan.cadastros.G3.relogios),
      ].join(' / ');
    }

    if (plan.modelo) lines['Modelo do comunicado do ABL'] = plan.modelo.nome;
    const juntados = (plan.sugestoes ?? []).filter((s) => s.decisao === true);
    if (juntados.length) lines['De-para aceito (mesmo cliente)'] = juntados.map((s) => `${s.de} → ${s.para}`).join('; ');
    lines['Não importado (fazer na tela)'] = String(plan.naoImportado.length);
    lines.Justificativa = justificativa;
    return lines;
  }

  function justification(raw) {
    const value = typeof raw === 'string' ? raw.normalize('NFC').trim() : '';
    if (value === '') throw new ValidationError('justification-required', 'Informe a justificativa da carga.', { field: 'justificativa' });
    if (value.length > 500)
      throw new ValidationError('too-long', 'A justificativa pode ter até 500 caracteres.', { field: 'justificativa' });
    return value;
  }

  /** Aplica o plano aprovado (dentro da transação da aprovação): cada parte pelo caso de uso da tela, com o pedido. */
  async function apply(identity, plan, justificativa, correlationId, approval) {
    const options = { approval };
    const groupIds = new Map((await registryStore.listGroups()).map((g) => [g.code, g.id]));
    for (const group of plan.grupos) {
      if (groupIds.has(group.codigo)) continue;
      const created = await registry.createGroup(identity, { codigo: group.codigo, nome: group.nome }, correlationId, options);
      groupIds.set(group.codigo, created.id);
    }

    const clientIds = new Map();
    for (const client of plan.clientes) {
      if (client.existe) {
        const current = await registryStore.getClient(client.id);
        if (!current) {
          throw new ValidationError('client-gone', `O cliente ${client.nome} não existe mais no Pulso: reprove e faça a carga de novo.`);
        }

        clientIds.set(client.nome, current.id);
        continue;
      }

      const input = {
        nome: client.nome,
        grupos: client.grupos.map((codigo) => ({ grupo: groupIds.get(codigo), inicio: plan.inicio })),
        fiscal: client.fiscal ? [{ emiteNf: client.fiscal.emiteNf, pctImposto: ptBr(client.fiscal.pctImposto), inicio: plan.inicio }] : [],
        codigos: client.codigos.map((c) => ({ ...c, inicio: plan.inicio })),
        aliases: client.aliases,
      };
      const created = await registry.createClient(identity, input, correlationId, options);
      clientIds.set(client.nome, created.id);
      if (client.contatos.length) await registry.setContacts(identity, created.id, client.contatos, correlationId, options);
    }

    for (const area of plan.areas) {
      await ablSetup.save(
        identity,
        'areas',
        {
          cliente: clientIds.get(area.cliente),
          grupo: groupIds.get(area.grupo),
          ...(area.pctFixo !== undefined ? { pctFixo: ptBr(area.pctFixo) } : { area: ptBr(area.area) }),
          ...(area.marcadoPorPadrao === false ? { marcadoPorPadrao: false } : {}),
          inicio: plan.inicio,
          justificativa,
        },
        {},
        correlationId,
        options,
      );
    }

    for (const item of plan.valores) {
      const valor = item.cliente
        ? clientIds.get(item.cliente)
        : DEFINITION_BY_KEY.get(item.chave).tipo === 'opcao'
          ? item.valor
          : ptBr(item.valor);
      await parameters.proposeValue(identity, { chave: item.chave, valor, inicio: plan.inicio, justificativa }, correlationId, options);
    }

    for (const table of plan.distribuicoes) {
      const itens = table.itens.map((i) => ({
        cliente: clientIds.get(i.cliente),
        percentual: ptBr(i.percentual),
        ...(i.extras ? { extras: Object.fromEntries(Object.entries(i.extras).map(([k, v]) => [k, ptBr(v)])) } : {}),
      }));
      await parameters.proposeDistribution(
        identity,
        { chave: table.chave, inicio: plan.inicio, justificativa, itens },
        correlationId,
        options,
      );
    }

    // Itens 4, 5 e 8: cada item novo de cadastro pelo caso de uso da tela (com a vigência do mês inicial).
    const setupInput = { inicio: plan.inicio, justificativa, ativo: true };
    for (const [service, rateio, type] of [
      [g1g2Setup, 'G1G2', 'categorias'],
      [g3Setup, 'G3', 'linhas'],
      [g3Setup, 'G3', 'categorias'],
      [g3Setup, 'G3', 'relogios'],
    ]) {
      for (const item of plan.cadastros?.[rateio]?.[type] ?? []) {
        if (item.existe || !service) continue;
        const { cliente, ...fields } = item;
        delete fields.existe;
        await service.save(
          identity,
          type,
          { ...fields, ...setupInput, ...(cliente ? { cliente: clientIds.get(cliente) } : {}) },
          {},
          correlationId,
          options,
        );
      }
    }

    if (plan.modelo) {
      await ablSetup.save(
        identity,
        'modelos',
        { nome: plan.modelo.nome, texto: plan.modelo.texto, ordem: 1, ...setupInput },
        {},
        correlationId,
        options,
      );
    }

    return { id: null, clientes: clientIds.size, grupos: groupIds.size };
  }

  return Object.freeze({
    /** Prévia: o plano, o que não entra e os erros que impedem o envio. Nada é gravado. */
    async preview(identity, input) {
      await ensureCanLoad(identity);
      return buildPlan(identity, readInput(input));
    },

    /** Confirmar: refaz o plano e o manda para aprovação (UM pedido). Aprovado, a fila chama `execute`. */
    async submit(identity, input, correlationId, { approval } = {}) {
      await ensureCanLoad(identity);
      const reason = justification(input?.justificativa);
      const plan = approval ? input.plan : await buildPlan(identity, readInput(input));
      if (plan.erros.length) {
        throw new ValidationError('plan-errors', `A carga tem ${plan.erros.length} erro(s): corrija na prévia antes de enviar.`, {
          field: 'backup',
        });
      }

      return applyChange(
        { gate, audit, transaction },
        {
          actorUserId: identity.userId,
          actorLogin: identity.login,
          module: MODULE,
          operation: 'create',
          entityType: 'carga-siga',
          entityId: approval ? `carga-siga:${plan.inicio}` : null,
          correlationId,
          approval,
          origin: { kind: 'Carga inicial do SIGA', ...(input?.arquivo ? { fileName: String(input.arquivo).slice(0, 120) } : {}) },
          proposal: {
            label: `Carga inicial do SIGA (${plan.clientes.filter((c) => !c.existe).length} clientes, a partir de ${monthLabel(plan.inicio)})`,
            lockKey: LOCK,
            before: null,
            after: summary(plan, reason),
            routing: ROUTING,
            replay: { action: 'submit', args: { plan, justificativa: reason, arquivo: input?.arquivo ?? null } },
          },
        },
        async () => {
          const result = await apply(identity, plan, reason, correlationId, approval);
          return { before: null, after: summary(plan, reason), result };
        },
      );
    },
  });
}

/** Executor da fila: reexecuta a carga como quem pediu, com o plano gravado no pedido (o backup não é lido de novo). */
export const cargaSigaExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  if (action === 'submit')
    return service.submit(identity, { plan: args.plan, justificativa: args.justificativa, arquivo: args.arquivo }, request.correlationId, {
      approval,
    });
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};
