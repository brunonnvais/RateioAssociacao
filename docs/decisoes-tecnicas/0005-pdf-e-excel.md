# ADR 0005 — PDF com pdfkit e Excel com SheetJS, gerados no servidor (DA-27)

**Situação:** aceita (DA-27, proposta adotada no plano aprovado em 28/10/2026); versões confirmadas na E6 (02/11/2026).

## Contexto
A E6 gera os documentos ao cliente (PDF) e os relatórios internos (Excel). O plano manda gerar tudo no servidor: o documento
emitido é guardado, numerado e com hash, e nada é montado no navegador. O SIGA usa jsPDF e ExcelJS no navegador.

## Decisão
- **PDF:** `pdfkit` **0.20.2** (publicado em 30/08/2026), num adapter do servidor. Só as fontes padrão do PDF (Helvetica):
  nenhum arquivo de fonte no repositório.
- **Excel:** SheetJS CE **0.20.3** (`xlsx`), instalado do endereço oficial `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`
  (o SheetJS não publica as versões novas no registro do npm), como no PeopleFlow. Escreve fórmulas; o estilo é limitado.
- **Versões exatas** no `package.json`. Cada dependência transitiva nova foi conferida: publicada há pelo menos 2 semanas.
  - `tslib` 2.9.1 (de 30/10/2026, puxada por `@swc/helpers` do `fontkit`) foi fixada em **2.8.1** por `overrides`, dentro
    da faixa pedida (`^2.8.0`).
- `npm audit`: nenhum aviso novo; só as exceções já datadas (DA-40).
- ExcelJS 4.4.0 (a do SIGA) não entra.

## Consequências
- O núcleo continua sem I/O: as regras de cada documento (o que mostrar, letras, totais) ficam no core; o desenho do PDF e a
  montagem da planilha ficam nos adapters.
- Testes de conteúdo: o PDF é gerado sem compressão no teste e o texto é lido de volta (nome de outro cliente não pode
  aparecer); a planilha é relida com o próprio SheetJS (fórmulas e totais).
