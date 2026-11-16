# Rastreabilidade dos 41 achados da auditoria do SIGA v39.30

**Pergunta:** algum dos 41 problemas do relatório de auditoria do SIGA v39.30 (`docs/referencia/Relatorio_Auditoria_SIGA_v39.30.pdf`,
28/10/2026, fora do Git) se repete no Pulso?

**Resposta:** 37 estão evitados, 34 deles com teste. Um não se aplica e três estão em aberto, com DA: A12 (segundo
mantenedor), M05 (o sistema ainda não apaga dado pessoal) e B06 (funções longas). O resumo está no fim.

Data: 04/11/2026, sobre a branch `feature/e7-homologacao`. Os códigos (C, A, M, B), os títulos e as gravidades são os do
relatório; o item da Trilha está entre parênteses. Os caminhos citados com "15:", "18:" etc. no relatório são do código do SIGA
e não se repetem aqui.

**Situação:**
- **evitado (com teste):** um teste do `npm run ci` falha se o problema voltar;
- **evitado (por desenho, sem teste):** o sistema é construído de um jeito que não tem o problema, mas nenhum teste o vigia;
- **não se aplica:** o sistema novo não tem a função onde o problema estava;
- **em aberto:** o sistema ainda tem o problema, ou parte dele, e há uma DA.

O teste `tests/unit/siga-auditoria.test.js` (SIGA-AUD-001 a 007) foi criado para este documento. Ele transforma em teste as
buscas que a Trilha fazia à mão: HTML com texto, eventos inline, `alert`/`confirm`/`prompt`, `catch` vazio, bibliotecas de
fora, protótipos e o corpo das requisições. Cada verificação foi conferida com um arquivo de violação temporário, que fez o teste
falhar.

## Críticos (6)

| Código | Achado (gravidade) | Como o sistema novo evita | Evidência | Situação |
|---|---|---|---|---|
| C01 | XSS: JSON da caixa @SIGA/Hidrômetro executa script sem clique (Crítico, B01) | Não há módulo de Hidrômetro nem caixa de entrada por pasta; e todo texto vai à tela como texto (`el()`, `textContent`), nunca como HTML | `src/web/js/dom.js`; `tests/unit/siga-auditoria.test.js` SIGA-AUD-001 | evitado (com teste) |
| C02 | XSS: JSON da caixa @SIGA/Cloro mostra hora e data sem escape (Crítico, B01) | O mesmo do C01: nenhum HTML montado com dado, em nenhuma tela | SIGA-AUD-001 | evitado (com teste) |
| C03 | XSS: planilha ATIVA mostra código RQ/CG sem escape (Crítico, B01) | O mesmo do C01; não há leitura de planilha externa (DA-28) | SIGA-AUD-001 | evitado (com teste) |
| C04 | `escapeHtml` não escapa aspas; descrições caem em atributos HTML (Crítico, B01) | Não existe escape manual: atributos entram por `setAttribute` e texto por `createTextNode`, que não interpretam HTML | `src/web/js/dom.js`; SIGA-AUD-001 e 002 | evitado (com teste) |
| C05 | `SIGA-dados.json` da pasta substitui toda a base sem validar chaves nem esquema (Crítico, B03) | Não há arquivo de dados: tudo entra pela API, que só aceita os campos de cada rota, e cada mudança de cadastro ou parâmetro passa pela fila de aprovação (quem pede não aprova). A volta de uma cópia é um procedimento do TI, testado | `src/server/http/route-helpers.js` (`readBody`); SIGA-AUD-006; `tests/unit/core/b1-approvals.test.js`; `npm run pacote:testar` (restauração) | evitado (com teste) |
| C06 | `onclick` com texto interpolado protegido só com `'` (Crítico, B01) | Nenhum evento inline: todos com `addEventListener`, recebendo o objeto, não um texto | SIGA-AUD-002 | evitado (com teste) |

## Altos (12)

