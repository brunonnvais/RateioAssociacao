// NSI-36 (SIGA v39.68, PROJETOS/GEP): regras puras do GEP, sem banco nem relógio (docs/planos/nsi36-projetos-gep.md, seção 6).
// As citações `v39.68:NN` são linhas do trecho do SIGA que o Bruno passou em 30/12/2026 (fora do repositório: tem nomes).
// Nenhum valor de negócio aqui: os pesos das etapas, os dias sem atualização e a janela da pauta são parâmetros com vigência
// (core/parameters/definitions.js); este arquivo só tem o catálogo (o que existe) e as contas.

/** As 7 etapas, na ordem do SIGA (v39.68:15-18). O peso de cada uma é o parâmetro `parametro`. */
export const GEP_ETAPAS = Object.freeze(
  [
    { codigo: 'ABERTURA', nome: 'Abertura', curto: 'Abertura', parametro: 'projetos.peso_abertura' },
    { codigo: 'DIAGNOSTICO', nome: 'Diagnóstico', curto: 'Diagnóstico', parametro: 'projetos.peso_diagnostico' },
    { codigo: 'PLANEJAMENTO', nome: 'Planejamento', curto: 'Planejamento', parametro: 'projetos.peso_planejamento' },
    { codigo: 'EXECUCAO', nome: 'Execução', curto: 'Execução', parametro: 'projetos.peso_execucao' },
    { codigo: 'TESTES', nome: 'Testes e validação', curto: 'Testes', parametro: 'projetos.peso_testes' },
    // v39.68:19: concluída a "Entrega e encerramento" (e as anteriores), o projeto está Concluído.
    { codigo: 'ENTREGA', nome: 'Entrega e encerramento', curto: 'Entrega', parametro: 'projetos.peso_entrega', encerra: true },
    { codigo: 'POS', nome: 'Pós-implantação', curto: 'Pós-impl.', parametro: 'projetos.peso_pos_implantacao' },
  ].map((etapa) => Object.freeze(etapa)),
);
export const GEP_ENTREGA = GEP_ETAPAS.findIndex((etapa) => etapa.encerra);
export const GEP_ULTIMA = GEP_ETAPAS.length - 1;

/** Situações (v39.68:20). As que podem ser marcadas à mão são as da ficha do SIGA (v39.68:326): não há "Concluído" manual. */
export const GEP_STATUS = Object.freeze({
  NAO_INICIADO: 'Não iniciado',
  EM_ANDAMENTO: 'Em andamento',
  EM_ATENCAO: 'Em atenção',
  ATRASADO: 'Atrasado',
  BLOQUEADO: 'Bloqueado',
  SUSPENSO: 'Suspenso',
  CONCLUIDO: 'Concluído',
});
export const GEP_STATUS_MANUAIS = Object.freeze(['BLOQUEADO', 'SUSPENSO', 'EM_ATENCAO', 'EM_ANDAMENTO', 'ATRASADO', 'NAO_INICIADO']);
export const GEP_PRIORIDADES = Object.freeze({ ALTA: 'Alta', MEDIA: 'Média', BAIXA: 'Baixa' });
/** Diário (v39.68:22): risco e pendência em aberto deixam o projeto "Em atenção". */
export const GEP_DIARIO_TIPOS = Object.freeze({ NOTA: 'Nota', RISCO: 'Risco', PENDENCIA: 'Pendência', DECISAO: 'Decisão' });
export const GEP_DIARIO_ABERTOS = Object.freeze(['RISCO', 'PENDENCIA']);
/** Opções de % da etapa na tela (v39.68:311). O servidor aceita qualquer inteiro de 0 a 100 (a planilha pode trazer outro). */
export const GEP_PCT_OPCOES = Object.freeze([0, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 100]);

const DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);

/** Data válida AAAA-MM-DD (o calendário confere: 2026-02-30 não passa). */
export const isIsoDate = (value) =>
  typeof value === 'string' && ISO_DATE.test(value) && !Number.isNaN(utc(value)) && new Date(utc(value)).toISOString().startsWith(value);
/** Dias de `a` até `b` (AAAA-MM-DD). */
export const diasEntre = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
/** AAAA-MM-DD + n dias. */
export const somarDias = (iso, n) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10);
/** "2026-12-30" → "30/12/2026"; vazio → "". */
export const dataBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
/** "2026-12-30" → "30/12". */
export const diaMes = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
/** Dia (AAAA-MM-DD) de um instante no horário de Brasília. */
export const diaEmSaoPaulo = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

const pctDe = (etapa) => Math.min(100, Math.max(0, Number(etapa?.pct) || 0));

