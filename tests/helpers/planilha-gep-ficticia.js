// Planilha GEP FICTÍCIA (NSI-36), no layout da "GEP_Controle_Portfolio_Projetos" que o SIGA importa (v39.68:507-576): aba
// "Portfólio GEP" com o cabeçalho na linha 3 e "Cronograma por etapas". Códigos GEP-9xx, nomes e pessoas inventados.
import * as XLSX from 'xlsx';
import { CRONOGRAMA_COLUNAS, PORTFOLIO_COLUNAS } from '../../src/server/core/projetos/gep-saidas.js';

/** Data AAAA-MM-DD → número de série do Excel (como a célula de data chega na leitura). */
export const serialExcel = (iso) =>
  (Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(1899, 11, 30)) / 86_400_000;

/**
 * @param {{ portfolio?: unknown[][], cronograma?: unknown[][] | null, nomes?: { portfolio?: string, cronograma?: string } }} [over]
 * @returns {Buffer} o .xlsx
 */
export function planilhaGepFicticia(over = {}) {
  const portfolio = over.portfolio ?? [
    // Código, Projeto, Área, Responsável, Patrocinador, Prioridade, Fase, Status, Avanço, Início, Término prev., Término real,
    // Orçamento previsto, Realizado, Próxima entrega, Pendência / Risco, Última atualização
    [
      'GEP-901',
      'Projeto fictício importado 1',
      'Área fictícia 1',
      'Responsável fictício 1',
      'Patrocínio fictício',
      'Alta',
      'Execução',
      'Em andamento',
      40,
      serialExcel('2026-11-03'),
      '31/03/2027',
      '',
      1500.5,
      '1.200,00',
      'Entrega fictícia',
      'Pendência fictícia',
      '',
    ],
    ['GEP-902', 'Projeto fictício importado 2', '', '', '', 'Urgente', 'Planejamento', 'Bloqueado', 10, '', '', '', '', '', '', '', ''],
    ['', 'Linha sem código (ignorada)'],
  ];
  const cronograma =
    over.cronograma === undefined
      ? [
          [
            'GEP-901',
            'Projeto fictício importado 1',
            'Execução',
            'Equipe fictícia',
            serialExcel('2026-12-01'),
            '2027-02-28',
            'Em andamento',
            0.5,
            'Observação fictícia',
          ],
          ['GEP-901', 'Projeto fictício importado 1', 'Testes e validação', '', '', '', 'Não iniciado', '', ''],
          ['GEP-901', 'Projeto fictício importado 1', 'Etapa que não existe', '', '', '', '', 30, ''],
          ['GEP-999', 'Código que não está no portfólio', 'Abertura', '', '', '', 'Concluído', 100, ''],
        ]
      : over.cronograma;
  const workbook = XLSX.utils.book_new();
  const aba = (titulo, cabecalho, linhas) => XLSX.utils.aoa_to_sheet([[titulo], ['Planilha fictícia de teste'], [...cabecalho], ...linhas]);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['GEP | RESUMO GERENCIAL'], ['fictício']]), 'Resumo gerencial');
  XLSX.utils.book_append_sheet(
    workbook,
    aba('GEP | GESTÃO ESTRATÉGICA DE PROJETOS', PORTFOLIO_COLUNAS, portfolio),
    over.nomes?.portfolio ?? 'Portfólio GEP',
  );
  if (cronograma) {
    XLSX.utils.book_append_sheet(
      workbook,
      aba('GEP | CRONOGRAMA PADRÃO POR PROJETO', CRONOGRAMA_COLUNAS, cronograma),
      over.nomes?.cronograma ?? 'Cronograma por etapas',
    );
  }

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}
