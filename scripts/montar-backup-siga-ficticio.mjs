// E9.4: monta o backup FICTÍCIO do SIGA usado nos testes da carga (tests/fixtures/siga-backup-ficticio.json). Só clientes
// CLI-xx e e-mails @exemplo.test; as formas das chaves são as do SIGA v39.45 (o valor de cada chave vai como TEXTO JSON).
import { writeFileSync } from 'node:fs';

const dados = {
  rateios_areas: {
    G1: [
      { nome: 'CLI-01', area: 1200.5 },
      { nome: 'cli-02 ', area: 800 },
    ],
    'G3 Fria': [
      { nome: 'CLI-03', area: 2500 },
      { nome: 'CLI-04', percentualFixo: 10 },
    ],
    'Setor Geral': [{ nome: 'CLI-01', area: 300 }],
  },
  rateios_contatos: {
    'CLI-01': [
      { nome: 'Pessoa Exemplo Um', email: 'um@exemplo.test' },
      { nome: 'Pessoa Exemplo Dois', email: 'DOIS@exemplo.test' },
    ],
    'CLI-03': [{ nome: 'Pessoa Exemplo Três', email: 'tres@exemplo.test' }],
  },
  rateios_lancamentos: [
    {
      data: '2026-08-10',
      clientes: [
        { nome: 'CLI-01', notaFiscal: false, pctImposto: 0 },
        { nome: 'CLI-03', notaFiscal: true, pctImposto: 12 },
      ],
    },
    { data: '2026-09-15', clientes: [{ nome: 'CLI-01', notaFiscal: true, pctImposto: 14.25 }] },
  ],
  rateios_txadm_padrao: 15,
  energia_meses: [
    {
      mes: '2026-09',
      clientes: [
        { nome: 'CLI-05', kwh: 1000 },
        { nome: 'CLI-02', kwh: 500 },
      ],
    },
  ],
  energia_g3_meses: [
    {
      mes: '2026-09',
      clientes: [{ nome: 'CLI-06' }, { nome: 'CLI-07' }, { nome: 'CLI-08' }],
      rs: {
        mlTarifa: 1172958.2,
        mlFonte: 'fixo',
        baseModo: 'planilha',
        relogios: { fp: 40 },
        manutG3: { valor: 0, cliente: 'CLI-06' },
        dist: { rel6: { 'CLI-06': 0.1657, 'CLI-07': 0.5038, 'CLI-08': 0.3305 }, vuc: { 'CLI-06': 0.5, 'CLI-09': 0.5 } },
        excecoes: [{ id: 'x1', cliente: 'CLI-06', tipo: 'ajuste', valor: 10, desc: 'exemplo', mostrar: false }],
      },
    },
  ],
  gerador_meses: {
    '2026-08': {
      litrosHora: 90,
      kwHora: 400,
      precoLitro: 6.5,
      manutKw: 0.5,
      deprecKw: 0.2,
      clientes: [{ nome: 'CLI-10', pct: 100, cv: '1' }],
    },
    '2026-09': {
      litrosHora: 93.2,
      kwHora: 400,
      precoLitro: 6.9534,
      manutKw: 0.5,
      deprecKw: 0.222325293922249,
      clientes: [
        { nome: 'CLI-10', pct: 60, cv: '2191' },
        { nome: 'CLI-11', pct: 40, cv: '2192' },
      ],
    },
  },
  lixo_meses: {
    '2026-09': {
      caminhao: 5250,
      pragas: 907.85,
      admPct: 13.5,
      ajPesos: { g12: 0.1, xodo: -0.1 },
      pesos: { g12: 0.196, xodo: 0.368, swift: 0.17, via: 0.265 },
      xodoPctG12: 5,
      swiftContrato: 3500,
      swiftPartG12: 50,
      xodoSplitG2: 52.67642024016139,
      clientes: [
        { nome: 'CLI-12', pct: 60, ajAdm: 10, cv: '2210' },
        { nome: 'CLI-13', pct: 35, ajAdm: -10, cv: '2211' },
      ],
    },
  },
  // Fora da carga (o backup inteiro tem outras chaves): ignoradas.
  cloro_foto_1: 'data:image/png;base64,AAAA',
};

const backup = {
  app: 'SIGA',
  versao: 2,
  geradoEm: '2026-11-19T10:00:00.000Z',
  dados: Object.fromEntries(Object.entries(dados).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)])),
};
writeFileSync(new URL('../tests/fixtures/siga-backup-ficticio.json', import.meta.url), `${JSON.stringify(backup, null, 2)}\n`);
console.log('tests/fixtures/siga-backup-ficticio.json');
