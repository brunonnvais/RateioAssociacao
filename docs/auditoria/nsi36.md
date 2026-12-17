# Trilha de Validação TI Serbom (v1.1) — NSI-36, base do módulo PROJETOS (GEP)

**Escopo:** a branch `feature/nsi36-projetos-gep`, sobre a `main` com a `checkpoint/servidor-lustoza-approved` (que contém
a `3ac9bde`, no ar no CT105). Plano em `docs/planos/nsi36-projetos-gep.md`. Sem regra do SIGA: só nome, descrição e
situação; o resto aguarda o Pedro.

Data: 17/12/2026. Auditor: Claude Code, autor do código. **Merge e preparo da publicação por ordem do Bruno em
17/12/2026; a instalação no CT105 aguarda o "pode publicar" dele.** Trilha curta.

## 1. Parecer
**Aprovada para merge**, com as condições cumpridas:
1. `npm run ci` completo, num comando só, verde sobre o código final (seção 4);
2. revisão independente sem Crítico nem Alto, e revisão do harness com os três achados corrigidos (seção 3).

## 2. Blocos A a K
| Bloco | Situação | Evidência |
|---|---|---|
| A. Integridade e rastreabilidade | ✅ | Plano no 1º commit, commits na branch, merge `--no-ff`, tag e `CHANGELOG.md` |
| B. Segurança | ✅ | As 7 rotas `/api/projetos*` exigem a permissão antes de ler o corpo; o núcleo confere de novo. Sem permissão, um id inexistente também dá 403 (não revela se existe). DOM com `el()`, sem `innerHTML` |
| C. Dados pessoais | ✅ | Nada novo; testes só com dados fictícios |
| D. Acesso e auditoria | ✅ | Módulo `projetos` (ver, criar, editar) no catálogo; **nenhum perfil oficial recebe** (`seed.js` sem mudança). Trilha na mesma transação (NSI36-06). Histórico: quem edita o módulo ou tem "Auditoria × ver" |
| E. Persistência e continuidade | ✅ | Tabela nova `projetos`; concorrência pela versão (`updateMany where {id, versao}`) |
| F. Cálculos | ✅ | Nenhum cálculo muda (revisão independente, item 1) |
| G. Qualidade | ✅ | NSI36-01 a 06 (unidade), NSI36-IT-01/02 (MySQL, composição real), NSI36-E2E-01/02 (Edge); contagens do catálogo ajustadas (23 módulos, 46 caixas) |
| H. Operação | ✅ | Aviso "Módulo em construção" nas três telas; guias sem mudança (o módulo não tem perfil oficial) |
| I. Documentação | ✅ | Plano, esta Trilha, `CHANGELOG.md`, `estado-da-arquitetura.md`, `fase2-facilities.md`, `perguntas-pedro.md` (15 a 23) |
| J. Migração | ✅ | `20261216120000_nsi36_projetos` só cria a tabela; DA-50 sobre base preenchida, que agora tem um projeto criado, arquivado e reativado (`popular-base.js`) |
| K. Padrão TI Serbom | ⚠️ | K12 continua (DA-37) |

## 3. Revisões
**Independente (outro agente, só leitura), 17/12:** nada do rateio mudou (nenhum arquivo de G3, G1+G2, ABL, gerador,
lixo, demonstrativos, parâmetros, competências, ajustes ou aprovações; migration e `schema.prisma` só acrescentam; seed e
oráculo intactos) e o módulo fica invisível sem a permissão (menu `hidden` + `data-permission`, API 403, telas negadas
sem dado). **Nenhum Crítico nem Alto.** Duas observações baixas: o histórico de quem só vê (tratada abaixo, H2) e a lista
sem paginação (aceita: volume pequeno; paginar quando o módulo crescer).

**Harness (`/code-review high`), 17/12:**

| # | Achado | Tratamento |
|---|---|---|
| H1 | A base preenchida do DA-50 não tinha projeto: a próxima migration falharia o teste | **Corrigido:** `popular-base.js` cria, arquiva e reativa um projeto, com a permissão dada pela fila (outro ADMIN aprova) |
| H2 | Quem só tem "ver" recebia 403 no histórico do projeto | **Corrigido na tela:** o histórico só aparece para quem o servidor deixa ler (editar o módulo ou "Auditoria × ver"), como nos cadastros |
| H3 | A lista podia mostrar a resposta de uma busca anterior | **Corrigido:** só a última requisição troca a lista; "Novo projeto" some se a lista falha |

## 4. Portão
`npm run ci` sobre o código final, 17/12/2026, num comando só: lint, formato, segredos, unidade **572/572** (com
cobertura), integração **79/79** (DA-50 da `20261216120000_nsi36_projetos` incluído), E2E **72/72** e `npm audit` ok. Uma
rodada anterior teve 2 E2E de rateio (`e1-cadastros` competência ABL, `e5-gerador-lixo` lixo) estourando o tempo; isolados
passaram 5 de 5, eles rodam antes dos E2E do módulo novo e não tocam em nada dele; a rodada seguinte, completa, passou.

## 5. Publicação no CT105
"Pode publicar" do Bruno em 17/12/2026. No ar às 09:48 (`checkpoint-nsi36-base-approved`), com cópia antes conferida,
ninguém usando, uma migração e os dados antigos idênticos tabela a tabela. Registro completo em
`docs/auditoria/servidor-lustoza.md`, seção 4.
