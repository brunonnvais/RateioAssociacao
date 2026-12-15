// E9.4 (Bruno, 19/11/2026; DA-82): leitura do BACKUP JSON do SIGA (botão "backup" da Home: `SIGA-backup-AAAA-MM-DD.json`,
// ou o espelho `SIGA-dados.json`) para a carga inicial. Pura: sem banco, rede nem relógio. Só as chaves dos rateios; o resto
// do backup (fotos, ATIVA, ATA, medidores…) é ignorado. Nomes de cliente chegam em TEXTO e viram cadastro por ID na carga.
//
// Formato do backup (SIGA v39.45, 22148 SIGA_BACKUP_KEYS / 22187 baixarBackupCompleto):
//   { app: 'SIGA', versao: 2, geradoEm, dados: { <chave>: <texto JSON> | null } }
// Chaves usadas (o que cada uma tem, sem dado real):
//   rateios_areas        { <grupo>: [{ nome, area, percentualFixo? }] }                    → grupos, cliente × grupo, áreas ABL
//   rateios_contatos     { <cliente>: [{ nome, email }] }                                   → contatos (dado pessoal)
//   rateios_lancamentos  [{ data, clientes: [{ nome, notaFiscal, pctImposto }] }]          → regra fiscal (o lançamento mais novo)
//   rateios_txadm_padrao número (%)                                                         → abl.tx_adm_padrao
//   energia_meses        [{ mes, clientes: [{ nome }] }]                                    → nomes (G1+G2)
//   energia_g3_meses     [{ mes, clientes: [{ nome }], rs: { mlTarifa, mlFonte, baseModo, relogios: { fp },
//                          manutG3: { cliente }, dist: { rel6: {cliente: fração}, vuc: {cliente: fração} } } }]
//   gerador_meses        { <mês>: { litrosHora, kwHora, precoLitro, manutKw, deprecKw, clientes: [{ nome, pct, cv }] } }
//   lixo_meses           { <mês>: { caminhao, pragas, admPct, pesos: { g12, xodo, swift, via }, ajPesos: { g12, xodo },
//                          xodoPctG12, swiftContrato, swiftPartG12, xodoSplitG2, xodoCv, swiftCv,
//                          clientes: [{ nome, pct, ajAdm, cv }] } }
//   rateios_comunicado_template  TEXTO (não JSON) do modelo do comunicado do ABL (22712)
//   rateios_imposto_padrao       número (%) que o SIGA sugere ao marcar NF (22629)
// Do G3, do gerador e do lixo vale o MÊS MAIS NOVO do backup (no SIGA, cada mês copia o anterior).
// Teste do Pedro de 12/12/2026 (NSI-231): também os cadastros do G1+G2 e do G3, o restaurante (Ediva), os papéis do lixo,
// as pesagens, o modelo do comunicado e o imposto padrão — o formato do SIGA está em siga-formato.js.
import {
  ABL_DESMARCADO_POR_PADRAO,
  G1G2_CATEGORIAS,
  G1G2_MANUTENCAO,
  G1G2_MANUTENCAO_MAXIMO_DA23,
  G3_BASE_MENOS_85,
  G3_CATEGORIAS,
  G3_CATEGORIAS_FORA,
  G3_CLIENTE_RESTAURANTE,
  G3_CM_FONTE,
  G3_LINHAS,
  G3_RELOGIOS,
  LIXO_CLIENTE_CONTRATO,
  LIXO_CLIENTE_DIVIDIDO,
  LIXO_PESOS,
} from './siga-formato.js';

/** Chaves do backup que a carga lê; o navegador manda só estas (o backup inteiro pode ter fotos e passar de MB). */
export const SIGA_KEYS = Object.freeze([
  'rateios_areas',
  'rateios_contatos',
  'rateios_lancamentos',
  'rateios_txadm_padrao',
  'energia_meses',
  'energia_g3_meses',
  'gerador_meses',
  'lixo_meses',
  'rateios_comunicado_template',
  'rateios_imposto_padrao',
]);

