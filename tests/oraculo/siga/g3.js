// GERADO por scripts/oraculo/extrair-siga.mjs — não editar. Declarações de cálculo do SIGA v39.30 copiadas sem
// alteração de lógica; nomes de clientes trocados por códigos (DA-35). Script (não módulo): carregado num vm.
/* eslint-disable */
// 14-energia-g3.js:8
let energiaG3Meses = [];

// 14-energia-g3.js:122
const ENERGIA_G3_AC_DOA = 'CLI-01', ENERGIA_G3_AC_RECEBE = 'CLI-02', ENERGIA_G3_AC_PREFIXO = 'AC1_PV';

// 14-energia-g3.js:123
function energiaG3AjusteAC(mesObj){
  return (mesObj.camaras||[]).filter(c => c.cliente === ENERGIA_G3_AC_RECEBE && String(c.codigo).startsWith(ENERGIA_G3_AC_PREFIXO)).reduce((a,c) => a + (c.kwh||0), 0);
}

// 14-energia-g3.js:126
function energiaG3CmRegra(mesObj, c){
  const r = mesObj.regraCm;
  if(!r || !r.alvo || !(r.alvo[c.nome] > 0)) return null;
  const aj = (r.base||0) > 0 ? energiaG3AjusteAC(mesObj) / r.base : 0;
  let p = r.alvo[c.nome];
  if(c.nome === ENERGIA_G3_AC_DOA) p -= aj; else if(c.nome === ENERGIA_G3_AC_RECEBE) p += aj;
  return p;
}

// 14-energia-g3.js:134
function energiaG3CmSimples(mesObj, c){
  const t = mesObj.clientes.reduce((a,x) => a + (x.cmKwh||0), 0);
  return t > 0 ? (c.cmKwh||0) / t : 0;
}

// 14-energia-g3.js:138
function energiaG3CmFonte(mesObj){ return mesObj.cmPctFonte || (mesObj.regraCm ? 'regra' : 'simples'); }

// 14-energia-g3.js:139
function energiaG3CmOficial(mesObj, c){
  const f = energiaG3CmFonte(mesObj);
  if(f === 'planilha') return c.cmPct || 0;
  if(f === 'regra'){ const p = energiaG3CmRegra(mesObj, c); if(p !== null) return p; }
  return energiaG3CmSimples(mesObj, c);
}

// 15-energia-g3-rateio-rs.js:15
const G3RS_BASE_CATS = ['ENEL (Conta Eletropaulo)', 'Mercado Livre', 'Encargo de Reserva', 'Serviço de Gestão M.L. (Indeco)', 'Manutenção Preventiva Subestação (85% G3)'];

// 15-energia-g3-rateio-rs.js:16
const G3RS_CAT = { cli06:'CLI-06', vuc:'Tomada Carro Elétrico (VUC)', rel6:'Relógio 6 (Vestiário CLI-04+CLI-03+CLI-05)', rest:'Restaurante' };

// 15-energia-g3-rateio-rs.js:17
const G3RS_CLI06 = 'CLI-06';

// 15-energia-g3-rateio-rs.js:18
const G3RS_ENEL_LINHAS = [
  ['demPonta','Demanda ponta','kW'], ['demFP','Demanda fora ponta','kW'],
  ['ultPonta','Ultrapassagem demanda ponta','kW'], ['ultFP','Ultrapassagem demanda fora ponta','kW'],
  ['consPonta','Consumo ponta TUSD','kWh'], ['consFP','Consumo fora ponta TUSD','kWh'],
  ['ufer','Ufer fora ponta TE',''], ['leiEst','Demanda Lei Estadual 16.886/18',''],
  ['escassez','Encargo escassez hídrica',''], ['bandeiras','Adicional de bandeira',''],
  ['conexao','Encargo de conexão',''], ['cosip','COSIP',''], ['pis','PIS/PASEP',''], ['cofins','COFINS',''],
  ['outros','Outros (gestão M.L.)',''], ['fic','FIC / multa / juros','']
];

