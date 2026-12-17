# Estado da arquitetura

**Última entrega aprovada:** E6 (saídas e conferência), tag `checkpoint/e6-approved` (02/11/2026). **Em aprovação:** E7 (pacote
de homologação para o TI), branch `feature/e7-homologacao`.

## Camadas e padrão
- **Padrão TI Serbom** (Trilha seção 2.1; ADR 0001): Node 24, Express 5, Prisma 6, MySQL 8.4 em Docker, front em JavaScript
  puro (DOM com `el()`, nunca `innerHTML` com dado).
- **`src/server/core`**: toda regra de negócio, pura (sem banco, rede, relógio ou aleatório; teste de arquitetura). Cálculos
  em racional exato, centavos só no fim, fechando pelo maior resto.
- **`src/server/adapters`**: Prisma (MySQL) e memória (testes), PDF (pdfkit), Excel (SheetJS CE), sorteio (crypto), logo.
- **`src/server/http`**: rotas Express; permissão conferida na rota **e** de novo no núcleo.
- **`src/web`**: telas; o menu segue as permissões do `/api/usuarios/me`, relido a cada navegação e em 403.

## O que o sistema faz
- **Acesso:**
  - login próprio, com o cookie `__Host-` e a sessão revalidada no banco a cada requisição;
  - perfis como dados (ADMIN, OPERADOR, APROVADOR, FINANCEIRO, DIRETORIA), na matriz perfil × módulo × ação;
  - senha provisória sem e-mail (ADR 0004).
- **Fila de aprovação** (ADR 0003): cadastros, parâmetros, fechamento (sem reabertura desde a E7.2, DA-69), emissão e reemissão, alteração do
  lançamento ABL. Quem pede não aprova (K06). **Trilha append-only** por trigger, na mesma transação.
- **Cadastros com vigência** (E1): clientes por código imutável (`CLI-0001`, DA-53), grupos, fiscal, contatos, parâmetros e
  divisões, competências com o estado por rateio (Aberto → Em conferência → Fechado), ajustes com justificativa.
- **Cinco rateios**, cada um com entradas do mês, cálculo gravado (versão e hash) e a foto do fechamento:
  - **G3 (E2)**: aceite contra o PMBOK CT06/CT07 e o oráculo do SIGA;
  - **G1+G2 (E3)** e **ABL (E4)**;
  - **gerador e lixo (E5)**: com 500 cenários de propriedade contra o oráculo.
- **Saídas (E6):**
  - painel de conferência (ERRO bloqueia o fechamento; rateio fechado confere pela foto);
  - emissão numerada `RA-AAAA-NNNNNN` pela fila, com reemissão v2 do mesmo valor; o mês fechado é definitivo e se corrige com ajuste no mês seguinte (DA-69, que substitui a DA-62);
  - PDF de uma página por cliente, sem o nome de outro cliente, com letras sorteadas;
  - Excel interno com fórmulas vivas.
- **Oráculo do SIGA v39.30** (ADR 0002): o código de cálculo do SIGA como gabarito de teste.
- **Teste do Pedro de 12/12 e SIGA v39.46–v39.51** (dezembro de 2026, `docs/planos/siga-v39-46-a-51.md`):
  - carga do SIGA com de-para e cadastros do G1+G2 e do G3;
  - união de cadastros duplicados pela fila;
  - comunicado realizado ou programado;
  - edição do lançamento ABL com prévia, "a cobrar" e histórico;
  - Setor Geral automático por parâmetros;
  - marca da versão nos PDF e Excel;
  - CV com 4 dígitos;
  - Relatório de Conferência do ABL com "TX_ADM + Imposto embutidos".

## Pacote de homologação (E7)
- `npm run pacote:ti`: imagem do app e do MySQL 8.4.11 por digest, montadas da tag aprovada (`git archive`), salvas em
  arquivo (o TI instala sem internet), com o `SHA256SUMS.txt`, a versão, o guia de instalação `.docx` e o roteiro de subida.
- Só a porta **8543** (HTTPS) é visível. O container roda sem root. Os segredos são gerados no próprio servidor, e as contas do
  banco têm o mínimo (o app sem DDL).
- **Cópia de segurança** diária cifrada (AES-256), com 14 dias e o teste de restauração.
- `npm run pacote:testar`: a máquina limpa simulada e a atualização de uma versão antiga (`--atualizar-de`), num projeto
  isolado. Em outra porta com `--porta`.
- **DA-50:** toda migration tem teste sobre base preenchida (`tests/integration/migracao-base-preenchida.test.js`). Uma
  migration nova entra no teste sozinha.
- Guias em `docs/homologacao/`: o texto-fonte em Markdown e o `.docx` gerado (`npm run guias:docx`).

## Portão de qualidade (`npm run ci`)
Lint, formatação, varredura de segredos, unitários (com o oráculo e os aceites), integração no MySQL (bancos `pulso_test_*`),
E2E no Edge e `npm audit` com exceções datadas.

## O que ainda não existe ou depende de fora
- **Importação das planilhas** (DA-28): depende dos layouts do Pedro.
- **Projetos (GEP, NSI-36):** só a base (nome, descrição, arquivar/reativar, trilha), na `main` e no ar no CT105
  desde 17/12/2026 (`checkpoint/nsi36-base-approved`, `docs/auditoria/nsi36.md`); nenhum perfil oficial tem a permissão. As regras do
  módulo aguardam o Pedro (`docs/perguntas-pedro.md`, perguntas 12 e 15 a 23).
- **Envio do comunicado** por e-mail (DA-29).
- **Remoto Git corporativo** (K12): até lá, `npm run repo:copia` (git bundle conferido, no OneDrive).
- **Produção:** sobe num banco novo, nunca no da homologação. O primeiro mês de uso está em aberto (DA-65).
- As decisões e os pré-requisitos de negócio em aberto estão em `docs/decisoes-em-aberto.md` e no roteiro de teste com
  dados reais (N1 a N13).
