# E7 — Pacote de homologação para o TI

Base: `main` em `283d2b0` (E6 aprovada, tag `checkpoint/e6-approved`). Branch `feature/e7-homologacao`.
Plano geral: `docs/plano.md`, seção 6. A E7 está pronta quando **o pacote sobe numa máquina limpa e os roteiros passam**.
Modelo: o pacote e os roteiros do PeopleFlow (`C:\Projetos\PeopleFlow-v21\docs\homologacao\`, só leitura), adaptados.

## O que já existe (E0) e o que falta
- **Já existe:**
  - `scripts/montar-pacote-ti.js` monta `dist/Rateio-homologacao/` a partir da tag aprovada (`git archive`), com:
    - as imagens salvas (o app e o MySQL 8.4.11 fixado por digest);
    - o compose, com só a porta **8543** (HTTPS) visível;
    - os segredos gerados no próprio servidor;
    - a cópia de segurança cifrada diária, com o teste de restauração;
    - o comando dos dois primeiros administradores.
  - `Dockerfile`: Node 24 por digest, sem root, só dependências de produção.
- **Falta:**
  - provar que o pacote **sobe do zero** com o código de hoje (E1 a E6: PDF, Excel, logo, migrations novas);
  - o **guia de instalação do TI**: o montador já procura `docs/homologacao/Guia-de-instalacao-Rateio-TI.docx`, que não existe;
  - o roteiro de subida, o roteiro de teste com dados reais e o guia do operador;
  - o **teste de migração sobre base preenchida**, obrigatório a partir da E7 (DA-50);
  - a Trilha A–K do sistema inteiro.

## Blocos (um commit por bloco, `npm run ci` verde em cada um, relatório ao Bruno no fim de cada bloco)

### 1. Pacote de instalação e prova de subida do zero
- **Revisar o pacote** para o código de hoje:
  - o logo dos documentos (DA-60) sai de dentro da imagem (`src/server/assets`). O compose deixa trocá-lo por um arquivo do
    TI: pasta `logo/`, opcional, com `RA_LOGO_DOCUMENTOS`;
  - conferir que pdfkit e SheetJS entram como dependências de produção;
  - conferir que a versão gravada na imagem é a tag aprovada;
  - `.env.homolog.exemplo` só com nomes e valores padrão: nenhum segredo.
- **`npm run pacote:testar`** (novo, `scripts/testar-pacote-ti.js`): a "máquina limpa" simulada.
  - Carrega as imagens **só dos arquivos do pacote**.
  - Sobe o compose num projeto isolado (`ra-pacote-teste`), com volumes vazios e porta própria.
  - Confere:
    - o HTTPS responde;
    - `/api/usuarios/me` dá 401 sem login;
    - `/api/ambiente` diz homologação;
    - as migrations são aplicadas;
    - o comando dos primeiros administradores funciona;
    - a cópia de segurança e o **teste de restauração** funcionam.
  - No fim, apaga tudo o que criou (containers, volumes e rede do projeto de teste).
  - **Não toca em nenhum outro container**: os do PeopleFlow e os do Cadence seguem como estão.
  - A máquina limpa de verdade é a do TI: o roteiro do bloco 2 é o que ele segue.
- **Teste de migração sobre base preenchida** (DA-50), em `tests/integration/`:
  - cria um banco `ra_test_*` e aplica as migrations **até a anterior a cada migration da E4 em diante**;
  - preenche com dados de todos os rateios (fixtures de aceite, só `CLI-xx`);
  - aplica a migration seguinte e confere que **nenhum dado se perdeu**: contagens e somas de centavos iguais, chaves estrangeiras
    válidas;
  - fica como modelo para toda migration nova.
- **DA-40 (05/11/2026):** conferir se o body-parser 2.4.0 já pode entrar. Se puder, atualizar aqui e avisar o Bruno para o
  PeopleFlow. O qs 6.16.2 só em 10/11.

### 2. Roteiro de subida numa máquina limpa e guia de instalação do TI
- `docs/homologacao/roteiro-de-subida.md`:
  - **o que o TI entrega**: máquina, nome e IP fixos, certificado, firewall só na 8543, pasta da cópia, quem administra;
  - os passos com o pacote: carregar as imagens, preencher o `.env`, subir, conferir;
  - a guarda da chave da cópia, fora da máquina;
  - os dois primeiros administradores (quem pede não aprova);
  - a cópia de segurança com a restauração testada **antes de qualquer dado real**;
  - como atualizar para uma versão nova sem perder dados (DA-50).
- `docs/homologacao/Guia-de-instalacao-Rateio-TI.docx`: o mesmo, para o TI, no formato do PeopleFlow (o montador já o
  coloca no pacote).
- **Prova:** seguir o roteiro, passo a passo, no ambiente isolado do bloco 1. O que não funcionar, corrijo antes do relatório.

### 3. Roteiro de teste com dados reais (só em homologação)
- `docs/homologacao/roteiro-teste-dados-reais.md`. Regras do primeiro dia:
  - dado real **só** na homologação, depois da cópia com restauração testada;
  - nenhum usuário fictício nem senha de desenvolvimento;
  - nomes reais **nunca** no repositório, só no cadastro dentro da homologação.
- **Preparação**, com dados que vêm do negócio:
  - usuários reais e perfis (**DA-33**);
  - cadastro real dos clientes, com os aliases (**DA-30**);
  - parâmetros e cadastros dos rateios com vigência;
  - dados do emissor (**DA-61**).
- **Teste**: um mês de referência com o SIGA lado a lado, com resultado esperado por rateio.
  - **Proposta: set/2026**, com o CT06/CT07 do PMBOK e o G3 de CLI-01 em R$ 366.965,18.
  - Passo a passo: entradas, cálculo, painel, fechamento pela fila, emissão, conferência do PDF de cada cliente (nenhum nome
    de outro cliente), Excel interno, reabertura com reemissão (DA-62) e permissões por perfil.
- Planilha de resultado (esperado × obtido) para o testador preencher.

### 4. Guia do operador, em linguagem simples
- `docs/homologacao/guia-do-operador.md` e `.docx`, para quem usa o sistema todo mês, sem termos técnicos:
  - entrar e trocar a senha;
  - a rotina do mês: abrir a competência, lançar as entradas de cada rateio, calcular, ler o painel, enviar para conferência,
    pedir o fechamento, emitir os demonstrativos, baixar o Excel;
  - corrigir depois de fechado: reabrir, recalcular e reemitir;
  - parâmetros e cadastros com vigência;
  - o que cada perfil faz;
  - mensagens comuns e o que fazer;
  - glossário: competência, vigência, fila de aprovação, foto do fechamento.

### 5. Trilha A–K completa, revisão independente e relatório
- `docs/auditoria/e7.md`: a Trilha de Validação TI Serbom A–K sobre o **sistema inteiro** (E0 a E7), com as verificações
  automáticas, as ressalvas que ficam e o que depende do TI e do negócio.
- Revisão independente (outro agente) do pacote, dos roteiros e do guia.
- `docs/estado-da-arquitetura.md` atualizado.
- Pronto quando: o pacote sobe do zero no ambiente isolado; o roteiro de subida foi seguido do início ao fim; o roteiro de
  teste com dados reais e o guia do operador foram revistos pelo Bruno.

## Decisões e entradas que vêm de fora (não bloqueiam montar o pacote; bloqueiam rodar o teste com dados reais)
| Item | Quem | Para quê |
|---|---|---|
| **DA-33** usuários reais e perfis | Bruno / gestor da área | Cadastro dos usuários na homologação |
| **DA-30** cadastro inicial dos clientes (nomes, razão social, CNPJ, grupo, aliases) | Facilities / Financeiro | Cadastro dos clientes na homologação |
| **DA-61** dados do emissor (razão social, CNPJ, endereço, contato) | Tadeu | Orçamento do ABL |
| **DA-60** logo definitivo | Tadeu | Cabeçalho dos PDFs (trocável sem nova versão) |
| **DA-62** cliente que saiu do mês; **DA-63** PDF do lixo | negócio | Ficam como estão até a decisão |
| O que o TI entrega (máquina, nome, certificado, firewall, pasta da cópia) | TI | Subir a homologação |

## Perguntas ao Bruno (respondo com a proposta até lá)
1. **Formato dos guias.** O roteiro de subida e o roteiro de teste ficam em Markdown, como no PeopleFlow. O **guia de
   instalação do TI** e o **guia do operador** também saem em `.docx`. Proposta: sim, os dois em `.docx`, feitos a partir do
   Markdown.
2. **Cadastro inicial dos clientes (DA-30).** O sistema não tem carga em lote de clientes. Pela tela, cada cliente vira um
   pedido na fila. Proposta: cadastrar pela tela (são poucas dezenas). Se preferir, uma ferramenta de carga de um arquivo que
   fica só no servidor e passa pela fila, que seria uma entrega a mais, fora deste plano.
3. **Mês de referência do teste com dados reais.** Proposta: set/2026.
