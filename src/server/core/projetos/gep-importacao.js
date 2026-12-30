// NSI-36 (SIGA v39.68:507-576): importação da planilha GEP ("GEP_Controle_Portfolio_Projetos"), regra pura. Recebe as abas já
// lidas (linhas de células, adapters/xlsx/read-workbook.js) e a carteira atual, e devolve o PLANO: o que cada projeto ganha.
// Nada é gravado aqui; o serviço mostra a prévia e só grava na confirmação, com o plano refeito dentro da transação.
// Como o SIGA:
//  - aba "Portfólio GEP" (cabeçalho com Código e Projeto); o projeto casa pelo código (sem caixa); código novo = projeto novo;
//  - célula vazia não apaga nada; só entra o que mudou; prioridade fora de Alta/Média/Baixa é ignorada;
//  - status Bloqueado/Suspenso vira status manual (motivo: o que já havia, a pendência da linha ou "importado da planilha");
//  - a "Pendência / Risco" vira um risco no diário, se ainda não houver um com o mesmo texto;
//  - aba "Cronograma por etapas": responsável, datas e observação quando preenchidos; o % só sobe; célula fracionária (0,5) vale
//    × 100; "Concluído" vale 100%;
//  - a fase atual (ou o status Concluído) da aba Portfólio marca como concluídas as etapas anteriores, se o cronograma não marcou.
// Diferente do SIGA (regras do Pulso): erro de data, número ou tamanho aparece na prévia e impede a importação (nunca se
// adivinha, como no leitor de números); projeto arquivado não é alterado (aviso); nada é apagado.
import { lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { ValidationError } from '../shared/errors.js';
import { GEP_ENTREGA, GEP_ETAPAS, GEP_PRIORIDADES, faseIdx, isIsoDate } from './gep.js';
import { PROJETO_LIMITES, parseCentavos } from './projetos-service.js';

export const IMPORTACAO_LIMITES = Object.freeze({ linhas: 5000, erros: 50 });

/** Texto para comparar cabeçalhos e nomes: sem acento, maiúsculo, espaços juntados (gmpNormDesc do SIGA). */
export const normalizar = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

const textoCel = (v) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());
const textoMultilinha = (v) => (v === null || v === undefined ? '' : String(v).trim());

/** Data da célula: número de série do Excel, dd/mm/aaaa (ou aa) ou aaaa-mm-dd. Vazio → null. Outra coisa → erro. */
export function dataCel(v) {
  if (v === null || v === undefined || v === '') return { ok: true, valor: null };
  if (typeof v === 'number') {
    if (!(v > 20000 && v < 80000)) return { ok: false, erro: 'data inválida' };
    return { ok: true, valor: new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000).toISOString().slice(0, 10) };
  }

  const s = String(v).trim();
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
  const iso = m
    ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    : (m = /^\d{4}-\d{2}-\d{2}$/.exec(s)) && m[0];
  return iso && isIsoDate(iso) ? { ok: true, valor: iso } : { ok: false, erro: `data inválida ("${s.slice(0, 20)}")` };
}

/** % da etapa: número (fração 0..1 vale × 100: célula em % guarda 100% como 1) ou texto pt-BR com ou sem "%"; arredonda e limita a 0..100. */
export function pctCel(v) {
  if (v === null || v === undefined || v === '') return { ok: true, valor: 0 };
  let n;
  if (typeof v === 'number') n = v;
  else {
    const lido = lerNumeroPtBr(String(v).replace(/%/g, '').trim(), { tipo: 'decimal', casas: 6 });
    if (!lido.ok) return { ok: false, erro: `percentual inválido ("${String(v).slice(0, 20)}")` };
    n = Number(lido.valor);
  }

  if (!Number.isFinite(n)) return { ok: false, erro: 'percentual inválido' };
  if (typeof v === 'number' ? n > 0 && n <= 1 : n > 0 && n < 1) n *= 100;
  return { ok: true, valor: Math.round(Math.max(0, Math.min(100, n))) };
}

const centavosDoNumero = (v) => {
  const c = Math.round(v * 100);
  return Math.abs(v * 100 - c) < 1e-6 ? (c / 100).toFixed(2).replace('.', ',') : v;
};

