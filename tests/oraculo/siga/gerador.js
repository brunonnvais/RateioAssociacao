// GERADO por scripts/oraculo/extrair-siga.mjs — não editar. Declarações de cálculo do SIGA v39.30 copiadas sem
// alteração de lógica; nomes de clientes trocados por códigos (DA-35). Script (não módulo): carregado num vm.
/* eslint-disable */
// 06-rateios-gerador.js:50
function gerValorKw(m){ const dieselKw = m.litrosHora / m.kwHora * m.precoLitro; return {dieselKw, total: dieselKw + m.manutKw + m.deprecKw}; }

// 06-rateios-gerador.js:51
function gerHoras(o){
  if(!o.queda || !o.retorno) return 0;
  const [h1,m1] = o.queda.split(':').map(Number), [h2,m2] = o.retorno.split(':').map(Number);
  let min = (h2*60+m2) - (h1*60+m1); if(min < 0) min += 1440;   // passou da meia-noite
  return min / 60;
}

// 06-rateios-gerador.js:57
function gerCalc(m){
  const vk = gerValorKw(m).total;
  const linhas = (m.ocorrencias||[]).map(o => { const h = gerHoras(o); return {...o, horas:h, litros:h*m.litrosHora, kw:h*m.kwHora, valor:h*m.kwHora*vk}; });
  const tot = linhas.reduce((t,l) => ({horas:t.horas+l.horas, litros:t.litros+l.litros, kw:t.kw+l.kw, valor:t.valor+l.valor}), {horas:0,litros:0,kw:0,valor:0});
  return {linhas, tot, vk};
}
;this.__oraculo = { gerValorKw, gerHoras, gerCalc };
