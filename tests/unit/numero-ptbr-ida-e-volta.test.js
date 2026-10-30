// Propriedade do leitor/formatador pt-BR único (QA da E2, defeito 1): para todo tipo de campo, ler(formatar(x)) === x. O
// texto que a API manda para a tela tem de voltar igual ao gravar de novo sem mexer. Gerador pseudoaleatório com semente fixa
// (o mesmo conjunto a cada execução) e os casos de borda que derrubavam a ida e volta ("1.234", "1.000.000"). Também o texto
// como se digita, com ponto em todo milhar ("5.742.717", "1.172.958,20"): dois ou mais pontos são milhar; ambíguo é só um
// ponto seguido de 3 dígitos ("1.234").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PLACES, comMilhar, formatarNumeroPtBr, lerNumeroPtBr } from '../../src/shared/numero-ptbr.js';

/** LCG de 32 bits: determinístico, sem Math.random. */
function generator(seed) {
  let state = seed >>> 0;
  return (limit) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % limit;
  };
}

/** Decimal canônico aleatório com até `places` casas (sem zeros à direita, como o leitor devolve). */
function canonical(next, places, negative) {
  const digits = 1 + next(13);
  let integer = String(next(10));
  for (let index = 1; index < digits; index += 1) integer += String(next(10));
  integer = integer.replace(/^0+(?=\d)/, '');
  let fraction = '';
  const size = places === 0 ? 0 : next(places + 1);
  for (let index = 0; index < size; index += 1) fraction += String(next(10));
  fraction = fraction.replace(/0+$/, '');
  const zero = /^0+$/.test(integer) && fraction === '';
  return `${negative && !zero && next(2) === 1 ? '-' : ''}${integer}${fraction ? `.${fraction}` : ''}`;
}

/** Tipos de campo do sistema e como a tela formata cada um (R$ sempre com 2 casas). */
const FIELDS = [
  { tipo: 'reais', places: MAX_PLACES.reais, negativo: true, format: { casas: 2 } },
  { tipo: 'kwh', places: MAX_PLACES.kwh, negativo: false, format: {} },
  { tipo: 'percentual', places: MAX_PLACES.percentual, negativo: false, format: {} },
  { tipo: 'inteiro', places: MAX_PLACES.inteiro, negativo: false, format: {} },
  { tipo: 'decimal', places: 6, negativo: true, format: {} },
];
const EDGES = ['0', '1', '999', '1000', '1234', '1000000', '1234567.89', '0.5', '0.000001', '-1234.5', '-1000', '400000', '6200'];

for (const field of FIELDS) {
  test(`PTBR-PROP-${field.tipo}: ler(formatar(x)) === x (2.000 valores + bordas)`, () => {
    const next = generator(0x5e4b0 + field.places);
    const values = [...EDGES, ...Array.from({ length: 2000 }, () => canonical(next, field.places, field.negativo))].filter((value) => {
      const [, fraction = ''] = value.replace('-', '').split('.');
      return fraction.length <= field.places && (field.negativo || !value.startsWith('-'));
    });
    for (const value of values) {
      const text = formatarNumeroPtBr(value, field.format);
      const read = lerNumeroPtBr(text, {
        tipo: field.tipo,
        casas: field.tipo === 'decimal' ? field.places : undefined,
        negativo: field.negativo,
      });
      assert.ok(read.ok, `${field.tipo} ${value} → "${text}": ${read.erro}`);
      assert.equal(read.valor, value, `${field.tipo} ${value} → "${text}" → ${read.valor}`);
    }
  });
}

/** Como a pessoa digita: ponto em todo milhar ("5.742.717", "1.172.958,20"). */
function typedGrouped(value) {
  const [, sign = '', integer, fraction = ''] = /^(-)?(\d+)(?:\.(\d+))?$/.exec(value);
  return `${sign}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${fraction ? `,${fraction}` : ''}`;
}

for (const field of FIELDS) {
  test(`PTBR-PROP-digitado-${field.tipo}: com ponto em todo milhar lê o mesmo valor; um ponto só, sem vírgula, é ambíguo`, () => {
    const next = generator(0x7a11 + field.places);
    const typed = [...EDGES, '5742717', '1172958.2', ...Array.from({ length: 2000 }, () => canonical(next, field.places, field.negativo))];
    const values = typed.filter((value) => {
      const [, fraction = ''] = value.replace('-', '').split('.');
      return fraction.length <= field.places && (field.negativo || !value.startsWith('-'));
    });
    let ambiguous = 0;
    for (const value of values) {
      const text = typedGrouped(value);
      const read = lerNumeroPtBr(text, {
        tipo: field.tipo,
        casas: field.tipo === 'decimal' ? field.places : undefined,
        negativo: field.negativo,
      });
      if ((text.match(/\./g) ?? []).length === 1 && !text.includes(',')) {
        assert.match(read.erro ?? '', /ambíguo/, `"${text}" deveria ser ambíguo`);
        ambiguous += 1;
        continue;
      }

      assert.ok(read.ok, `${field.tipo} ${value} → "${text}": ${read.erro}`);
      assert.equal(read.valor, value, `${field.tipo} ${value} → "${text}" → ${read.valor}`);
    }

    assert.ok(ambiguous > 0, 'o conjunto também tem o caso ambíguo');
  });
}

test('PTBR-MILHAR exibição com milhar (área na lista: "15.000 m²"); o valor do campo editável continua sem ponto ("15000")', () => {
  assert.equal(formatarNumeroPtBr('15000', { milhar: true }), '15.000');
  assert.equal(formatarNumeroPtBr('27758.38', { milhar: true }), '27.758,38');
  assert.equal(formatarNumeroPtBr('999', { milhar: true }), '999');
  assert.equal(formatarNumeroPtBr('15000'), '15000', 'sem a opção: o que o campo editável mostra');
  assert.deepEqual(['15000', '27758,38', '1.234,5', '500', ''].map(comMilhar), ['15.000', '27.758,38', '1.234,5', '500', '']);
});

test('PTBR-PROP-formato: inteiro sem ponto de milhar; com decimais, com ponto; R$ sempre 2 casas', () => {
  assert.equal(formatarNumeroPtBr('1234'), '1234');
  assert.equal(formatarNumeroPtBr('1000000'), '1000000');
  assert.equal(formatarNumeroPtBr('1234.5'), '1.234,5');
  assert.equal(formatarNumeroPtBr('1234', { casas: 2 }), '1.234,00');
  assert.equal(formatarNumeroPtBr('-1172958.2', { casas: 2 }), '-1.172.958,20');
});