| Código | Achado (gravidade) | Como o sistema novo evita | Evidência | Situação |
|---|---|---|---|---|
| A01 | G3: soma do CM % = 106,2%; cobra ~R$ 139 mil acima do custo (Alto, F02) | A regra foi decidida pelo negócio (DA-01: é proposital, não se normaliza). O excedente aparece em R$ no painel e no relatório interno, e o modo normalizado existe como parâmetro | DA-01; `tests/aceite/g3-aceite.test.js` ("CM % soma 106,2% (DA-01)"); `tests/oraculo/oraculo-g3.test.js` | evitado (com teste) |
| A02 | SheetJS 0.18.5 com CVEs, usado para ler planilhas externas (Alto, B06) | O sistema não lê planilhas de fora (DA-28) e não usa o SheetJS. As bibliotecas do servidor passam pelo `npm audit` no CI | `package.json`; `scripts/audit-check.js`; `tests/unit/esec1-security.test.js` E-SEC1-TC-005 | não se aplica (não há leitura de planilha; se a importação vier com a DA-28, entra com o `npm audit` no CI) |
| A03 | 6 bibliotecas de CDN sem SRI (Alto, B05) | Nenhuma biblioteca no navegador vem de fora: tudo é servido pelo próprio sistema, e a CSP só permite a própria origem | SIGA-AUD-004; `tests/unit/http.test.js` ("cabeçalhos de segurança", CSP) | evitado (com teste) |
| A04 | JSON importados sem validação de tipo nem tamanho (Alto, B03) | Corpo JSON só objeto, até 64 KB, só com os campos da rota; cada campo validado no núcleo (tipo, faixa, formato pt-BR) | `src/server/http/route-helpers.js`; SIGA-AUD-006; `tests/unit/core/e1-cadastros.test.js` E1-TC-021 | evitado (com teste) |
| A05 | PDF G3 de cada cliente mostra valores do Assaí e da Ediva (Alto, C03) | Os relógios de outros clientes saem agrupados em uma linha (DA-03, padrão "agrupados"); o texto de cada PDF é conferido: nenhum outro cliente | `tests/unit/core/e6-documentos.test.js` E6-DOC-001; `tests/unit/core/e6-emissao.test.js` E6-EMI-002. A confirmação do gestor é o N6 | evitado (com teste) |
| A06 | Dados pessoais embutidos no código: RQs, logins, contatos, atas (Alto, C02) | Nenhum dado real no Git: fixtures e oráculo só com `CLI-xx` (DA-35), seeds do SIGA fora (DA-36), semente de desenvolvimento com usuários fictícios; o cadastro real só na homologação, pela tela | DA-35, DA-36; `tests/oraculo/README.md`; `scripts/dev-seed.js`; `npm run secrets:scan` (segredos). A busca dos nomes reais roda à mão, porque o mapa de nomes fica fora do Git | evitado (por desenho, sem teste) |
| A07 | Sem trilha de auditoria de alterações em valores de cobrança (Alto, D02) | Toda gravação registra antes, depois, autor e data, na mesma transação; o banco recusa UPDATE e DELETE na trilha (gatilhos) | `tests/unit/core/f37-audit.test.js` F37-TC-001, 003, 010; `tests/integration/prisma-store-contracts.test.js` ("trilha append-only NO BANCO") | evitado (com teste) |
| A08 | Sem autenticação (Alto, D01) | Login com scrypt, sessão em cookie `__Host-`, limite de tentativas; toda rota confere a permissão no servidor | `tests/unit/http-auth.test.js` HTTP-AUTH-TC-002, 003, 012; `tests/unit/core/f35-access.test.js` F35-TC-002, 008 | evitado (com teste) |
| A09 | Conflito entre computadores ou abas: a última gravação vence (Alto, E03) | Banco único; cada registro tem versão, e uma gravação com versão antiga é recusada (409 "recarregue"); uma pendência por registro | `tests/contracts/store-contracts.js` (`ConcurrencyError`, na memória e no MySQL); `tests/integration/prisma-store-contracts.test.js` ("uma pendência por registro NO BANCO") | evitado (com teste) |
| A10 | Dado principal só no navegador; espelho depende de clique (Alto, E01) | O dado fica no MySQL do servidor do TI, com cópia diária cifrada automática e restauração testada | `tests/integration/` (MySQL real); `npm run pacote:testar` (passos 6 e 9: cópia e restauração) | evitado (com teste) |
| A11 | Nenhum teste compara os cálculos com a planilha de referência (Alto, F04) | Aceite de cada rateio contra o próprio código do SIGA (oráculo) e o G3 contra o PMBOK CT06/CT07, com R$ 0,01 de tolerância | `tests/aceite/` (G3, G1+G2, ABL, gerador, lixo); `tests/oraculo/` | evitado (com teste) |
| A12 | Um único desenvolvedor, sem Git nem segundo mantenedor (Alto, E05) | Há Git, com plano, decisões e Trilha por entrega, e cópia conferida (`npm run repo:copia`). **Faltam o segundo mantenedor (DA-67) e o remoto corporativo (DA-37, N2)** | `docs/fluxo-de-desenvolvimento.md`; `docs/estado-da-arquitetura.md`; `docs/auditoria/e7.md` (E05, K12) | em aberto (DA-67) |

