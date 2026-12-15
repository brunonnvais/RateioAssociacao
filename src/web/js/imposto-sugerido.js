// Teste do Pedro de 12/12/2026, item 18: ao marcar "Emite NF" no lançamento do ABL, o % de imposto vazio recebe o imposto
// padrão do mês (parâmetro abl.imposto_padrao, com vigência; o SIGA usa 14,25%). Só sugere: não apaga o que já foi digitado
// e, sem o parâmetro vigente, não inventa número. Pura, para o teste de unidade.

/**
 * @param {{ checked: boolean, current: string, padrao: string|null|undefined }} state
 * @returns {string} o valor que o campo deve mostrar
 */
export function impostoSugerido({ checked, current, padrao }) {
  if (!checked) return current;
  if (typeof current === 'string' && current.trim() !== '') return current;
  return typeof padrao === 'string' && padrao.trim() !== '' ? padrao : current;
}
