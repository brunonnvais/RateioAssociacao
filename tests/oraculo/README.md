# Oráculo do SIGA v39.30

O código de cálculo do SIGA serve de referência para comparar o cálculo novo (plano, seção 5).

| Pasta ou arquivo | Conteúdo |
|---|---|
| `siga/*.js` | Declarações de cálculo copiadas do SIGA **sem alteração de lógica**. `MANIFESTO.json` traz a origem `arquivo:linha` e o SHA-256 dos originais |
| `fixtures/*.json` | Entradas geradas rodando o SIGA original: seeds, patches e o botão "Carregar da planilha" do G3 |
| `carregar.js` | Carrega um oráculo num `vm` isolado |
| `*.test.js` | Conferem que o oráculo reproduz o PMBOK (CT06/CT07, set/2026) e os exemplos levantados na análise |

## Regras
- **Clientes como códigos** (`CLI-01`…; DA-35):
  - um código por nome distinto do SIGA;
  - identificadores do código com nome de cliente (ex.: `cli06`, `Ccli01`) foram trocados igual no código e nas fixtures;
  - a tabela nome → código fica só na máquina, em `docs/referencia/` (fora do Git).
- **Sem seeds e sem dados pessoais** (DA-36): só entram as declarações listadas em `scripts/oraculo/extrair-siga.mjs`.
- **Não editar à mão.** Para regenerar, na máquina que tem `docs/referencia/`:

  ```powershell
  node scripts/oraculo/extrair-siga.mjs
  ```

  O extrator confere o SHA-256 dos originais e **falha se sobrar nome de cliente** na saída.
