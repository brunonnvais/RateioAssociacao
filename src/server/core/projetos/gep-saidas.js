// NSI-36 (SIGA v39.68): modelos das saídas do GEP, regra pura (os adaptadores só desenham). Planilha no layout GEP
// (v39.68:577-639: Resumo gerencial com fórmulas, Portfólio GEP com 17 colunas, Cronograma por etapas com 9, Como utilizar),
// a pauta em .eml para baixar (o Pulso não envia nada; v39.68:277) e o conteúdo do resumo mensal em PDF (v39.68:450-506).
// Sem nomes de pessoas nem da empresa: o texto é do Pulso.
import { GEP_ETAPAS, GEP_STATUS, abertosDoDiario, dataBR, pautaSemanal, reais, resumoCarteira, resumoMensal, statusEtapa } from './gep.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(0, 4)}`;

const serial = (iso) =>
  (Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(1899, 11, 30)) / 86_400_000;
const data = (iso) => (iso ? { v: serial(iso), z: 'dd/mm/yyyy' } : null);
const dinheiro = (centavos) => (centavos ? { v: centavos / 100, z: '"R$" #,##0.00' } : null);
const pct = (n) => (n === null || n === undefined ? null : { v: n, z: '0"%"' });
const codigo = (p) => p.codigo ?? '';

/** Colunas da aba Portfólio GEP (as mesmas 17 da planilha do SIGA, na ordem; a importação lê estes cabeçalhos). */
export const PORTFOLIO_COLUNAS = Object.freeze([
  'Código',
  'Projeto',
  'Área / Local',
  'Responsável',
  'Patrocinador / Aprovador',
  'Prioridade',
  'Fase atual',
  'Status',
  'Avanço (%)',
  'Início previsto',
  'Término previsto',
  'Término realizado',
  'Orçamento previsto (R$)',
  'Realizado (R$)',
  'Próxima entrega',
  'Pendência / Risco',
  'Última atualização',
]);
export const CRONOGRAMA_COLUNAS = Object.freeze([
  'Código',
  'Projeto',
  'Etapa',
  'Responsável',
  'Data início',
  'Data fim',
  'Status da etapa',
  '% concluído',
  'Observações',
]);

/**
 * Modelo da planilha (adapters/xlsx/workbook.js). `pesos` = os vigentes (para o texto de "Como utilizar"); null = sem pesos.
 * @param {{ hoje: string, itens: object[], pesos: number[]|null, diasSemAtualizar: number|null }} entrada
 */
