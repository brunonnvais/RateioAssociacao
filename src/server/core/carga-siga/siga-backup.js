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
//   lixo_meses           { <mês>: { caminhao, pragas, admPct, ajPesos: { g12, xodo }, xodoPctG12, swiftContrato,
//                          swiftPartG12, xodoSplitG2, clientes: [{ nome, pct, ajAdm, cv }] } }
// Do G3, do gerador e do lixo vale o MÊS MAIS NOVO do backup (no SIGA, cada mês copia o anterior).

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
]);

export class SigaBackupError extends Error {}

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
        if (row?.percentualFixo !== undefined && row?.percentualFixo !== null) {
          if (pctFixo !== null && pctFixo > 0) areas.push({ grupo: nome, cliente, pctFixo: decimalText(pctFixo) });
          else note(`Área ABL de ${cliente} em ${nome}: % fixo vazio ou zero no SIGA; cadastre na tela.`);
        } else if (area !== null && area > 0) areas.push({ grupo: nome, cliente, area: decimalText(area) });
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
  const lancamentos = readKey(dados, 'rateios_lancamentos');
  if (Array.isArray(lancamentos)) {
    // O lançamento mais novo de cada cliente diz se ele emite NF e com que % (o SIGA guarda por lançamento).
    const ordered = [...lancamentos].filter(isObject).sort((a, b) => String(a.data ?? '').localeCompare(String(b.data ?? '')));
    for (const lancamento of ordered) {
      for (const row of Array.isArray(lancamento.clientes) ? lancamento.clientes : []) {
        const cliente = seen(row?.nome, 'ABL');
        if (!cliente) continue;
        const pct = finite(row?.pctImposto);
        fiscal.set(cliente, {
          emiteNf: row?.notaFiscal === true,
          pctImposto: decimalText(row?.notaFiscal === true && pct !== null ? pct : 0),
        });
      }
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

  // G1+G2: só os nomes dos clientes (os custos e o kWh são do mês).
  for (const [, row] of monthsOf(readKey(dados, 'energia_meses'))) {
    for (const c of Array.isArray(row.clientes) ? row.clientes : []) seen(c?.nome, 'G1G2');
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
    note('G3: relógios e categorias de custo (Cadastros do G3) e o CM % ALVO por cliente ficam para cadastrar na tela.');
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
    note(
      `Lixo: o cliente dividido G2/G3 e o cliente com contrato fixo não têm nome no backup do SIGA (só campos do código): escolha os dois em Parâmetros depois da carga e cadastre os códigos CV deles${
        [m.xodoCv, m.swiftCv].some((v) => text(v)) ? ` (no backup: ${[m.xodoCv, m.swiftCv].map(text).filter(Boolean).join(' e ')})` : ''
      }.`,
    );
    note('Lixo: as pesagens são frações no SIGA (não kg) e, desde a DA-81, são lançadas no mês; não entram como parâmetro.');
  }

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
    naoImportado,
  };
}
