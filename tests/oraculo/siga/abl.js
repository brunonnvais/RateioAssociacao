// GERADO por scripts/oraculo/extrair-siga.mjs — não editar. Declarações de cálculo do SIGA v39.30 copiadas sem
// alteração de lógica; nomes de clientes trocados por códigos (DA-35). Script (não módulo): carregado num vm.
/* eslint-disable */
// 18-rateios.js:588
function valorBaseCalculado(c, txAdmPct){
  // Cálculo "por dentro" (gross-up) EM CASCATA: TX_ADM e % Imposto são dois
  // gross-ups sucessivos e independentes, cada um dividindo por (1 - taxa/100).
  // NÃO somar as taxas antes de dividir (isso subestima o valor final).
  // TX_ADM aplica-se a TODOS os clientes do rateio, com ou sem NF.
  // % Imposto aplica-se apenas quando o cliente tem NF marcada.
  // Ex.: Valor Inicial 3.948,38 | TX_ADM 15% | Imposto 14,25%
  //   Passo 1 (TX_ADM):    3.948,38 / (1 - 0,15)   = 4.645,15
  //   Passo 2 (Imposto):   4.645,15 / (1 - 0,1425)  = 5.417,09
  const base = c.valor || 0;
  const pctTxAdm = txAdmPct || 0;
  let valor = base;
  if(pctTxAdm > 0 && pctTxAdm < 100){
    valor = valor / (1 - pctTxAdm/100);
  }
  if(c.notaFiscal){
    const pctImposto = c.pctImposto || 0;
    if(pctImposto > 0 && pctImposto < 100){
      valor = valor / (1 - pctImposto/100);
    }
  }
  return valor;
}

// 18-rateios.js:612
function clienteTemExcecaoValida(c){
  return !!c.excecaoPagamento && c.valorAPagar !== undefined && c.valorAPagar !== null && c.valorAPagar !== '' && !isNaN(c.valorAPagar);
}

// 18-rateios.js:622
function calcularValoresFinais(l){
  const txAdm = l.txAdm || 0;
  const calculado = {};
  l.clientes.forEach(c => { calculado[c.nome] = valorBaseCalculado(c, txAdm); });

  const comExcecao = l.clientes.filter(clienteTemExcecaoValida);
  if(comExcecao.length === 0) return calculado;

  const semExcecao = l.clientes.filter(c => !clienteTemExcecaoValida(c));
  const somaExcecaoCalculado = comExcecao.reduce((a,c) => a + calculado[c.nome], 0);
  const somaExcecaoNegociado = comExcecao.reduce((a,c) => a + (+c.valorAPagar), 0);
  const diferenca = somaExcecaoCalculado - somaExcecaoNegociado; // rateada entre os demais
  const somaSemExcecaoCalculado = semExcecao.reduce((a,c) => a + calculado[c.nome], 0);

  const resultado = {};
  comExcecao.forEach(c => { resultado[c.nome] = +c.valorAPagar; });
  semExcecao.forEach(c => {
    const peso = somaSemExcecaoCalculado > 0 ? calculado[c.nome] / somaSemExcecaoCalculado : 0;
    resultado[c.nome] = calculado[c.nome] + diferenca * peso;
  });
  return resultado;
}
;this.__oraculo = { valorBaseCalculado, clienteTemExcecaoValida, calcularValoresFinais };