export function modeloPlanilha({ hoje, itens, pesos, diasSemAtualizar }) {
  const R = resumoCarteira(itens);
  const ult = 3 + Math.max(itens.length, 1);
  const rg = (col) => `'Portfólio GEP'!${col}4:${col}${ult}`;
  const conta = (st) => ({ f: `COUNTIF(${rg('H')},"${GEP_STATUS[st]}")`, v: R.porStatus[st], z: '0' });
  const resumo = [
    ['GEP | RESUMO GERENCIAL DO PORTFÓLIO'],
    [`Indicadores calculados a partir da aba Portfólio GEP · exportado do Pulso em ${dataBR(hoje)}`],
    ['Indicador', 'Resultado'],
    [],
    ['Projetos cadastrados', { f: `COUNTA(${rg('B')})`, v: R.total, z: '0' }],
    ['Concluídos', conta('CONCLUIDO')],
    ['Em andamento', conta('EM_ANDAMENTO')],
    ['Em atenção', conta('EM_ATENCAO')],
    ['Atrasados', conta('ATRASADO')],
    ['Bloqueados', conta('BLOQUEADO')],
    ['Suspensos', conta('SUSPENSO')],
    ['Não iniciados', conta('NAO_INICIADO')],
    ['Avanço médio do portfólio', { f: `IFERROR(AVERAGE(${rg('I')}),0)`, v: R.avancoMedio ?? 0, z: '0"%"' }],
    ['Orçamento previsto (R$)', { f: `SUM(${rg('M')})`, v: R.orcamentoPrevistoCentavos / 100, z: '"R$" #,##0.00' }],
    ['Realizado (R$)', { f: `SUM(${rg('N')})`, v: R.orcamentoRealCentavos / 100, z: '"R$" #,##0.00' }],
    [],
    ['Orientação'],
    ['Exportado do Pulso (módulo Projetos). Fase, status e avanço vêm das etapas cadastradas no Pulso.'],
  ];
  const portfolio = [
    ['GEP | GESTÃO ESTRATÉGICA DE PROJETOS'],
    ['Cadastro mestre para acompanhamento executivo e operacional (exportado do Pulso).'],
    [...PORTFOLIO_COLUNAS],
    ...itens.map((x) => {
      const p = x.projeto;
      const riscos = abertosDoDiario(x.diario);
      return [
        codigo(p),
        p.nome,
        p.area ?? '',
        p.responsavel ?? '',
        p.patrocinador ?? '',
        { ALTA: 'Alta', MEDIA: 'Média', BAIXA: 'Baixa' }[p.prioridade],
        x.info.fase === 'Concluído' ? 'Pós-implantação' : x.info.fase,
        x.info.statusRotulo,
        pct(x.info.avanco),
        data(p.inicioPrevisto),
        data(p.terminoPrevisto),
        data(p.terminoReal),
        dinheiro(p.orcamentoPrevistoCentavos),
        dinheiro(p.orcamentoRealCentavos),
        p.proximaEntrega ?? '',
        riscos.length ? riscos.map((d) => d.texto).join(' | ') : x.info.manual ? (p.statusMotivo ?? '') : '',
        data(x.ultimaAtualizacao),
      ];
    }),
  ];
  const cronograma = [
    ['GEP | CRONOGRAMA PADRÃO POR PROJETO'],
    ['Datas, responsáveis e andamento por etapa (exportado do Pulso).'],
    [...CRONOGRAMA_COLUNAS],
    ...itens.flatMap((x) =>
      x.etapas.map((e, i) => {
        const st = statusEtapa(e, hoje);
        return [
          codigo(x.projeto),
          x.projeto.nome,
          GEP_ETAPAS[i].nome,
          e.responsavel ?? '',
          data(e.inicio),
          data(e.fim),
          GEP_STATUS[st === 'EM_ATENCAO' ? 'NAO_INICIADO' : st], // como o SIGA (v39.68:629)
          pct(e.pct),
          e.observacao ?? '',
        ];
      }),
    ),
  ];
  const pesosTexto = pesos ? GEP_ETAPAS.map((e, i) => `${e.curto} ${pesos[i]}`).join(', ') : 'sem pesos vigentes';
  const como = [
    ['GEP | COMO UTILIZAR'],
    [],
    ['1. No Pulso, abra o módulo Projetos e clique no projeto para abrir a ficha.'],
    ['2. Preencha área/local, responsável, patrocinador/aprovador, prioridade, datas, orçamento e próxima entrega.'],
    [
      '3. Marque o andamento de cada etapa (%). A fase atual e o avanço saem das etapas; o status é sugerido (sinaleiro) e pode ser trocado à mão, com o motivo.',
    ],
    [`4. O avanço segue as entregas (pesos vigentes: ${pesosTexto}).`],
    ['5. Registre riscos, pendências e decisões no Diário da ficha.'],
    ['6. Na reunião semanal use a Pauta (texto para WhatsApp, e-mail .eml ou impressão).'],
    ['7. Na reunião mensal use o Resumo gerencial em PDF ou esta planilha.'],
    [],
    ['Critério de status:'],
    ['Não iniciado = ainda sem atividade iniciada.'],
    ['Em andamento = atividades evoluindo dentro do planejamento.'],
    [
      `Em atenção = existe risco ou desvio que exige acompanhamento${diasSemAtualizar ? ` (ou sem atualização há mais de ${diasSemAtualizar} dias)` : ''}.`,
    ],
    ['Atrasado = marco ou entrega ultrapassou a data planejada.'],
    ['Bloqueado = depende de decisão, recurso ou terceiro para avançar.'],
    ['Suspenso = paralisado por decisão.'],
    ['Concluído = entregas aceitas e documentação de encerramento formalizada.'],
    ['Pós-implantação deve ser acompanhada após a entrega para confirmar os benefícios e indicadores.'],
  ];
  return {
    nomeArquivo: `Pulso-Projetos-GEP-${hoje.slice(0, 7)}.xlsx`,
    abas: [
      { nome: 'Resumo gerencial', larguras: [34, 22], linhas: resumo },
      { nome: 'Portfólio GEP', larguras: [13, 48, 22, 18, 24, 14, 24, 18, 12, 14, 14, 14, 20, 18, 34, 38, 16], linhas: portfolio },
      { nome: 'Cronograma por etapas', larguras: [13, 48, 25, 22, 16, 14, 20, 15, 36], linhas: cronograma },
      { nome: 'Como utilizar', larguras: [110], linhas: como },
    ],
  };
}

/** Cabeçalho de e-mail em UTF-8 (RFC 2047). */
const assunto = (texto) => `=?UTF-8?B?${Buffer.from(texto, 'utf8').toString('base64')}?=`;

/**
 * A pauta como .eml para abrir no programa de e-mail (rascunho, sem destinatário; X-Unsent). O Pulso não envia: quem baixa
 * escolhe para quem mandar. Corpo em texto puro (sem os asteriscos do WhatsApp), em base64.
 */