## Médios (15)

| Código | Achado (gravidade) | Como o sistema novo evita | Evidência | Situação |
|---|---|---|---|---|
| M01 | PMBOK homologa a v39.27; o código entregue é a v39.30 (Médio, A02) | A versão do pacote (`VERSAO.txt`) é a tag aprovada e é a mesma da faixa HOMOLOGAÇÃO na tela; o teste do pacote confere as duas. (A versão do SIGA que serve de referência é a DA-02) | `scripts/montar-pacote-ti.js`; `npm run pacote:testar` (passo 4); `tests/unit/http.test.js` ("/api/ambiente mostra a faixa") | evitado (com teste) |
| M02 | Chaves dinâmicas sem filtrar `__proto__` (Médio, B04) | O corpo só aceita a lista de campos da rota: `__proto__`, `constructor` e campo a mais são recusados | SIGA-AUD-006 | evitado (com teste) |
| M03 | Sem Content-Security-Policy (Médio, B07) | CSP só da própria origem, sem script inline nem `eval`, sem moldura | `src/server/http/app.js`; `tests/unit/http.test.js` ("cabeçalhos de segurança") | evitado (com teste) |
| M04 | Letras fixas nos extratos de Lixo e Gerador permitem reidentificar clientes (Médio, C03) | Letras sorteadas a cada documento; o mapa letra → cliente fica só no registro interno (DA-26) | `tests/unit/core/e6-documentos.test.js` E6-DOC-002. A confirmação do gestor é o N7 | evitado (com teste) |
| M05 | Exclusão "permanente" de um usuário declarada e não aplicada (Médio, C02) | Não há seed com dado pessoal para carregar o que foi excluído (A06). Mas o sistema novo não apaga dado pessoal: a regra de quanto tempo guardar e o que apagar ainda não existe | DA-66 (LGPD); `docs/auditoria/e7.md` C01 e C04 | em aberto (DA-66) |
| M06 | Valores em float sem arredondamento por etapa; PDF não fecha por R$ 0,01 (Médio, F01) | Racional exato no cálculo, centavos no fim, maior resto: a soma dos clientes fecha exatamente | `tests/unit/core/e1-money.test.js` MONEY-TC-001 a 004; aceites em `tests/aceite/` | evitado (com teste) |
| M07 | Regras, percentuais e nomes de clientes chumbados no código (Médio, F03) | Cliente por ID e código; fatores, percentuais, taxas e clientes de papel especial são parâmetros com vigência, aprovados pela fila | `prisma/schema.prisma` (parâmetros e vigências); `tests/unit/core/e1-cadastros.test.js`; `docs/auditoria/e7.md` F03. Nenhum teste procura constantes no núcleo | evitado (por desenho, sem teste) |
| M08 | Duas metodologias de R$ no G3; o Excel antigo conta o restaurante duas vezes (Médio, F02) | Um só cálculo por rateio; o Excel interno é montado do mesmo resultado, e o cobrado de cada cliente é o centavo do cálculo | `tests/unit/core/e6-excel.test.js` E6-XLS-001 a 004 | evitado (com teste) |
| M09 | Três leitores de número diferentes; "1.145" vira R$ 1,15 (Médio, F05) | Um leitor único pt-BR, no servidor e na tela, que recusa o formato ambíguo | `src/shared/numero-ptbr.js`; `tests/unit/core/e1-money.test.js` PTBR-TC-002; `tests/unit/numero-ptbr-ida-e-volta.test.js` | evitado (com teste) |
| M10 | Exceções manuais sem justificativa, autor ou histórico (Médio, F06) | Ajuste, exceção de pagamento e NF diferente exigem justificativa; ficam na trilha e no painel | `tests/unit/core/e1-cadastros.test.js` E1-TC-033; `tests/unit/core/e4-abl.test.js` ABL-TC-004 | evitado (com teste) |
| M11 | 31 `catch` vazios, inclusive em gravações financeiras (Médio, E04) | Nenhum `catch` vazio. Os 10 que ignoram um erro de propósito (cookie malformado, armazenamento do navegador indisponível, servidor sem resposta ao atualizar o menu, scripts de desenvolvimento) dizem por quê, e nenhum está no núcleo nem nos adaptadores de banco | SIGA-AUD-003 | evitado (com teste) |
| M12 | Falha de leitura faz a carga inicial sobrescrever dados reais (Médio, E04) | Falha de banco vira 503 com a causa, sem gravar nada; a semente só roda em desenvolvimento e teste, com a trava de banco | `tests/unit/http.test.js` QA-E4-F2; `tests/unit/db-guard.test.js`; `tests/integration/dev-users-login.test.js` | evitado (com teste) |
| M13 | Backup com lacunas: mesma pasta, só com pasta conectada, sem teste real (Médio, E02) | Cópia diária automática e cifrada (14 dias), na pasta de cópias que o TI define (T5), sem depender de ninguém conectado, com teste de restauração no roteiro | `deploy/pacote-ti/`; `docs/homologacao/roteiro-de-subida.md` (passos 6 e 9); `npm run pacote:testar`, que roda antes de cada pacote, mas não no `npm run ci` | evitado (com teste) |
| M14 | Sem internet, PDFs e Excel falham em silêncio (Médio, H01) | PDF e Excel são gerados no servidor (pdfkit, ExcelJS), sem nada da internet; erro vira mensagem na tela | SIGA-AUD-004; `tests/unit/core/e6-documentos.test.js`; `tests/unit/core/e6-excel.test.js` | evitado (com teste) |
| M15 | 459 funções globais num só script; protótipos nativos sobrescritos (Médio, G02) | Módulos ESM separados por camada; nenhum protótipo nativo sobrescrito | `tests/unit/architecture.test.js`; SIGA-AUD-005 | evitado (com teste) |