/** Dinheiro da célula → centavos (0 = vazio). Texto: tira "R$" e espaços; o resto é o leitor pt-BR (ambíguo é erro). */
function centavosCel(v, rotulo) {
  if (v === null || v === undefined || v === '') return { ok: true, valor: 0 };
  try {
    // Número da célula (fórmula guardada pode vir com resto de vírgula flutuante): arredonda aos centavos se o resto é só isso.
    const bruto = typeof v === 'number' ? centavosDoNumero(v) : String(v).replace(/R\$/gi, '').replace(/\s/g, '');
    return { ok: true, valor: parseCentavos(bruto, 'orcamento', rotulo) };
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, erro: error.message };
    throw error;
  }
}

/** Acha a aba e a linha de cabeçalho (com "CODIGO" e uma coluna que começa por `chave`); `ix(nome)` = 1ª coluna que começa assim. */
function lerAba(abas, nome, chave) {
  if (!nome) return null;
  const linhas = abas[nome] ?? [];
  const hi = linhas.findIndex((r) => r.some((v) => normalizar(v) === 'CODIGO') && r.some((v) => normalizar(v).startsWith(chave)));
  if (hi < 0) return null;
  const cab = linhas[hi].map(normalizar);
  const iCod = cab.indexOf('CODIGO');
  return {
    nome,
    ix: (n) => cab.findIndex((h) => h.startsWith(n)),
    linhas: linhas
      .map((r, k) => ({ r, numero: k + 1 }))
      .slice(hi + 1)
      .filter(({ r }) => textoCel(r[iCod])),
  };
}

const PRIORIDADE_POR_ROTULO = Object.fromEntries(Object.entries(GEP_PRIORIDADES).map(([k, v]) => [v, k]));
const etapaPorNome = (v) => GEP_ETAPAS.findIndex((e) => normalizar(e.nome) === normalizar(v));
const ROTULOS = Object.freeze({
  nome: 'nome',
  area: 'área / local',
  responsavel: 'responsável',
  patrocinador: 'patrocinador',
  proximaEntrega: 'próxima entrega',
  prioridade: 'prioridade',
  inicioPrevisto: 'início previsto',
  terminoPrevisto: 'término previsto',
  terminoReal: 'término realizado',
  orcamentoPrevistoCentavos: 'orçamento previsto',
  orcamentoRealCentavos: 'realizado',
});
const LIMITE_TEXTO = Object.freeze({
  nome: PROJETO_LIMITES.nome,
  area: PROJETO_LIMITES.curto,
  responsavel: PROJETO_LIMITES.curto,
  patrocinador: PROJETO_LIMITES.curto,
  proximaEntrega: PROJETO_LIMITES.proximaEntrega,
});

/**
 * @param {{ nomes: string[], abas: Record<string, unknown[][]> }} planilha as abas lidas
 * @param {Array<{ projeto: object, etapas: object[], diario: object[] }>} carteira todos os projetos (ativos e arquivados)
 * @param {string} hoje AAAA-MM-DD
 * @returns {{ abas: { portfolio: string, cronograma: string|null }, itens: object[], avisos: string[], erros: string[] }}
 */
