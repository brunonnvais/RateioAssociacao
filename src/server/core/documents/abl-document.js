// Orçamento do ABL por participante de cada lançamento (18:1069-1165): nº OPS, o emissor (parâmetros de texto; no SIGA, fixos no
// código), o destinatário (grupo, área ou % fixo, participação), a descrição do serviço e o valor final (com imposto quando o
// cliente emite NF). Não cita outros clientes. Puro.
import { exact, fileSlug, numberText, pctText, reais, shortMonth } from './document-model.js';
import { fromDecimal } from '../money/rational.js';

/**
 * @param {{ month: string, lancamento: object, participante: object, clientName: string,
 *           emissor: { razaoSocial: string, cnpj: string, endereco: string, contato: string } }} input
 */
export function ablDocument({ month, lancamento, participante: p, clientName, emissor }) {
  const share = p.participacao ? pctText(exact(p.participacao)) : '—';
  const basis =
    p.pctFixo !== null && p.pctFixo !== undefined
      ? `participação fixa de ${numberText(fromDecimal(p.pctFixo), 2)}%`
      : `${numberText(fromDecimal(p.area ?? '0'))} m² ABL`;
  const date = `${lancamento.data.slice(8, 10)}/${lancamento.data.slice(5, 7)}/${lancamento.data.slice(0, 4)}`;
  return {
    titulo: 'Orçamento — Prestação de serviço',
    subtitulo: emissor.razaoSocial,
    referencia: shortMonth(month),
    cliente: clientName,
    identificacao: `Grupo ${p.grupo} · ${basis}`,
    etiqueta: lancamento.numero,
    valorRotulo: p.emiteNf ? 'Total com imposto' : 'Total',
    valor: reais(p.valorFinalCentavos),
    percentual: `${share} de participação`,
    caixas: [
      { rotulo: 'Data do serviço', valor: date },
      {
        rotulo: p.pctFixo ? '% fixo' : 'Área (m² ABL)',
        valor: p.pctFixo ? `${numberText(fromDecimal(p.pctFixo), 2)}%` : numberText(fromDecimal(p.area ?? '0')),
      },
    ],
    secoes: [
      {
        titulo: 'Serviço',
        colunas: ['Descrição', 'Qtde', 'Unid.', 'Total'],
        linhas: [[lancamento.descricao, '1', 'VB', reais(p.valorFinalCentavos)]],
        total: [p.emiteNf ? 'Total com imposto' : 'Total', '', '', reais(p.valorFinalCentavos)],
      },
      {
        titulo: 'Emissor',
        linhas: [
          ['Razão social', emissor.razaoSocial],
          ['CNPJ', emissor.cnpj],
          ['Endereço', emissor.endereco],
          ['Contato', emissor.contato],
        ],
      },
      { titulo: 'Condições', linhas: [['Prazo de pagamento', 'a combinar']] },
    ],
    rodape: ['Assinatura do cliente: ______________________________________', `Orçamento ${lancamento.numero} — rateio por área (ABL).`],
    arquivo: `ORCAMENTO_${fileSlug(lancamento.numero)}_${fileSlug(clientName)}`,
  };
}