## Baixos (8)

| Código | Achado (gravidade) | Como o sistema novo evita | Evidência | Situação |
|---|---|---|---|---|
| B01 | Log da pasta mostra nome de arquivo sem escape (Baixo, B01) | Nenhum HTML montado com dado (C01) | SIGA-AUD-001 | evitado (com teste) |
| B02 | `window.open` sem `noopener` (Baixo, B08) | Nenhuma janela nova (`window.open`, `_blank`) | SIGA-AUD-004 | evitado (com teste) |
| B03 | Metadados do SharePoint no HTML distribuído (Baixo, C05) | As páginas são escritas no projeto, sem metadados de Office, SharePoint ou OneDrive; o PDF leva só o título do próprio cliente | SIGA-AUD-007; `docs/auditoria/e7.md` C05 | evitado (com teste) |
| B04 | jsPDF 2.5.1 desatualizado (Baixo, B06) | PDF no servidor (pdfkit), com versão exata e `npm audit` no CI | `scripts/audit-check.js`; `tests/unit/esec1-security.test.js` E-SEC1-TC-005 | evitado (com teste) |
| B05 | CSV do Cloro sem neutralizar fórmulas (Baixo, B03) | O CSV das listas põe apóstrofo no texto que começa com `=`, `+`, `-` ou `@` | `tests/unit/csv-formulas.test.js` CSV-TC-001, 003 | evitado (com teste) |
| B06 | Funções com até 266 linhas (Baixo, G03) | Nenhuma passa de 266 linhas próprias, mas cinco passam de 150 (`calculateG3` com 247) | DA-68; `docs/auditoria/e7.md` G03 | em aberto (DA-68) |
| B07 | Tela OPS legada oculta, mas ainda executa e grava semente (Baixo, G04) | Não há módulo legado: cada tela está na lista de rotas e no menu por permissão; a semente só roda pelo comando de desenvolvimento | `src/web/js/routes.js`; `scripts/dev-seed.js`; lint `no-unused-vars` | evitado (por desenho, sem teste) |
| B08 | 655 `onclick` inline e exceções financeiras via `prompt()` (Baixo, G05) | Nenhum evento inline e nenhum `alert`/`confirm`/`prompt`: diálogos próprios, com motivo obrigatório | SIGA-AUD-002 | evitado (com teste) |