export function planejarImportacao(planilha, carteira, hoje) {
  const aba = (re) => planilha.nomes.find((n) => re.test(normalizar(n)));
  const port = lerAba(planilha.abas, aba(/PORTFOLIO/) ?? planilha.nomes[0], 'PROJETO');
  if (!port) {
    throw new ValidationError('no-portfolio', 'Não achei a aba "Portfólio GEP" com o cabeçalho Código / Projeto.', { field: 'arquivo' });
  }

  const cr = lerAba(planilha.abas, aba(/CRONOGRAMA/), 'ETAPA');
  if (port.linhas.length + (cr?.linhas.length ?? 0) > IMPORTACAO_LIMITES.linhas) {
    throw new ValidationError('too-many-rows', `A planilha passa de ${IMPORTACAO_LIMITES.linhas} linhas.`, { field: 'arquivo' });
  }

  const erros = [];
  const avisos = cr ? [] : ['Aba "Cronograma por etapas" não encontrada: só o portfólio foi lido.'];
  const erro = (abaNome, numero, msg) => erros.push(`Aba "${abaNome}", linha ${numero}: ${msg.replace(/\.$/, '')}.`);
  const porCodigo = new Map(carteira.map((x) => [normalizar(x.projeto.codigo ?? ''), x]).filter(([c]) => c));
  /** @type {Map<string, object>} código → item do plano */
  const plano = new Map();

  const c = Object.fromEntries(
    Object.entries({
      cod: 'CODIGO',
      nome: 'PROJETO',
      area: 'AREA',
      responsavel: 'RESPONSAVEL',
      patrocinador: 'PATROCINADOR',
      prioridade: 'PRIORIDADE',
      fase: 'FASE',
      status: 'STATUS',
      inicioPrevisto: 'INICIO',
      terminoPrevisto: 'TERMINO PREVISTO',
      terminoReal: 'TERMINO REALIZADO',
      orcamentoPrevistoCentavos: 'ORCAMENTO',
      orcamentoRealCentavos: 'REALIZADO',
      proximaEntrega: 'PROXIMA',
      risco: 'PENDENCIA',
    }).map(([k, h]) => [k, port.ix(h)]),
  );
  const val = (r, k) => (c[k] >= 0 ? r[c[k]] : '');

  for (const { r, numero } of port.linhas) {
    const codigo = normalizar(val(r, 'cod'));
    const nome = textoCel(val(r, 'nome'));
    if (!codigo || !nome) continue;
    if (codigo.length > PROJETO_LIMITES.codigo) {
      erro(port.nome, numero, `código com mais de ${PROJETO_LIMITES.codigo} caracteres`);
      continue;
    }

    const existente = porCodigo.get(codigo) ?? null;
    if (existente?.projeto.situacao === 'ARQUIVADO') {
      avisos.push(`${codigo}: projeto arquivado, não foi alterado (reative antes de importar).`);
      plano.set(codigo, { codigo, arquivado: true });
      continue;
    }

    if (plano.has(codigo)) {
      erro(port.nome, numero, `o código ${codigo} aparece duas vezes`);
      continue;
    }

    const atual = existente?.projeto ?? {};
    const lidos = { nome };
    for (const k of ['area', 'responsavel', 'patrocinador', 'proximaEntrega']) lidos[k] = textoCel(val(r, k));
    for (const [k, limite] of Object.entries(LIMITE_TEXTO)) {
      if (lidos[k].length > limite) erro(port.nome, numero, `${ROTULOS[k]} com mais de ${limite} caracteres`);
    }

    const prio = PRIORIDADE_POR_ROTULO[textoCel(val(r, 'prioridade'))];
    if (prio) lidos.prioridade = prio;
    for (const k of ['inicioPrevisto', 'terminoPrevisto', 'terminoReal']) {
      const d = dataCel(val(r, k));
      if (d.ok) lidos[k] = d.valor;
      else erro(port.nome, numero, `${ROTULOS[k]}: ${d.erro}`);
    }

    for (const k of ['orcamentoPrevistoCentavos', 'orcamentoRealCentavos']) {
      const n = centavosCel(val(r, k), ROTULOS[k]);
      if (n.ok)
        lidos[k] = n.valor || null; // 0 = vazio (o SIGA só grava número diferente de zero)
      else erro(port.nome, numero, n.erro);
    }

    const campos = {};
    for (const [k, v] of Object.entries(lidos)) {
      if (v !== '' && v !== null && v !== undefined && String(atual[k] ?? '') !== String(v)) campos[k] = v;
    }

    const status = textoCel(val(r, 'status'));
    const risco = textoMultilinha(val(r, 'risco'));
    if (risco.length > PROJETO_LIMITES.diario)
      erro(port.nome, numero, `pendência / risco com mais de ${PROJETO_LIMITES.diario} caracteres`);
    const item = {
      codigo,
      novo: !existente,
      id: existente?.projeto.id ?? null,
      nome,
      campos,
      status: null,
      riscoNovo: null,
      etapas: {},
      fasePlan: etapaPorNome(val(r, 'fase')),
      concluidoPlan: normalizar(status) === 'CONCLUIDO',
      etapasAtuais: existente?.etapas ?? GEP_ETAPAS.map(() => ({ pct: 0 })),
    };
    const statusKey = { BLOQUEADO: 'BLOQUEADO', SUSPENSO: 'SUSPENSO' }[normalizar(status)];
    if (statusKey && atual.statusManual !== statusKey) {
      item.status = {
        statusManual: statusKey,
        statusMotivo: (atual.statusMotivo || risco || 'importado da planilha').slice(0, PROJETO_LIMITES.statusMotivo),
      };
    }

    if (risco && !(existente?.diario ?? []).some((d) => d.texto === risco)) item.riscoNovo = risco;
    plano.set(codigo, item);
  }

  if (cr) {
    const k = Object.fromEntries(
      Object.entries({
        cod: 'CODIGO',
        etapa: 'ETAPA',
        responsavel: 'RESPONSAVEL',
        inicio: 'DATA INICIO',
        fim: 'DATA FIM',
        status: 'STATUS',
        pct: '% CONCL',
        observacao: 'OBSERV',
      }).map(([chave, h]) => [chave, cr.ix(h)]),
    );
    const cel = (r, chave) => (k[chave] >= 0 ? r[k[chave]] : '');
    for (const { r, numero } of cr.linhas) {
      const item = plano.get(normalizar(cel(r, 'cod')));
      if (!item || item.arquivado) continue;
      const i = etapaPorNome(cel(r, 'etapa'));
      if (i < 0) continue;
      const atual = { ...item.etapasAtuais[i], ...(item.etapas[i] ?? {}) };
      const muda = {};
      const resp = textoCel(cel(r, 'responsavel'));
      if (resp.length > PROJETO_LIMITES.curto) erro(cr.nome, numero, `responsável com mais de ${PROJETO_LIMITES.curto} caracteres`);
      else if (resp && resp !== (atual.responsavel ?? '')) muda.responsavel = resp;
      for (const campo of ['inicio', 'fim']) {
        const d = dataCel(cel(r, campo));
        if (!d.ok) erro(cr.nome, numero, `${campo === 'inicio' ? 'data início' : 'data fim'}: ${d.erro}`);
        else if (d.valor && d.valor !== atual[campo]) muda[campo] = d.valor;
      }

      const obs = textoMultilinha(cel(r, 'observacao'));
      if (obs.length > PROJETO_LIMITES.observacao) erro(cr.nome, numero, `observação com mais de ${PROJETO_LIMITES.observacao} caracteres`);
      else if (obs && obs !== (atual.observacao ?? '')) muda.observacao = obs;
      const p = pctCel(cel(r, 'pct'));
      if (!p.ok) erro(cr.nome, numero, p.erro);
      const pct = normalizar(cel(r, 'status')) === 'CONCLUIDO' ? 100 : p.ok ? p.valor : 0;
      if (pct > (Number(atual.pct) || 0)) muda.pct = pct;
      if (Object.keys(muda).length) item.etapas[i] = { ...(item.etapas[i] ?? {}), ...muda };
    }
  }

  // Fase/status da aba Portfólio marcam as etapas anteriores, se o cronograma não as concluiu (v39.68:567-572).
  const itens = [];
  for (const item of plano.values()) {
    if (item.arquivado) continue;
    const alvo = item.concluidoPlan ? GEP_ENTREGA + 1 : Math.max(item.fasePlan, 0);
    const depois = item.etapasAtuais.map((e, i) => ({ ...e, ...(item.etapas[i] ?? {}) }));
    if (alvo > 0 && faseIdx(depois) < alvo) {
      for (let i = 0; i < alvo; i += 1) if ((Number(depois[i].pct) || 0) < 100) item.etapas[i] = { ...(item.etapas[i] ?? {}), pct: 100 };
      item.marcouAte = GEP_ETAPAS[alvo - 1].nome;
    }

    const mudancas = [
      ...Object.keys(item.campos).map((kk) => ROTULOS[kk]),
      ...(item.status ? [`status ${item.status.statusManual === 'BLOQUEADO' ? 'Bloqueado' : 'Suspenso'}`] : []),
      ...(item.riscoNovo ? ['pendência/risco no diário'] : []),
      ...Object.keys(item.etapas).map((i) => `etapa ${GEP_ETAPAS[i].nome}`),
    ];
    const limpo = {
      codigo: item.codigo,
      novo: item.novo,
      id: item.id,
      nome: item.nome,
      campos: item.campos,
      status: item.status,
      riscoNovo: item.riscoNovo,
      etapas: item.etapas,
      marcouAte: item.marcouAte ?? null,
    };
    itens.push({ ...limpo, mudancas });
  }

  return {
    abas: { portfolio: port.nome, cronograma: cr?.nome ?? null },
    itens,
    avisos,
    erros: erros.slice(0, IMPORTACAO_LIMITES.erros),
    errosOcultos: Math.max(0, erros.length - IMPORTACAO_LIMITES.erros),
    hoje,
  };
}
