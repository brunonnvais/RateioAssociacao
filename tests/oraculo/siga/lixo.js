// GERADO por scripts/oraculo/extrair-siga.mjs — não editar. Declarações de cálculo do SIGA v39.30 copiadas sem
// alteração de lógica; nomes de clientes trocados por códigos (DA-35). Script (não módulo): carregado num vm.
/* eslint-disable */
// 07-rateios-lixo.js:51
function lixoCalc(m){
  const lixo = (m.lixoG12||0) + (m.lixoG3||0);
  const admValor = (lixo + (m.caminhao||0) + (m.pragas||0)) * (m.admPct||0) / 100;
  const pool = (m.caminhao||0) + (m.pragas||0) + admValor + (m.cadri||0);
  const total = lixo + pool;
  const pg = m.pesos.g12 + (m.ajPesos.g12||0), px = m.pesos.cli29 + (m.ajPesos.cli29||0), ps = m.pesos.cli32, pv = m.pesos.via;
  const s3 = pg + px + ps;
  const dv = { g12: pg/s3, cli29: px/s3, cli32: ps/s3 };
  const xp = (m.cli29PctG12||0) / 100;
  const K = { g12: lixo*pg, cli29: lixo*px, cli32: lixo*ps, via: lixo*pv };
  const L = { g12: lixo*pv*dv.g12, cli32: lixo*pv*dv.cli32 };
  L.cli29 = lixo*pv*dv.cli29 + (K.g12 + L.g12) * xp;
  const AB = m.clientes.map(c => pool * dv.g12 * (c.pct||0) / 100);
  const AB14 = AB.reduce((a,b) => a+b, 0);
  const M = { cli29: pool*dv.g12*xp + pool*dv.cli29, cli32: pool*dv.cli32 };
  const Ncli32 = K.cli32 + L.cli32 + M.cli32;
  const excesso = m.cli32Contrato > 0 ? Ncli32 - m.cli32Contrato : 0;
  const Og = excesso * (m.cli32PartG12||0) / 100;
  const clientes = m.clientes.map((c,i) => {
    const j = (c.pct||0)/100;
    const ac = AB14 ? AB[i]/AB14 + (c.ajAdm||0)/100 : 0;
    const a = K.g12 * j, b = L.g12 * j, cAdm = AB14 * ac;
    const sub = a + b + cAdm, aj = Og * j;
    return {...c, a, b, c: cAdm, sub, aj, total: sub + aj, acPct: ac};
  });
  const cli29 = { a: K.cli29, b: L.cli29, c: M.cli29 };
  cli29.sub = cli29.a + cli29.b + cli29.c;
  cli29.aj = excesso * (1 - (m.cli32PartG12||0)/100) + Og * xp;
  cli29.total = cli29.sub + cli29.aj;
  cli29.g2 = cli29.total * (m.cli29SplitG2||0)/100; cli29.g3 = cli29.total - cli29.g2;
  const cli32 = { a: K.cli32, b: L.cli32, c: M.cli32, sub: Ncli32, aj: -excesso, total: m.cli32Contrato > 0 ? m.cli32Contrato : Ncli32 };
  const somaPct = m.clientes.reduce((s,c) => s + (c.pct||0), 0) + (m.cli29PctG12||0);
  const somaAj = m.clientes.reduce((s,c) => s + (c.ajAdm||0), 0);
  const cobrado = clientes.reduce((s,c) => s + c.total, 0) + cli29.total + cli32.total;
  return { lixo, admValor, pool, total, pesos:{g12:pg, cli29:px, cli32:ps, via:pv}, dv, K, L, clientes, cli29, cli32, excesso, Og, somaPct, somaAj, cobrado,
    grupo: { a: K.g12, b: L.g12, c: AB14 } };
}
;this.__oraculo = { lixoCalc };