export class SigaBackupError extends Error {}

/**
 * Fração exata de um número do SIGA (frações continuadas): 0.19603960396039603 → 99/505. Null se não houver fração com
 * denominador até 1.000.000 a menos de 1e-12 (um número digitado que não é razão de pesagens).
 * @returns {{ num: bigint, den: bigint }|null}
 */
export function exactFraction(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  let [h0, h1, k0, k1] = [0n, 1n, 1n, 0n];
  let x = value;
  for (let step = 0; step < 40; step += 1) {
    const whole = Math.floor(x);
    const a = BigInt(whole);
    [h0, h1] = [h1, a * h1 + h0];
    [k0, k1] = [k1, a * k1 + k0];
    if (k1 > 1_000_000n) return null;
    if (Math.abs(value - Number(h1) / Number(k1)) < 1e-12) return { num: h1, den: k1 };
    const rest = x - whole;
    if (rest < 1e-15) return null;
    x = 1 / rest;
  }

  return null;
}

const gcd = (a, b) => (b === 0n ? a : gcd(b, a % b));

/**
 * Item 9: as frações dos pesos do lixo → pesagens em kg com as MESMAS proporções exatas (DA-55: o peso é kg ÷ total). Regra:
 * cada fração vira p/q exata; o total é o menor múltiplo comum dos q; o kg de cada um é fração × total. Ex.: 1980/10100,
 * 3720/10100, 1720/10100 e 2680/10100 → 99, 186, 86 e 134 kg (total 505): os mesmos pesos, mas não os kg da balança.
 * @returns {{ kg: Record<string, string>, total: string }|null}
 */
export function pesagensDasFracoes(pesos) {
  const fractions = Object.fromEntries(Object.entries(pesos).map(([key, value]) => [key, exactFraction(value)]));
  if (Object.values(fractions).some((f) => f === null)) return null;
  const lcm = Object.values(fractions).reduce((acc, f) => (acc * f.den) / gcd(acc, f.den), 1n);
  const kg = Object.fromEntries(Object.entries(fractions).map(([key, f]) => [key, ((f.num * lcm) / f.den).toString()]));
  const total = Object.values(kg).reduce((sum, v) => sum + BigInt(v), 0n);
  return total > 0n ? { kg, total: total.toString() } : null;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (raw) => (typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : '');
const finite = (raw) =>
  typeof raw === 'number' && Number.isFinite(raw)
    ? raw
    : typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))
      ? Number(raw)
      : null;
/**
 * Número do SIGA (float do JS) → texto decimal canônico. Tira só o ruído de ponto flutuante (0.1 * 100 = 10.000000000000002
 * → "10"); um número com muitas casas de verdade (52.67642024016139) fica como está (revisão da E9.4, B).
 */
export const decimalText = (value) => {
  const plain = (n) => (/e/i.test(String(n)) ? n.toFixed(15).replace(/\.?0+$/, '') : String(n));
  const rounded = Number.parseFloat(value.toPrecision(15));
  const significant = String(rounded)
    .replace(/^-?0*\.?0*/, '')
    .replace('.', '').length;
  return plain(significant <= 12 ? rounded : value);
};
const EMAIL = /^[^\s@()<>,;:"]+@[^\s@()<>,;:"]+\.[^\s@()<>,;:"]+$/; // o mesmo do cadastro (registry-service)
/** Texto canônico → pt-BR (vírgula decimal), como as telas e os serviços leem. */
export const ptBr = (canonical) => canonical.replace('.', ',');

/** Lê uma chave: o backup guarda cada valor como TEXTO JSON (ou já como objeto, no espelho). */
function readKey(dados, key) {
  const raw = dados[key];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw new SigaBackupError(`A chave "${key}" do backup não é um JSON válido.`);
  }
}

