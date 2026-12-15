// Teste do Pedro de 12/12/2026, item 13: exemplo (placeholder) nos campos de justificativa e de motivo, para a pessoa ver o
// tipo de texto esperado. Só ajuda de tela: o servidor continua exigindo o texto e conferindo o tamanho.
export const EXEMPLOS = Object.freeze({
  parametro: 'Ex.: valor conferido na fatura ENEL de out/2026',
  lote: 'Ex.: reajuste do contrato a partir de jan/2027, conferido com o financeiro',
  cadastro: 'Ex.: item conforme o espelho da fatura ENEL de out/2026',
  cancelarVigencia: 'Ex.: vigência lançada com o mês errado (era para começar em jan/2027)',
  ajuste: 'Ex.: cobrança a menor em out/2026 (fatura ENEL refaturada)',
  alteracaoAbl: 'Ex.: área do cliente corrigida conforme a planta de nov/2026',
  nfAbl: 'Ex.: o cliente pediu NF neste serviço (e-mail de 05/12)',
  excecaoAbl: 'Ex.: valor negociado com o cliente (e-mail de 05/12)',
  manutencaoG1g2: 'Ex.: serviço feito só no G1/G2 (OS 1234), por isso o % é outro',
  motivo: 'Ex.: lançado em duplicidade',
});