## Resumo

| Situação | Quantos | Quais |
|---|---|---|
| evitado (com teste) | 34 | C01–C06; A01, A03, A04, A05, A07–A11; M01–M04, M06, M08–M15; B01–B05, B08 |
| evitado (por desenho, sem teste) | 3 | A06, M07, B07 |
| não se aplica | 1 | A02 (o sistema não lê planilhas) |
| em aberto | 3 | A12 (DA-67, com DA-37/N2), M05 (DA-66), B06 (DA-68) |
| **Total** | **41** | 6 Críticos, 12 Altos, 15 Médios e 8 Baixos, como no relatório |

**Os 6 Críticos estão evitados, todos com teste.** Os três em aberto são um Alto de organização (A12), um Médio de LGPD (M05,
que depende da regra de guarda de dados pessoais) e um Baixo de código (B06).

## v39.45

**Referência atualizada em 16/11/2026 (DA-02):** o SIGA de referência passa a ser a **v39.45**, congelada pelo Pedro em
15/11/2026. A cópia fica fora do Git: `docs/referencia/SIGA_v39.45.html`, SHA-256 `08017acc…e329cd`. Os 41 achados acima
são do relatório da v39.30, e a contagem deles não muda.

**O que mudou de v39.30 para v39.45:**
- **Gerador, lixo, G1/G2, ABL/rateios e sinaleiros:** nenhuma mudança nos cálculos.
- **G3:** só três mudanças:

| # | Mudança no G3 | Efeito no Pulso |
|---|---|---|
| a | Patch forçado com os custos e a RS de out/2026 (`G3RS_FORCAR = { '2026-10': 'v39.42' }`) | Nenhum no cálculo, que continua o da v39.30 (oráculo). Os números de out/2026 no SIGA vêm desse patch, e não de um cálculo novo: **out/2026 do G3 é caso de conferência pendente** (abaixo) |
| b | Card e relatório de importação da planilha G3 | O Pulso não importa planilha (A02, "não se aplica"). Fica como candidata na Fase 2 (`docs/planos/fase2-facilities.md`). Se entrar, **o A02 deixa de ser "não se aplica"** e precisa de tratamento e teste |
| c | Rótulos "cat — descrição" no Excel | Só apresentação; nenhum efeito no valor. Ajustar o Excel interno do Pulso, se for o caso, é pedido à parte |

**Caso de conferência pendente:**

| Caso | Situação | Aguarda |
|---|---|---|
| G3 out/2026: comparar o resultado do Pulso com os custos e a RS forçados na v39.45 | **pendente** | a planilha do Pedro |

Quando a planilha chegar, os dados reais ficam só na homologação. No repositório entram, no máximo, o resultado da
conferência e um caso com códigos `CLI-xx` (DA-35).
