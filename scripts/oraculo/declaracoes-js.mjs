// Extrai declarações de nível superior (function / const / let) de um script do SIGA, pelo nome, sem executar nada.
// Usado só pelo extrator do oráculo (extrair-siga.mjs). O scanner respeita strings, templates, comentários e regex.

/** Caracteres depois dos quais uma barra começa uma regex (e não uma divisão). */
const REGEX_PREFIX = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);

/**
 * Percorre `source` a partir de `start`, chamando `visit(char, index, depth)` só para caracteres de código (fora de string,
 * template, comentário e regex), já com a profundidade de (), [] e {} atualizada. Para quando `visit` devolve true e
 * devolve esse índice (ou -1 no fim do texto).
 */
function scan(source, start, visit) {
  let depth = 0;
  let previous = '';
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i = source.indexOf('\n', i);
      if (i === -1) return -1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i = source.indexOf('*/', i + 2) + 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      i = skipString(source, i, ch);
      previous = ch;
      continue;
    }

    if (ch === '`') {
      i = skipTemplate(source, i);
      previous = '`';
      continue;
    }

    if (ch === '/' && (REGEX_PREFIX.has(previous) || /\breturn\s*$/.test(source.slice(Math.max(0, i - 8), i)))) {
      i = skipRegex(source, i);
      previous = '/';
      continue;
    }

    if (ch === '{' || ch === '(' || ch === '[') depth++;
    if (ch === '}' || ch === ')' || ch === ']') depth--;
    if (visit(ch, i, depth)) return i;
    if (!/\s/.test(ch)) previous = ch;
  }

  return -1;
}

function skipString(source, i, quote) {
  for (let j = i + 1; j < source.length; j++) {
    if (source[j] === '\\') j++;
    else if (source[j] === quote) return j;
  }

  throw new Error(`String sem fim na posição ${i}.`);
}

function skipTemplate(source, i) {
  for (let j = i + 1; j < source.length; j++) {
    if (source[j] === '\\') j++;
    else if (source[j] === '`') return j;
    else if (source[j] === '$' && source[j + 1] === '{') {
      // expressão ${ ... }: termina no } que deixa a profundidade negativa
      j = scan(source, j + 2, (ch, _k, depth) => ch === '}' && depth === -1);
      if (j === -1) break;
    }
  }

  throw new Error(`Template sem fim na posição ${i}.`);
}

function skipRegex(source, i) {
  let inClass = false;
  for (let j = i + 1; j < source.length; j++) {
    const ch = source[j];
    if (ch === '\\') j++;
    else if (ch === '[') inClass = true;
    else if (ch === ']') inClass = false;
    else if (ch === '/' && !inClass) {
      while (/[a-z]/i.test(source[j + 1] ?? '')) j++;
      return j;
    } else if (ch === '\n') throw new Error(`Regex sem fim na posição ${i}.`);
  }

  throw new Error(`Regex sem fim na posição ${i}.`);
}

/** Fim (índice inclusivo) da declaração que começa em `start`. */
function declarationEnd(source, start, kind) {
  if (kind === 'function') {
    let opened = false;
    return scan(source, start, (ch, _i, depth) => {
      if (!opened && ch === '{' && depth === 1) {
        opened = true; // primeira chave fora dos parâmetros: o corpo
        return false;
      }

      return opened && ch === '}' && depth === 0;
    });
  }

  return scan(source, start, (ch, _i, depth) => ch === ';' && depth === 0);
}

/**
 * @param {string} source script do SIGA
 * @param {string[]} names nomes das declarações, na ordem desejada
 * @returns {{ name: string, code: string, line: number }[]}
 */
export function extractDeclarations(source, names) {
  return names.map((name) => {
    const pattern = new RegExp(`^(?:async\\s+function\\s+${name}\\s*\\(|function\\s+${name}\\s*\\(|(?:const|let)\\s+${name}\\b)`, 'm');
    const match = pattern.exec(source);
    if (!match) throw new Error(`Declaração não encontrada: ${name}`);
    const kind = match[0].includes('function') ? 'function' : 'variable';
    const end = declarationEnd(source, match.index, kind);
    if (end === -1) throw new Error(`Fim da declaração não encontrado: ${name}`);
    const line = source.slice(0, match.index).split('\n').length;
    return { name, code: source.slice(match.index, end + 1), line };
  });
}
