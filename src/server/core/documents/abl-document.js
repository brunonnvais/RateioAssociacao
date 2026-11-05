// Orçamento do ABL por participante de cada lançamento (18:1069-1165), no modelo do orçamento OPS do SIGA enviado pelo Pedro
// (DA-61, 05/11/2026): título com o nº OPS, o emissor (parâmetros de texto; o CNPJ só sai se estiver preenchido), a data de
// emissão, o destinatário (grupo/setor, área ou % fixo, participação), a tabela do serviço, o "Total com Imposto", o prazo de
// pagamento, a frase da % de participação e a assinatura do cliente. Não cita outros clientes. Puro.
import { exact, fileSlug, numberText, pctText, reais, shortMonth } from './document-model.js';
import { fromDecimal } from '../money/rational.js';

export const ORCAMENTO_FRASE = 'Valores deste orçamento já contemplam a % de participação cadastrada para este cliente.';

/**
 * @param {{ month: string, lancamento: object, participante: object, clientName: string,
 *           emissor: { razaoSocial: string, cnpj?: string|null, endereco: string, contato: string } }} input
 */
export function ablDocument({ month, lancamento, participante: p, clientName, emissor }) {
  const share = p.participacao ? pctText(exact(p.participacao)) : '—';
  const fixed = p.pctFixo !== null && p.pctFixo !== undefined;
  const basis = fixed ? `% fixo: ${numberText(fromDecimal(p.pctFixo), 2)}%` : `Área: ${numberText(fromDecimal(p.area ?? '0'))} m²`;
  const destinatario = `Grupo/Setor: ${p.grupo} · ${basis} · Participação: ${share}`;
  const totalLabel = p.emiteNf ? 'Total com Imposto' : 'Total';
  const valor = reais(p.valorFinalCentavos);
  const cnpj = typeof emissor.cnpj === 'string' && emissor.cnpj.trim() !== '' ? emissor.cnpj.trim() : null;
  return {
    titulo: 'Orçamento — Prestação de Serviço',
    subtitulo: emissor.razaoSocial,
    referencia: shortMonth(month),
    cliente: clientName,
    identificacao: destinatario,
    etiqueta: lancamento.numero,
    valorRotulo: totalLabel,
    valor,
    percentual: `${share} de participação`,
    caixas: [],
    secoes: [
      {
        titulo: 'Serviço',
        colunas: ['Descrição', 'Qtde', 'Unid.', 'Total (R$)'],
        linhas: [[lancamento.descricao, '1', 'VB', valor]],
        total: [totalLabel, '', '', valor],
      },
    ],
    // Desenho próprio (adapters/pdf/document-pdf.js): o do modelo do orçamento, não o dos demonstrativos.
    orcamento: {
      emissor: [emissor.razaoSocial, ...(cnpj ? [`CNPJ: ${cnpj}`] : []), emissor.endereco, emissor.contato],
      destinatario,
      prazo: 'Prazo de Pagamento: a combinar',
      frase: ORCAMENTO_FRASE,
      assinatura: 'Assinatura do Cliente',
    },
    rodape: [`Orçamento ${lancamento.numero} — rateio por área (ABL).`],
    arquivo: `ORCAMENTO_${fileSlug(lancamento.numero)}_${fileSlug(clientName)}`,
  };
}