/** Meses de uma coleção (lista com `mes` ou objeto por mês), do mais antigo ao mais novo. */
function monthsOf(collection) {
  const rows = Array.isArray(collection)
    ? collection.filter((row) => isObject(row) && /^\d{4}-\d{2}$/.test(row.mes ?? '')).map((row) => [row.mes, row])
    : isObject(collection)
      ? Object.entries(collection).filter(([month, row]) => /^\d{4}-\d{2}$/.test(month) && isObject(row))
      : [];
  return rows.sort(([a], [b]) => a.localeCompare(b));
}

const latestOf = (collection) => monthsOf(collection).at(-1) ?? null;

/**
 * Lê o backup e devolve o que a carga usa, ainda com os nomes em texto. Recusa o que não é backup do SIGA.
 * @param {unknown} backup o JSON já lido
 */
export function readSigaBackup(backup) {
  if (!isObject(backup) || backup.app !== 'SIGA' || !isObject(backup.dados)) {
    throw new SigaBackupError('O arquivo não é um backup do SIGA (falta "app": "SIGA" e "dados").');
  }

  const dados = backup.dados;
  /** @type {Map<string, Set<string>>} nome em texto → origens (rateios) onde aparece */
  const names = new Map();
  const seen = (raw, origem) => {
    const name = text(raw);
    if (name === '' || name.length > 120) return null;
    if (!names.has(name)) names.set(name, new Set());
    names.get(name).add(origem);
    return name;
  };
  const naoImportado = [];
  const note = (item) => naoImportado.push(item);

  // ---------------------------------------------------------------- ABL: grupos e áreas
  const grupos = [];
  const areas = [];
  const areasRaw = readKey(dados, 'rateios_areas');
  if (isObject(areasRaw)) {
    for (const [groupName, rows] of Object.entries(areasRaw)) {
      const nome = text(groupName);
      if (nome === '' || !Array.isArray(rows)) continue;
      grupos.push(nome);
      for (const row of rows) {
        const cliente = seen(row?.nome, 'ABL');
        if (!cliente) continue;
        const area = finite(row?.area);
        const pctFixo = finite(row?.percentualFixo);
        // No SIGA, "percentualFixo" definido (mesmo 0) já faz o cliente ser de % fixo (revisão da E9.4, B).
        // Item 1 (DA-21): vacância e "Outros" entram com "Entra marcado no lançamento" = não.
        const marcadoPorPadrao = !ABL_DESMARCADO_POR_PADRAO.test(cliente);
        if (row?.percentualFixo !== undefined && row?.percentualFixo !== null) {
          if (pctFixo !== null && pctFixo > 0) areas.push({ grupo: nome, cliente, pctFixo: decimalText(pctFixo), marcadoPorPadrao });
          else note(`Área ABL de ${cliente} em ${nome}: % fixo vazio ou zero no SIGA; cadastre na tela.`);
        } else if (area !== null && area > 0) areas.push({ grupo: nome, cliente, area: decimalText(area), marcadoPorPadrao });
        else note(`Área ABL sem m² nem % fixo: ${cliente} em ${nome}.`);
      }
    }
  }

  // ---------------------------------------------------------------- ABL: contatos e regra fiscal
  const contatos = new Map();
  const contatosRaw = readKey(dados, 'rateios_contatos');
  if (isObject(contatosRaw)) {
    for (const [clientName, list] of Object.entries(contatosRaw)) {
      const cliente = seen(clientName, 'ABL');
      if (!cliente || !Array.isArray(list)) continue;
      // As regras do cadastro: nome e e-mail válidos, sem repetir; o resto vai para a lista do que não entra (revisão, A1).
      const valid = [...(contatos.get(cliente) ?? [])];
      for (const raw of list) {
        const contato = { nome: text(raw?.nome), email: text(raw?.email).toLowerCase() };
        if (contato.nome === '' || contato.nome.length > 120 || contato.email.length > 254 || !EMAIL.test(contato.email)) {
          note(`Contato de ${cliente} sem nome ou com e-mail inválido: não entra (cadastre na tela).`);
        } else if (!valid.some((c) => c.email === contato.email)) valid.push(contato);
      }

      if (valid.length) contatos.set(cliente, valid);
    }
  }

  const fiscal = new Map();
  /** Item 10: cliente → cada combinação (NF, %) vista nos lançamentos, com os números OPS (o SIGA decide por lançamento). */
  const fiscalVisto = new Map();
  const lancamentos = readKey(dados, 'rateios_lancamentos');
  if (Array.isArray(lancamentos)) {
    // O lançamento mais novo de cada cliente diz se ele emite NF e com que % (o SIGA guarda por lançamento): vira só o
    // PADRÃO do cadastro; no Pulso, cada lançamento pode mudar a NF com justificativa, como no SIGA (18:654).
    const ordered = [...lancamentos].filter(isObject).sort((a, b) => String(a.data ?? '').localeCompare(String(b.data ?? '')));
    for (const lancamento of ordered) {
      for (const row of Array.isArray(lancamento.clientes) ? lancamento.clientes : []) {
        const cliente = seen(row?.nome, 'ABL');
        if (!cliente) continue;
        const pct = finite(row?.pctImposto);
        const regra = {
          emiteNf: row?.notaFiscal === true,
          pctImposto: decimalText(row?.notaFiscal === true && pct !== null ? pct : 0),
        };
        fiscal.set(cliente, regra);
        const label = regra.emiteNf ? `NF ${ptBr(regra.pctImposto)}%` : 'sem NF';
        if (!fiscalVisto.has(cliente)) fiscalVisto.set(cliente, new Map());
        const ops = text(lancamento.numOps) || text(lancamento.data) || '(sem número)';
        fiscalVisto.get(cliente).set(label, [...(fiscalVisto.get(cliente).get(label) ?? []), ops]);
      }
    }

    for (const [cliente, vistos] of fiscalVisto) {
      if (vistos.size < 2) continue;
      note(
        `NF de ${cliente} varia por lançamento no SIGA (${[...vistos].map(([label, ops]) => `${label}: ${ops.join(', ')}`).join('; ')}): o cadastro fica com o do lançamento mais novo (${fiscal.get(cliente).emiteNf ? `NF ${ptBr(fiscal.get(cliente).pctImposto)}%` : 'sem NF'}) e cada lançamento do Pulso pode mudar, com justificativa.`,
      );
    }

    if (lancamentos.length)
      note(
        `Lançamentos do ABL (${lancamentos.length}): não entram na carga (são meses passados do SIGA); só a regra fiscal de cada cliente.`,
      );
  }

  // ---------------------------------------------------------------- parâmetros (valor e tabelas de divisão)
  const valores = [];
  const distribuicoes = [];
  const value = (chave, raw, origem) => {
    const number = finite(raw);
    if (number === null) return note(`${origem}: sem valor no backup.`);
    valores.push({ chave, valor: decimalText(number), origem });
  };

  const txAdm = readKey(dados, 'rateios_txadm_padrao');
  if (finite(txAdm) !== null) value('abl.tx_adm_padrao', finite(txAdm), 'ABL: taxa adm. padrão');
  else note('ABL: a taxa adm. padrão não está no backup (o SIGA usa 15% se nunca foi mudada); cadastre em Parâmetros.');

  // G1+G2: os nomes dos clientes (o kWh e os custos são do mês) e, item 4, as categorias de custo = as chaves de `custos` dos
  // meses do backup, na ordem do SIGA, com a descrição mostrada ao cliente e o papel da manutenção G1/G2 (DA-23).
  const cadastros = { g1g2Categorias: [], g3Linhas: [], g3Categorias: [], g3Relogios: [] };
  const g1g2Meses = monthsOf(readKey(dados, 'energia_meses'));
  const g1g2Cats = new Set();
  for (const [, row] of g1g2Meses) {
    for (const c of Array.isArray(row.clientes) ? row.clientes : []) seen(c?.nome, 'G1G2');
    if (isObject(row.custos)) for (const key of Object.keys(row.custos)) if (text(key)) g1g2Cats.add(text(key));
  }

  const known = G1G2_CATEGORIAS.map(([nome]) => nome);
  const g1g2Order = [...known.filter((nome) => g1g2Cats.has(nome)), ...[...g1g2Cats].filter((nome) => !known.includes(nome))];
  let padraoManutencao = null;
  for (const [index, nome] of g1g2Order.entries()) {
    const manutencao = G1G2_MANUTENCAO.exec(nome);
    if (manutencao) padraoManutencao = manutencao[1].replace(',', '.');
    cadastros.g1g2Categorias.push({
      nome: nome.slice(0, 80),
      ordem: index + 1,
      papel: manutencao ? 'MANUTENCAO_G1G2' : null,
      descricaoCliente: G1G2_CATEGORIAS.find(([known]) => known === nome)?.[1] ?? null,
    });
  }

  if (g1g2Meses.length && !g1g2Cats.size) note('G1+G2: o backup não tem custos por categoria: cadastre as categorias na tela.');
  if (padraoManutencao !== null) {
    // Item 7: o % padrão está no nome da categoria do SIGA (13:9); o máximo não existe no SIGA (DA-23, regra do Tadeu).
    valores.push({
      chave: 'g1g2.manutencao_pct_padrao',
      valor: padraoManutencao,
      origem: 'G1+G2: % padrão da manutenção (nome da categoria no SIGA)',
    });
    valores.push({
      chave: 'g1g2.manutencao_pct_maximo',
      valor: G1G2_MANUTENCAO_MAXIMO_DA23,
      origem: 'G1+G2: % máximo da manutenção (não existe no SIGA: DA-23, regra do Tadeu)',
    });
  }

  // G3: o mês mais novo.
  const g3 = monthsOf(readKey(dados, 'energia_g3_meses'));
  for (const [, row] of g3) for (const c of Array.isArray(row.clientes) ? row.clientes : []) seen(c?.nome, 'G3');
  // Revisão da E9.4 (M1): o rs nasce sob demanda no SIGA; vale o último mês que o tem.
  const g3Latest = [...g3].reverse().find(([, row]) => isObject(row.rs));
  if (!g3Latest && g3.length) note('G3: nenhum mês do backup tem o rateio R$ (rs): os parâmetros do G3 ficam para a tela.');
  if (g3Latest) {
    const [mes, { rs }] = g3Latest;
    const from = `G3 (${mes})`;
    if (rs.mlFonte === 'fixo' || rs.mlFonte === 'mes') {
      valores.push({
        chave: 'g3.ml_tarifa_fonte',
        valor: rs.mlFonte === 'mes' ? 'DO_MES' : 'FIXO',
        origem: `${from}: fonte do Mercado Livre`,
      });
    } else note(`${from}: fonte do Mercado Livre fora do padrão do SIGA; escolha em Parâmetros.`);
    if (finite(rs.mlTarifa) !== null) value('g3.ml_tarifa_fixo', rs.mlTarifa, `${from}: Mercado Livre fixo`);
    if (rs.baseModo === 'planilha' || rs.baseModo === 'normalizado') {
      valores.push({
        chave: 'g3.base_modo',
        valor: rs.baseModo === 'normalizado' ? 'NORMALIZADO' : 'COMO_PLANILHA',
        origem: `${from}: base do CM %`,
      });
    } else note(`${from}: base do CM % fora do padrão do SIGA; escolha em Parâmetros.`);
    if (finite(rs.relogios?.fp) !== null) value('g3.fator_relogio', rs.relogios.fp, `${from}: fator dos relógios`);
    const manut = seen(rs.manutG3?.cliente, 'G3');
    if (manut)
      valores.push({ chave: 'g3.cliente_manutencao_designada', cliente: manut, origem: `${from}: cliente da manutenção designada` });
    for (const [key, chave, label] of [
      ['rel6', 'g3.vestiario', 'tabela do vestiário (Relógio 6)'],
      ['vuc', 'g3.vuc', 'tabela das tomadas VUC'],
    ]) {
      const table = rs.dist?.[key];
      if (!isObject(table)) continue;
      const itens = Object.entries(table)
        .map(([nome, fraction]) => ({ cliente: seen(nome, 'G3'), pct: finite(fraction) }))
        .filter((i) => i.cliente && i.pct !== null)
        .map((i) => ({ cliente: i.cliente, percentual: decimalText(i.pct * 100) }));
      if (itens.length) distribuicoes.push({ chave, itens, origem: `${from}: ${label}` });
    }

    if (Array.isArray(rs.excecoes) && rs.excecoes.length)
      note(`${from}: exceções do mês não entram (são ajustes do mês, lançados na competência).`);
    note('G3: o CM % ALVO por cliente fica para cadastrar em Parâmetros.');
  }

  if (g3.length) {
    // Item 5: os cadastros do G3 como o cálculo do SIGA os usa (siga-formato.js): as 16 linhas do espelho ENEL, as
    // categorias de custo que aparecem nos meses (com o papel e o "entra em A") e os 5 relógios internos.
    cadastros.g3Linhas = G3_LINHAS.map(([, nome, unidade, papel], index) => ({ nome, unidade, papel, ordem: index + 1 }));
    const g3Cats = new Set();
    for (const [, row] of g3) if (isObject(row.custos)) for (const key of Object.keys(row.custos)) if (text(key)) g3Cats.add(text(key));
    cadastros.g3Categorias = G3_CATEGORIAS.filter(([nome]) => g3Cats.has(nome) || g3Cats.size === 0).map(
      ([nome, entraEmA, papel], index) => ({
        nome,
        entraEmA,
        papel,
        ordem: index + 1,
      }),
    );
    const outras = [...g3Cats].filter((nome) => !G3_CATEGORIAS.some(([known]) => known === nome) && !G3_CATEGORIAS_FORA.includes(nome));
    if (outras.length) note(`G3: categorias do SIGA fora do cálculo (não entram): ${outras.join(', ')}.`);
    // Item 6: o restaurante (Ediva) é cliente no Pulso: recebe o próprio relógio.
    seen(G3_CLIENTE_RESTAURANTE, 'G3');
    cadastros.g3Relogios = G3_RELOGIOS.map((relogio, index) => ({
      nome: relogio.nome,
      unidade: relogio.unidade,
      destino: relogio.destino,
      ...(relogio.cliente ? { cliente: seen(relogio.cliente, 'G3') } : {}),
      ...(relogio.distribuicao ? { distribuicao: relogio.distribuicao } : {}),
      ordem: index + 1,
    }));

    // Item 7: fonte do CM % (o mês mais novo; 19942) e o cliente da base C − manutenção 85% (20455, /seara/i).
    const [mes, latest] = g3.at(-1);
    const fonte = latest.cmPctFonte || (isObject(latest.regraCm) ? 'regra' : 'simples');
    if (G3_CM_FONTE[fonte]) valores.push({ chave: 'g3.cm_fonte_padrao', valor: G3_CM_FONTE[fonte], origem: `G3 (${mes}): fonte do CM %` });
    const g3Names = g3.flatMap(([, row]) => (Array.isArray(row.clientes) ? row.clientes : []).map((c) => text(c?.nome)));
    const seara = [...new Set(g3Names)].find((nome) => G3_BASE_MENOS_85.test(nome));
    if (seara) {
      valores.push({
        chave: 'g3.cliente_base_menos_manutencao_85',
        cliente: seen(seara, 'G3'),
        origem: `G3 (${mes}): cliente com base C − manutenção 85%`,
      });
    } else note('G3: nenhum cliente do G3 é o da base C − manutenção 85% (no SIGA, o nome com "Seara"): escolha em Parâmetros.');
  }

  // Gerador: o mês mais novo.
  const codigos = [];
  const gerador = latestOf(readKey(dados, 'gerador_meses'));
  if (gerador) {
    const [mes, m] = gerador;
    const from = `Gerador (${mes})`;
    value('gerador.litros_hora', m.litrosHora, `${from}: consumo (L/h)`);
    value('gerador.kw_hora', m.kwHora, `${from}: geração (kW)`);
    value('gerador.preco_diesel', m.precoLitro, `${from}: preço do diesel (vale nos meses sem o diesel lançado, DA-81)`);
    value('gerador.manutencao_kw', m.manutKw, `${from}: manutenção por kW`);
    value('gerador.depreciacao_kw', m.deprecKw, `${from}: depreciação por kW`);
    const itens = [];
    for (const c of Array.isArray(m.clientes) ? m.clientes : []) {
      const cliente = seen(c?.nome, 'GERADOR');
      if (!cliente) continue;
      if (finite(c.pct) !== null) itens.push({ cliente, percentual: decimalText(finite(c.pct)) });
      if (text(c.cv)) codigos.push({ cliente, rateio: 'GERADOR', tipo: 'CV', codigo: text(c.cv) });
    }
    if (itens.length) distribuicoes.push({ chave: 'gerador.clientes', itens, origem: `${from}: divisão entre os clientes` });
  }

  // Lixo: o mês mais novo.
  const lixo = latestOf(readKey(dados, 'lixo_meses'));
  if (lixo) {
    const [mes, m] = lixo;
    const from = `Lixo (${mes})`;
    value('lixo.adm_pct', m.admPct, `${from}: taxa adm.`);
    value('lixo.caminhao', m.caminhao, `${from}: caminhão`);
    value('lixo.pragas', m.pragas, `${from}: controle de pragas`);
    if (finite(m.ajPesos?.g12) !== null)
      value('lixo.ajuste_peso_g12', finite(m.ajPesos.g12) * 100, `${from}: ajuste do peso do bloco G1/G2`);
    if (finite(m.ajPesos?.xodo) !== null)
      value('lixo.ajuste_peso_cliente_g2g3', finite(m.ajPesos.xodo) * 100, `${from}: ajuste do peso do cliente dividido G2/G3`);
    value('lixo.cliente_g2g3_pct_g12', m.xodoPctG12, `${from}: % do bloco G1/G2 ao cliente dividido`);
    value('lixo.cliente_g2g3_parte_g2', m.xodoSplitG2, `${from}: parte G2 do cliente dividido`);
    value('lixo.contrato_valor', m.swiftContrato, `${from}: valor do contrato fixo`);
    value('lixo.contrato_parte_g12', m.swiftPartG12, `${from}: parte do excedente ao bloco G1/G2`);
    const itens = [];
    for (const c of Array.isArray(m.clientes) ? m.clientes : []) {
      const cliente = seen(c?.nome, 'LIXO');
      if (!cliente) {
        if ((finite(c?.pct) ?? 0) > 0)
          note(`${from}: um cliente do bloco G1/G2 sem nome tem ${decimalText(finite(c.pct))}%; não entra na tabela.`);
        continue;
      }
      if (finite(c.pct) !== null) {
        itens.push({ cliente, percentual: decimalText(finite(c.pct)), extras: { ajusteAdm: decimalText(finite(c.ajAdm) ?? 0) } });
      }
      if (text(c.cv)) codigos.push({ cliente, rateio: 'LIXO', tipo: 'CV', codigo: text(c.cv) });
    }
    if (itens.length) distribuicoes.push({ chave: 'lixo.clientes', itens, origem: `${from}: clientes do bloco G1/G2` });
    // Item 7: os dois papéis do lixo têm nome fixo no código do SIGA (17046-17047): viram cliente (com o de-para da prévia),
    // o parâmetro do papel e o código CV do lixo.
    for (const [nome, chave, cv, label] of [
      [LIXO_CLIENTE_DIVIDIDO, 'lixo.cliente_g2g3', m.xodoCv, 'cliente dividido G2/G3'],
      [LIXO_CLIENTE_CONTRATO, 'lixo.cliente_contrato', m.swiftCv, 'cliente com contrato fixo'],
    ]) {
      const cliente = seen(nome, 'LIXO');
      valores.push({ chave, cliente, origem: `${from}: ${label}` });
      if (text(cv)) codigos.push({ cliente, rateio: 'LIXO', tipo: 'CV', codigo: text(cv) });
    }

    // Item 9: as pesagens. No SIGA são frações (07:16); no Pulso, kg (DA-55). Mesmas proporções exatas (pesagensDasFracoes).
    if (isObject(m.pesos)) {
      const pesagens = pesagensDasFracoes(Object.fromEntries(LIXO_PESOS.map(([key]) => [key, finite(m.pesos[key]) ?? Number.NaN])));
      if (pesagens) {
        for (const [key, chave, label] of LIXO_PESOS) {
          valores.push({
            chave,
            valor: pesagens.kg[key],
            origem: `${from}: pesagem do ${label} (proporção do SIGA em kg, total ${pesagens.total})`,
          });
        }

        note(
          `Lixo: as pesagens do SIGA são proporções; entram em kg com as mesmas proporções exatas (total ${pesagens.total} kg), não os kg da balança. Para os kg reais, lance a pesagem do mês (DA-81).`,
        );
      } else note(`${from}: os pesos do lixo não são frações exatas de uma pesagem: cadastre as pesagens em Parâmetros.`);
    } else note(`${from}: o backup não tem os pesos do lixo: cadastre as pesagens em Parâmetros.`);
  }

  // Item 8: o modelo do comunicado do ABL (texto puro no backup; não é JSON).
  const rawTemplate = dados.rateios_comunicado_template;
  const modelo =
    typeof rawTemplate === 'string' && rawTemplate.trim() !== ''
      ? { texto: rawTemplate.normalize('NFC').replace(/\r\n?/g, '\n').trim() }
      : null;
  if (!modelo)
    note('ABL: o backup não tem o modelo do comunicado (o SIGA usa o texto padrão dele): cadastre o modelo em Cadastros do ABL.');
  else if (modelo.texto.length > 4000) note('ABL: o modelo do comunicado do SIGA passa de 4.000 caracteres: não entra (cadastre na tela).');

  // Item 18: o % de imposto que o SIGA sugere ao marcar NF (14,25% se nunca foi mudado).
  const impostoPadrao = readKey(dados, 'rateios_imposto_padrao');
  if (finite(impostoPadrao) !== null) value('abl.imposto_padrao', finite(impostoPadrao), 'ABL: imposto padrão ao marcar NF');
  else note('ABL: o imposto padrão ao marcar NF não está no backup (o SIGA usa 14,25% se nunca foi mudado); cadastre em Parâmetros.');

  note('CNPJ, razão social e vigências diferentes do mês inicial não existem no SIGA: completar depois, no cadastro.');

  return {
    nomes: [...names.entries()]
      .map(([nome, origens]) => ({ nome, origens: [...origens].sort() }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    grupos,
    areas,
    contatos: [...contatos.entries()].map(([cliente, lista]) => ({ cliente, contatos: lista })),
    fiscal: [...fiscal.entries()].map(([cliente, regra]) => ({ cliente, ...regra })),
    codigos,
    valores,
    distribuicoes,
    cadastros,
    modelo: modelo && modelo.texto.length <= 4000 ? modelo : null,
    naoImportado,
  };
}