/**
 * Pesos lidos dos parâmetros (um por etapa, na ordem de GEP_ETAPAS). Válidos só se todos existem, são inteiros de 0 a 100 e
 * somam 100; senão `problema` diz o que falta e o avanço fica sem conta (a tela avisa).
 */
export function conferirPesos(valores) {
  const pesos = GEP_ETAPAS.map((_, i) => valores?.[i]);
  const faltam = GEP_ETAPAS.filter((_, i) => pesos[i] === null || pesos[i] === undefined || pesos[i] === '').map((e) => e.nome);
  if (faltam.length) return { pesos: null, problema: `Sem peso vigente para: ${faltam.join(', ')} (Parâmetros, Projetos).` };
  const numeros = pesos.map(Number);
  if (numeros.some((n) => !Number.isInteger(n) || n < 0 || n > 100)) {
    return { pesos: null, problema: 'Os pesos das etapas precisam ser inteiros de 0 a 100 (Parâmetros, Projetos).' };
  }

  const soma = numeros.reduce((s, n) => s + n, 0);
  if (soma !== 100) return { pesos: null, problema: `Os pesos das etapas somam ${soma}, e precisam somar 100 (Parâmetros, Projetos).` };
  return { pesos: Object.freeze(numeros), problema: null };
}

/** Avanço = arredonda(Σ peso × min(100, %) ÷ 100) (v39.68:74), em inteiros. Sem pesos válidos → null. */
export function avanco(etapas, pesos) {
  if (!pesos) return null;
  const total = GEP_ETAPAS.reduce((s, _, i) => s + pesos[i] * pctDe(etapas[i]), 0);
  return Math.floor((total + 50) / 100);
}

/** Índice da fase: a primeira etapa abaixo de 100% (v39.68:75); todas em 100% → GEP_ETAPAS.length. */
export function faseIdx(etapas) {
  const i = GEP_ETAPAS.findIndex((_, k) => pctDe(etapas[k]) < 100);
  return i < 0 ? GEP_ETAPAS.length : i;
}

export const faseNome = (idx) => (idx >= GEP_ETAPAS.length ? GEP_STATUS.CONCLUIDO : GEP_ETAPAS[idx].nome);

/** Entregue = etapas até "Entrega e encerramento" em 100% (v39.68:77). */
export const entregue = (etapas) => GEP_ETAPAS.slice(0, GEP_ENTREGA + 1).every((_, i) => pctDe(etapas[i]) >= 100);

/** Situação de uma etapa na ficha (v39.68:79-86). */
export function statusEtapa(etapa, hoje) {
  const pct = pctDe(etapa);
  if (pct >= 100) return 'CONCLUIDO';
  if (etapa.fim && etapa.fim < hoje) return 'ATRASADO';
  if (pct > 0) return 'EM_ANDAMENTO';
  if (etapa.inicio && etapa.inicio < hoje) return 'EM_ATENCAO';
  return 'NAO_INICIADO';
}

/** Riscos e pendências não resolvidos e não anulados (v39.68:78; DA-88: o anulado não conta). */
export const abertosDoDiario = (diario) =>
  (diario ?? []).filter((d) => GEP_DIARIO_ABERTOS.includes(d.tipo) && !d.resolvidoEm && !d.anuladoEm);

/**
 * Status sugerido (sinaleiro, sem trava), na ordem do SIGA (v39.68:88-104). `ultimaAtualizacao` é o dia (AAAA-MM-DD) da
 * última gravação no projeto; `diasSemAtualizar` vem do parâmetro (null = regra desligada até haver valor).
 */
export function statusSugerido({ projeto, etapas, diario, hoje, ultimaAtualizacao, diasSemAtualizar }) {
  if (entregue(etapas)) {
    return {
      status: 'CONCLUIDO',
      motivo: pctDe(etapas[GEP_ULTIMA]) >= 100 ? 'entregue e pós-implantação confirmada' : 'entregue · pós-implantação em acompanhamento',
    };
  }

  const atrasos = [];
  if (projeto.terminoPrevisto && projeto.terminoPrevisto < hoje) atrasos.push(`término previsto ${dataBR(projeto.terminoPrevisto)} passou`);
  GEP_ETAPAS.forEach((etapa, i) => {
    const e = etapas[i];
    if (e?.fim && e.fim < hoje && pctDe(e) < 100) atrasos.push(`${etapa.nome} venceu em ${dataBR(e.fim)}`);
  });
  if (atrasos.length) return { status: 'ATRASADO', motivo: atrasos.join(' · ') };

  if (!etapas.some((e) => pctDe(e) > 0)) {
    if (projeto.inicioPrevisto && projeto.inicioPrevisto < hoje) {
      return { status: 'EM_ATENCAO', motivo: `início previsto ${dataBR(projeto.inicioPrevisto)} passou e nenhuma etapa começou` };
    }

    return {
      status: 'NAO_INICIADO',
      motivo: projeto.inicioPrevisto ? `início previsto ${dataBR(projeto.inicioPrevisto)}` : 'sem atividade iniciada',
    };
  }

  const abertos = abertosDoDiario(diario);
  if (abertos.length) return { status: 'EM_ATENCAO', motivo: `${abertos.length} risco(s)/pendência(s) em aberto` };
  const dias = diasEntre(ultimaAtualizacao, hoje);
  if (diasSemAtualizar !== null && diasSemAtualizar !== undefined && dias > diasSemAtualizar) {
    return { status: 'EM_ATENCAO', motivo: `sem atualização há ${dias} dias` };
  }

  return { status: 'EM_ANDAMENTO', motivo: `fase ${faseNome(faseIdx(etapas))}` };
}