// 15-energia-g3-rateio-rs.js:28
const G3RS_ITENS = [
  { k:'cli06', nome:'Restaurante (CLI-06) — Relógio 4 + 6', curto:'Restaurante', dentroConta:true },
  { k:'rel3',  nome:'Relógio 3 — CLI-04', curto:'Relógio 3', dentroConta:true },
  { k:'rel6',  nome:'Relógio 6 — vestiário (CLI-04 + CLI-03 + CLI-05)', curto:'Vestiário', dentroConta:true },
  { k:'vuc',   nome:'Tomadas Carros Elétricos (VUC)', curto:'VUC', dentroConta:false },
  { k:'manut', nome:'Manutenção preventiva subestação G3', curto:'Manut. G3', dentroConta:false }
];

// 15-energia-g3-rateio-rs.js:35
const G3RS_DEFAULT = () => ({
  fatura: {}, mlTarifa: 1172958.20, mlFonte: 'fixo',
  relogios: { r1:125, r2:0, rel6:171, fp:40, cli06:6390, rel3Cli04:4401 },
  vucKwh: 0,
  manutG3: { valor: 0, cliente: 'CLI-01' },
  dist: { rel6: {'CLI-03':0.1657, 'CLI-05':0.5038, 'CLI-04':0.3305}, vuc: {'CLI-01':0.5, 'CLI-02':0.5} },
  baseModo: 'planilha',
  excecoes: []
});

// 15-energia-g3-rateio-rs.js:86
function g3rsMigrarRelogios(R){
  if(!R) return R;
  if(R.rel3Cli04 === undefined && R.vestiario !== undefined){ R.rel3Cli04 = R.vestiario; delete R.vestiario; }
  if(R.rel6 === undefined && R.r3 !== undefined){ R.rel6 = R.r3; delete R.r3; }
  return R;
}

// 15-energia-g3-rateio-rs.js:92
function g3rsGet(mesObj){
  if(mesObj.rs){ g3rsMigrarRelogios(mesObj.rs.relogios); return mesObj.rs; }
  // mês sem rs: herda leituras, regras e ML fixo do mês anterior; fatura e exceções começam vazias
  const idx = energiaG3Meses.indexOf(mesObj);
  const ant = energiaG3Meses.slice(0, Math.max(0, idx)).reverse().find(m => m.rs);
  const d = G3RS_DEFAULT();
  if(ant){
    const a = ant.rs;
    d.mlTarifa = a.mlTarifa; d.mlFonte = a.mlFonte; d.relogios = g3rsMigrarRelogios({...a.relogios});
    d.manutG3 = {...a.manutG3}; d.dist = JSON.parse(JSON.stringify(a.dist)); d.baseModo = a.baseModo;
  }
  mesObj.rs = d;
  return d;
}

// 15-energia-g3-rateio-rs.js:107
const g3rsN = v => { const n = parseFloat(String(v).replace(/\./g, (String(v).includes(',') ? '' : '.')).replace(',', '.')); return isNaN(n) ? 0 : n; };

// 15-energia-g3-rateio-rs.js:110
const g3rsEhCli01 = nome => /CLI-01/i.test(String(nome||''));

