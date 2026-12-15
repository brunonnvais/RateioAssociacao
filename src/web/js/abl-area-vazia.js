// Teste do Pedro de 12/12/2026, item 14: na "Nova área" do ABL, as listas Cliente e Grupo vazias (base nova, antes da carga)
// deixavam o formulário sem saída. Esta função diz o que falta; a tela mostra o aviso com os links (Carga do SIGA, Clientes,
// Grupos). Pura: sem DOM, para o teste de unidade.

/**
 * @param {unknown[]} clients opções de cliente da tela
 * @param {unknown[]} groups opções de grupo da tela
 * @returns {{ falta: string[], texto: string|null }}
 */
export function faltasParaArea(clients, groups) {
  const falta = [];
  if (!Array.isArray(clients) || clients.length === 0) falta.push('clientes');
  if (!Array.isArray(groups) || groups.length === 0) falta.push('grupos');
  if (falta.length === 0) return { falta, texto: null };
  return {
    falta,
    texto: `Ainda não há ${falta.join(' nem ')} cadastrados para a área. Traga os do SIGA pela Carga do SIGA (depois de aprovada, eles aparecem aqui) ou cadastre em Clientes e Grupos.`,
  };
}