export function emlPauta(texto, hoje) {
  const corpo = Buffer.from(texto.replace(/\*/g, ''), 'utf8')
    .toString('base64')
    .replace(/.{1,76}/g, '$&\r\n');
  return {
    nomeArquivo: `Pulso-Projetos-pauta-${hoje}.eml`,
    conteudo: Buffer.from(
      [
        `Subject: ${assunto(`Reunião semanal de projetos (GEP) — ${dataBR(hoje)}`)}`,
        'X-Unsent: 1',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        corpo,
      ].join('\r\n'),
      'utf8',
    ),
  };
}

/**
 * Conteúdo do resumo mensal (o PDF só desenha): indicadores, tabela da carteira e os blocos de destaque, como o SIGA.
 * Os blocos de atrasados, bloqueados e riscos usam a pauta (fica de fora o concluído com a pós-implantação em 100%).
 */
export function modeloResumoMensal({ hoje, itens, mes, janela, diasSemAtualizar }) {
  const r = resumoMensal(itens, mes);
  const pauta = pautaSemanal(itens, { hoje, janela: janela ?? 0, diasSemAtualizar });
  const grupo = (chave) => pauta.find((g) => g.chave === chave);
  const linhaPauta = (o) => `${codigo(o.x.projeto)} ${o.x.projeto.nome} — ${o.texto}`;
  const nm = nomeMes(mes);
  const P = r.resumo.porStatus;
  return {
    nomeArquivo: `Pulso-Projetos-GEP-Resumo-${mes}.pdf`,
    titulo: `GEP | Resumo gerencial do portfólio — ${nm}`,
    subtitulo: `Pulso · Projetos · gerado em ${dataBR(hoje)}`,
    indicadores: [
      ['Projetos', r.resumo.total],
      ['Concluídos', P.CONCLUIDO],
      ['Em andamento', P.EM_ANDAMENTO],
      ['Em atenção', P.EM_ATENCAO],
      ['Atrasados', P.ATRASADO],
      ['Bloqueados', P.BLOQUEADO + P.SUSPENSO],
      ['Não iniciados', P.NAO_INICIADO],
      ['Avanço médio', r.resumo.avancoMedio === null ? '—' : `${r.resumo.avancoMedio}%`],
    ].map(([rotulo, valor]) => ({ rotulo, valor: String(valor) })),
    orcamento: `Orçamento previsto ${reais(r.resumo.orcamentoPrevistoCentavos)} · realizado ${reais(r.resumo.orcamentoRealCentavos)}${
      r.resumo.orcamentoPrevistoCentavos
        ? ` (${Math.round((r.resumo.orcamentoRealCentavos * 100) / r.resumo.orcamentoPrevistoCentavos)}%)`
        : ''
    }`,
    colunas: ['Código', 'Projeto', 'Responsável', 'Fase', 'Status', 'Avanço', 'Término prev.', 'Orç. prev.', 'Realizado'],
    linhas: itens.map((x) => [
      codigo(x.projeto) || '—',
      x.projeto.nome,
      x.projeto.responsavel || '—',
      x.info.fase,
      x.info.statusRotulo,
      x.info.avanco === null ? '—' : `${x.info.avanco}%`,
      dataBR(x.projeto.terminoPrevisto) || '—',
      x.projeto.orcamentoPrevistoCentavos ? reais(x.projeto.orcamentoPrevistoCentavos) : '—',
      x.projeto.orcamentoRealCentavos ? reais(x.projeto.orcamentoRealCentavos) : '—',
    ]),
    blocos: [
      { titulo: grupo('ATRASADOS').titulo, itens: grupo('ATRASADOS').itens.map(linhaPauta) },
      { titulo: grupo('BLOQUEADOS').titulo, itens: grupo('BLOQUEADOS').itens.map(linhaPauta) },
      { titulo: grupo('RISCOS').titulo, itens: grupo('RISCOS').itens.map(linhaPauta) },
      {
        titulo: `Concluídos em ${nm}`,
        itens: r.concluidos.map((x) => `${codigo(x.projeto)} ${x.projeto.nome} — ${dataBR(x.projeto.terminoReal)}`),
      },
      {
        titulo: `Decisões registradas em ${nm}`,
        itens: r.decisoes.map((o) => `${dataBR(o.d.data)} · ${codigo(o.x.projeto)} — ${o.d.texto}`),
      },
      {
        titulo: 'Orçamento acima do previsto',
        itens: r.acimaDoOrcamento.map(
          (x) =>
            `${codigo(x.projeto)} ${x.projeto.nome} — ${reais(x.projeto.orcamentoRealCentavos)} de ${reais(x.projeto.orcamentoPrevistoCentavos)}`,
        ),
      },
    ],
  };
}

/** Grupos da pauta para a tela (sem o objeto inteiro do projeto). */
export const pautaParaTela = (grupos) =>
  grupos.map((g) => ({
    chave: g.chave,
    titulo: g.titulo,
    itens: g.itens.map((o) => ({ id: o.x.projeto.id, codigo: codigo(o.x.projeto), nome: o.x.projeto.nome, texto: o.texto })),
  }));
