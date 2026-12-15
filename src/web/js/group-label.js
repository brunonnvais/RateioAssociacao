// Teste do Pedro de 12/12/2026, item 16: o grupo aparece pelo nome cadastrado ("Setor Geral", "G3 Fria"), não pelo código
// técnico (SETORGERAL, G3FRIA). Sem nome (resposta antiga), o código. Pura, para o teste de unidade.

/** @param {{ nome?: string|null, codigo?: string|null }} group */
export const groupLabel = (group) => (typeof group?.nome === 'string' && group.nome.trim() !== '' ? group.nome : (group?.codigo ?? ''));