/** Status que vale: o manual, com o motivo, vence o sugerido, menos quando o sugerido é Concluído (v39.68:106-109). */
export function statusFinal(entrada) {
  const sugerido = statusSugerido(entrada);
  const { statusManual, statusMotivo } = entrada.projeto;
  if (statusManual && sugerido.status !== 'CONCLUIDO') {
    return { status: statusManual, motivo: statusMotivo || 'definido à mão', manual: true, sugerido: sugerido.status };
  }

  return { ...sugerido, manual: false, sugerido: sugerido.status };
}

/**
 * Resumo de um projeto para listas, painel, pauta e saídas. `etapas` sempre com 7 posições (vazias = 0%).
 * @param {{ projeto: object, etapas: object[], diario: object[], hoje: string, ultimaAtualizacao: string,
 *           pesos: number[]|null, diasSemAtualizar: number|null }} entrada
 */
export function infoProjeto(entrada) {
  const st = statusFinal(entrada);
  const fi = faseIdx(entrada.etapas);
  return {
    status: st.status,
    statusRotulo: GEP_STATUS[st.status],
    motivo: st.motivo,
    manual: st.manual,
    sugerido: st.sugerido,
    sugeridoRotulo: GEP_STATUS[st.sugerido],
    avanco: avanco(entrada.etapas, entrada.pesos),
    faseIdx: fi,
    fase: faseNome(fi),
    entregue: entregue(entrada.etapas),
  };
}

/** Indicadores do painel (v39.68:127-133): quantos por situação, avanço médio e orçamento (centavos). */
export function resumoCarteira(itens) {
  const porStatus = Object.fromEntries(Object.keys(GEP_STATUS).map((k) => [k, 0]));
  for (const x of itens) porStatus[x.info.status] += 1;
  const comAvanco = itens.filter((x) => x.info.avanco !== null);
  return {
    total: itens.length,
    porStatus,
    avancoMedio: comAvanco.length ? Math.round(comAvanco.reduce((s, x) => s + x.info.avanco, 0) / comAvanco.length) : null,
    orcamentoPrevistoCentavos: itens.reduce((s, x) => s + x.projeto.orcamentoPrevistoCentavos, 0),
    orcamentoRealCentavos: itens.reduce((s, x) => s + x.projeto.orcamentoRealCentavos, 0),
  };
}

/**
 * Pauta da reunião semanal (v39.68:233-249). Fica de fora o projeto concluído com a pós-implantação em 100%.
 * `janela` (dias à frente) e `diasSemAtualizar` vêm dos parâmetros.
 */
export function pautaSemanal(itens, { hoje, janela, diasSemAtualizar }) {
  const lim = somarDias(hoje, janela);
  const L = itens.filter((x) => x.info.status !== 'CONCLUIDO' || pctDe(x.etapas[GEP_ULTIMA]) < 100);
  const entregas = [];
  for (const x of L) {
    GEP_ETAPAS.forEach((etapa, i) => {
      const e = x.etapas[i];
      if (e.fim && e.fim >= hoje && e.fim <= lim && pctDe(e) < 100) {
        const resp = e.responsavel || x.projeto.responsavel;
        entregas.push({ x, texto: `${etapa.nome} até ${diaMes(e.fim)}${resp ? ` · ${resp}` : ''}` });
      }
    });
    const t = x.projeto.terminoPrevisto;
    if (t && t >= hoje && t <= lim && x.info.status !== 'CONCLUIDO') entregas.push({ x, texto: `término previsto ${diaMes(t)}` });
  }

  const semAtualizar =
    diasSemAtualizar === null || diasSemAtualizar === undefined
      ? []
      : L.filter(
          (x) =>
            x.info.status !== 'CONCLUIDO' && x.info.status !== 'NAO_INICIADO' && diasEntre(x.ultimaAtualizacao, hoje) > diasSemAtualizar,
        );
  const por = (...st) => L.filter((x) => st.includes(x.info.status)).map((x) => ({ x, texto: x.info.motivo }));
  return [
    { chave: 'ATRASADOS', titulo: 'Atrasados', itens: por('ATRASADO') },
    { chave: 'BLOQUEADOS', titulo: 'Bloqueados / suspensos', itens: por('BLOQUEADO', 'SUSPENSO') },
    { chave: 'ATENCAO', titulo: 'Em atenção', itens: por('EM_ATENCAO') },
    { chave: 'ENTREGAS', titulo: `Entregas nos próximos ${janela} dias`, itens: entregas },
    {
      chave: 'RISCOS',
      titulo: 'Riscos e pendências em aberto',
      itens: L.flatMap((x) => abertosDoDiario(x.diario).map((d) => ({ x, texto: `${GEP_DIARIO_TIPOS[d.tipo]}: ${d.texto}` }))),
    },
    {
      chave: 'SEM_ATUALIZACAO',
      titulo: `Sem atualização há mais de ${diasSemAtualizar ?? '—'} dias`,
      itens: semAtualizar.map((x) => ({ x, texto: `última em ${dataBR(x.ultimaAtualizacao)}` })),
    },
  ];
}

