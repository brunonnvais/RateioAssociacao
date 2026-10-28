// GERADO por scripts/oraculo/extrair-siga.mjs — não editar. Declarações de cálculo do SIGA v39.30 copiadas sem
// alteração de lógica; nomes de clientes trocados por códigos (DA-35). Script (não módulo): carregado num vm.
/* eslint-disable */
// 16-energia-g1g2-demonstrativos.js:13
function energiaTotalCustos(mesObj){
  return Object.values(mesObj.custos).reduce((a,b) => a + (b||0), 0);
}

// 16-energia-g1g2-demonstrativos.js:16
function energiaTotalKwh(mesObj){
  return mesObj.clientes.reduce((a,c) => a + (c.kwh||0), 0);
}

// 16-energia-g1g2-demonstrativos.js:19
function energiaTarifa(mesObj){
  const totalKwh = energiaTotalKwh(mesObj);
  if(totalKwh === 0) return 0;
  return energiaTotalCustos(mesObj) / totalKwh;
}
;this.__oraculo = { energiaTotalCustos, energiaTotalKwh, energiaTarifa };