// 15-energia-g3-rateio-rs.js:111
function g3rsCalc(mesObj){
  const rs = g3rsGet(mesObj);
  const cu = mesObj.custos || {};
  const F = k => rs.fatura[k] || [0,0];
  const fio = G3RS_ENEL_LINHAS.reduce((a,[k]) => a + (F(k)[1]||0), 0);
  const kwhFat = (F('consPonta')[0]||0) + (F('consFP')[0]||0);
  const mlMes = cu['Mercado Livre'] || 0;
  const mlT = rs.mlFonte === 'mes' ? mlMes : (rs.mlTarifa||0);
  const totalFatura = fio + mlT;
  const tarifa = kwhFat > 0 ? totalFatura / kwhFat : 0;
  const tarifaSemUlt = kwhFat > 0 ? (totalFatura - (F('ultPonta')[1]||0)) / kwhFat : 0;

  const R = rs.relogios || {}; const fp = R.fp || 0;
  const rel = {
    r1: { kwh: (R.r1||0)*fp }, r2: { kwh: (R.r2||0)*fp },
    rel3: { kwh: R.rel3Cli04||0 }, cli06: { kwh: R.cli06||0 }, rel6: { kwh: (R.rel6||0)*fp }
  };
  Object.values(rel).forEach(o => o.calc = o.kwh * tarifa);

  // valor de cada item cobrado direto: relógio × tarifa; sem tarifa, cai para a Entrada de custos
  const it = {};
  const viaRelogio = (k, cat) => {
    const o = rel[k], siga = cat ? (cu[cat]||0) : 0;
    if(tarifa > 0 && o.kwh > 0) return { valor:o.calc, kwh:o.kwh, fonte:'relógio × tarifa', siga: cat ? siga : null };
    return { valor:siga, kwh:o.kwh, fonte: cat ? 'Entrada de custos' : '—', siga: cat ? siga : null };
  };
  it.cli06 = viaRelogio('cli06', G3RS_CAT.cli06);
  it.rel3  = viaRelogio('rel3', null);
  it.rel6  = viaRelogio('rel6', G3RS_CAT.rel6);
  const vucSiga = cu[G3RS_CAT.vuc] || 0;
  it.vuc = (rs.vucKwh > 0 && tarifa > 0)
    ? { valor: rs.vucKwh*tarifa, kwh: rs.vucKwh, fonte:'kWh × tarifa', siga: vucSiga }
    : { valor: vucSiga, kwh: tarifa > 0 ? vucSiga/tarifa : 0, kwhEstimado:true, fonte:'Entrada de custos', siga: vucSiga };
  it.manut = { valor: (rs.manutG3 && rs.manutG3.valor) || 0, kwh: 0, fonte:'digitado neste relatório', siga:null };

  const A = G3RS_BASE_CATS.reduce((a,cat) => a + (cu[cat]||0), 0);
  const B = it.cli06.valor + it.rel3.valor + it.rel6.valor;
  const C = A - B;
  // CLI-01 rateia sobre (C − D): sai da base a Manutenção Preventiva 85% G3 (RATEIOGERAL ABF19 = ABF17 − ABF8)
  const D85 = cu['Manutenção Preventiva Subestação (85% G3)'] || 0;
  const Ccli01 = C - D85;
  const D = it.vuc.valor + it.manut.valor;
  const custoTotal = A + D;

  const dist = rs.dist || {};
  const share = (mapa, nome) => (mapa && mapa[nome]) || 0;
  const of = mesObj.clientes.map(c => energiaG3CmOficial(mesObj, c));
  const somaPct = of.reduce((a,b) => a+b, 0);
  const exc = (rs.excecoes||[]);
  const ajustesDe = nome => exc.filter(e => e.tipo === 'ajuste' && e.cliente === nome);
  const kwhExibDe = nome => { const e = exc.find(e => e.tipo === 'kwh' && e.cliente === nome); return e ? e.valor : null; };

  const linhas = mesObj.clientes.map((c, i) => {
    const pct = rs.baseModo === 'normalizado' ? (somaPct > 0 ? of[i]/somaPct : 0) : of[i];
    const L = { nome:c.nome, apoio:c.apoio||0, cm:c.cmKwh||0, pct, pctOficial:of[i] };
    L.kwh = L.apoio + L.cm;
    L.base = g3rsEhCli01(c.nome) ? Ccli01 : C;
    L.consumo = L.base * pct;
    L.vuc = it.vuc.valor * share(dist.vuc, c.nome);
    L.manut = (rs.manutG3 && rs.manutG3.cliente === c.nome) ? it.manut.valor : 0;
    L.rel6 = it.rel6.valor * share(dist.rel6, c.nome);
    L.rel3 = c.nome === 'CLI-04' ? it.rel3.valor : 0;
    L.rest = 0;
    L.kwhItens = { vuc: it.vuc.kwh * share(dist.vuc, c.nome), rel6: it.rel6.kwh * share(dist.rel6, c.nome), rel3: c.nome === 'CLI-04' ? it.rel3.kwh : 0, rest: 0 };
    L.ajustes = ajustesDe(c.nome);
    L.ajuste = L.ajustes.reduce((a,e) => a + (e.valor||0), 0);
    L.total = L.consumo + L.vuc + L.manut + L.rel6 + L.rel3 + L.rest + L.ajuste;
    L.kwhExib = kwhExibDe(c.nome);
    L.idx = i;
    return L;
  });
  // CLI-06 (restaurante) — só o próprio relógio
  const E = { nome:G3RS_CLI06, apoio:0, cm:0, kwh:it.cli06.kwh, pct:0, pctOficial:0, consumo:0, vuc:0, manut:0, rel6:0, rel3:0, rest:it.cli06.valor,
              kwhItens:{vuc:0, rel6:0, rel3:0, rest:it.cli06.kwh}, extra:true, idx:mesObj.clientes.length };
  E.ajustes = ajustesDe(G3RS_CLI06); E.ajuste = E.ajustes.reduce((a,e) => a + (e.valor||0), 0);
  E.total = E.rest + E.ajuste; E.kwhExib = kwhExibDe(G3RS_CLI06);
  linhas.push(E);

  const tot = k => linhas.reduce((a,L) => a + (L[k]||0), 0);
  const totalCobrado = tot('total');
  const avisos = [];
  if(!(tarifa > 0)) avisos.push('Espelho da fatura ENEL sem kWh/R$ — os relógios usam o valor da Entrada de custos (Relógio 3 fica zerado). Preencha o espelho para calcular kWh × tarifa.');
  if(Math.abs(somaPct - 1) > 0.0005 && rs.baseModo !== 'normalizado') avisos.push(`Soma do CM % oficial = ${(somaPct*100).toFixed(2)}% (a planilha usa cenários de ALVO diferentes para GRP-01 e para CLI-04/CLI-05). Efeito: ${fmtRS(C*(somaPct-1))} a ${somaPct > 1 ? 'mais' : 'menos'} que o custo do mês.`);
  if((cu[G3RS_CAT.rest]||0) > 0) avisos.push(`"Restaurante" na Entrada de custos (${fmtRS(cu[G3RS_CAT.rest])}) é o mesmo consumo da CLI-06 — não entra neste relatório para não contar duas vezes.`);
  [['cli06','CLI-06'],['rel6','Relógio 6']].forEach(([k, n]) => { const o = it[k]; if(o.fonte.startsWith('relógio') && o.siga > 0 && Math.abs(o.siga - o.valor) > 1) avisos.push(`${n}: Entrada de custos ${fmtRS(o.siga)} × relógio ${fmtRS(o.valor)} — o relatório usa o relógio.`); });
  const s6 = Object.values(dist.rel6||{}).reduce((a,b) => a+b, 0), sv = Object.values(dist.vuc||{}).reduce((a,b) => a+b, 0);
  if(Math.abs(s6 - 1) > 0.0001) avisos.push(`Divisão do vestiário soma ${(s6*100).toFixed(2)}% (deveria ser 100%).`);
  if(Math.abs(sv - 1) > 0.0001) avisos.push(`Divisão da tomada VUC soma ${(sv*100).toFixed(2)}% (deveria ser 100%).`);
  if(rs.mlFonte !== 'mes' && mlMes > 0 && Math.abs(mlMes - (rs.mlTarifa||0)) > 1) avisos.push(`Tarifa dos relógios usa o Mercado Livre fixo da planilha (${fmtRS(rs.mlTarifa||0)}); o Mercado Livre do mês é ${fmtRS(mlMes)}. Troque em "ML usado na tarifa" se quiser o valor do mês.`);

  return { rs, fio, kwhFat, mlT, mlMes, totalFatura, tarifa, tarifaSemUlt, rel, it, A, B, C, D85, Ccli01, D, custoTotal, somaPct, linhas, totalCobrado,
           diferenca: totalCobrado - custoTotal, avisos, tot };
}
;this.__oraculo = { energiaG3Meses, ENERGIA_G3_AC_DOA, energiaG3AjusteAC, energiaG3CmRegra, energiaG3CmSimples, energiaG3CmFonte, energiaG3CmOficial, G3RS_BASE_CATS, G3RS_CAT, G3RS_CLI06, G3RS_ENEL_LINHAS, G3RS_ITENS, G3RS_DEFAULT, g3rsMigrarRelogios, g3rsGet, g3rsN, g3rsEhCli01, g3rsCalc };