/**
 * Texto da pauta (v39.68:266-272), em formato de WhatsApp (*negrito*). A assinatura é o parâmetro (DA-87): vazia, o texto
 * termina na linha de revisão.
 */
export function textoPauta(grupos, { hoje, assinatura }) {
  const linhas = [`*Reunião semanal de projetos (GEP) — ${dataBR(hoje)}*`, ''];
  for (const g of grupos) {
    linhas.push(`*${g.titulo} (${g.itens.length})*`);
    if (!g.itens.length) linhas.push('— nenhum');
    for (const o of g.itens) linhas.push(`• ${o.x.projeto.codigo ?? 'sem código'} ${o.x.projeto.nome} — ${o.texto}`);
    linhas.push('');
  }

  linhas.push('Revisar: prazos, pendências, responsáveis e decisões necessárias.');
  if (assinatura) linhas.push('', assinatura);
  return linhas.join('\n');
}

/** Texto da ficha para WhatsApp (v39.68:428-434). */
export function textoProjeto(x) {
  const p = x.projeto;
  const abertos = abertosDoDiario(x.diario);
  return [
    `*${p.codigo ?? 'sem código'} · ${p.nome}*`,
    `Fase: ${x.info.fase} · Status: ${x.info.statusRotulo} (${x.info.motivo})`,
    `Avanço: ${x.info.avanco === null ? '—' : `${x.info.avanco}%`}`,
    p.responsavel ? `Responsável: ${p.responsavel}` : '',
    p.terminoPrevisto ? `Término previsto: ${dataBR(p.terminoPrevisto)}` : '',
    p.proximaEntrega ? `Próxima entrega: ${p.proximaEntrega}` : '',
    abertos.length ? `Riscos/pendências em aberto:\n${abertos.map((d) => `• ${GEP_DIARIO_TIPOS[d.tipo]}: ${d.texto}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Conteúdo do resumo mensal (v39.68:450-506): os blocos do PDF, para o mês AAAA-MM. "Concluídos no mês" pelo término
 * realizado; "decisões no mês" pela data do registro; orçamento acima do previsto quando o realizado passa o previsto.
 */
export function resumoMensal(itens, mes) {
  const doMes = (iso) => Boolean(iso) && iso.slice(0, 7) === mes;
  return {
    mes,
    resumo: resumoCarteira(itens),
    atrasados: itens.filter((x) => x.info.status === 'ATRASADO'),
    bloqueados: itens.filter((x) => x.info.status === 'BLOQUEADO' || x.info.status === 'SUSPENSO'),
    riscos: itens.flatMap((x) => abertosDoDiario(x.diario).map((d) => ({ x, d }))),
    concluidos: itens.filter((x) => doMes(x.projeto.terminoReal)),
    decisoes: itens.flatMap((x) => x.diario.filter((d) => d.tipo === 'DECISAO' && !d.anuladoEm && doMes(d.data)).map((d) => ({ x, d }))),
    acimaDoOrcamento: itens.filter(
      (x) => x.projeto.orcamentoPrevistoCentavos > 0 && x.projeto.orcamentoRealCentavos > x.projeto.orcamentoPrevistoCentavos,
    ),
  };
}

/** Centavos (inteiro) → "R$ 1.234,56", sem passar por número com vírgula flutuante. */
export function reais(centavos) {
  const abs = String(Math.abs(centavos)).padStart(3, '0');
  const inteiro = abs.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${centavos < 0 ? '-' : ''}R$ ${inteiro},${abs.slice(-2)}`;
}
