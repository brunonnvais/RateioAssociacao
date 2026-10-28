# ADR 0002 — O código do SIGA v39.30 como oráculo de teste, com clientes codificados

**Situação:** aceita (E0).

**Origem:** prompt, seção 5 ("rode a função original do SIGA em teste isolado como oráculo"); DA-35 e DA-36 (Bruno, 28/10/2026).

## Decisão
- **Extração:** `scripts/oraculo/extrair-siga.mjs` lê o SIGA da pasta local `docs/referencia/`, que fica fora do Git.
  - Copia só as declarações de cálculo, sem alterar a lógica.
  - Confere o SHA-256 de cada arquivo de origem, para garantir que a versão é a v39.30.
- **Fixtures:** geradas rodando o SIGA original completo num `vm`: seeds, patches e o botão "Carregar da planilha" do G3.
- **Clientes como códigos:**
  - os nomes viram códigos (`CLI-01`…) por uma tabela local, fora do Git;
  - identificadores do código que contêm nome de cliente (ex.: `ediva`, `Cseara`) são trocados da mesma forma no código e nas fixtures;
  - o extrator falha se sobrar algum nome.
- **Testes do oráculo:** `tests/oraculo/` prova que ele reproduz:
  - o PMBOK CT06/CT07 (set/2026, tolerância R$ 0,01);
  - os exemplos levantados na análise.
- **Uso nas entregas E2 a E5:** o cálculo novo (centavos, maior resto) é comparado ao oráculo cliente a cliente. A diferença aceita é de até R$ 0,01.

## Limite conhecido
O extrator precisa citar três identificadores do SIGA pelo nome original para encontrá-los: `G3RS_EDIVA`, `g3rsEhSeara` e `.ediva`. É código-fonte do sistema de referência, não dado de cliente.
