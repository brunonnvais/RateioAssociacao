# Fluxo de desenvolvimento

Mesmo fluxo do PeopleFlow, adaptado ao Pulso (prompt do projeto, seção 6).

## Por entrega (E0 a E7)
1. **Branch:** `feature/eN-<nome>` a partir da `main`. O primeiro commit é o plano da entrega, em `docs/planos/eN-*.md`.
2. **Regras:** só do plano aprovado e das decisões. Lacuna vira pergunta em `docs/decisoes-em-aberto.md`, nunca regra inventada.
3. **Código e testes juntos.** Cálculo novo é comparado ao oráculo do SIGA (`tests/oraculo/`) e aos valores do PMBOK. Se algum valor de aceite não bater, **parar e mostrar a diferença ao Bruno antes de ajustar**.
4. **Portão:** `npm run ci` verde (lint, formatação, segredos, unitários + oráculo, integração com MySQL real, E2E e audit).
5. **Revisão independente:** outro agente, que não escreveu o código. Os achados são corrigidos ou justificados.
6. **Auditoria:** Trilha de Validação TI Serbom, blocos A a K, sobre o código novo, com o resultado em `docs/auditoria/eN.md`.
7. **Aprovação:** explícita do Bruno. Depois, merge na `main` e tag `checkpoint/eN-approved`.

## Git
- Commits pequenos e compiláveis, com autor `tilicencas.serbom@gmail.com`.
- Nunca reescrever histórico compartilhado. Nenhum segredo nem dado real.
- `docs/referencia/` fica fora do Git (DA-36).
- Comandos documentados em PowerShell.

## QA
- Roteiro no navegador com usuários fictícios, também em largura de celular (390 px).
- Falha intermitente é defeito até prova em contrário.

### O que o `npm run ci` roda (E9, revisão técnica de 07/11/2026, 3.13)
- `npm run test:cobertura`: os testes rápidos (unitários, oráculo e aceite) com **medição de cobertura** de `src/` pelo próprio
  `node --test`. Pisos: linhas 95%, ramos 85%, funções 92% (em 16/11/2026: 96,85%, 88,16% e 94,01%); abaixo disso o CI falha.
  `npm run test:unit` continua existindo, sem a medição, para rodar rápido.
- `npm run test:integration`: MySQL real, inclusive a **concorrência** (`e9-concorrencia.test.js`: dois "Calcular" juntos; aprovar
  o fechamento × gravar entrada) e o **drift** (`e9-drift-schema.test.js`: `prisma migrate diff` entre as migrations aplicadas e o
  `prisma/schema.prisma` precisa sair 0).
  **No máximo 4 arquivos de integração ao mesmo tempo** (`--test-concurrency=4`; Bruno, 17/11/2026): cada arquivo roda o seu
  `prisma migrate deploy`. Com o padrão do Node, até 15 de uma vez numa estação com cerca de 1 GB livre, eles morriam com
  "JavaScript heap out of memory" (E9.0.1). Se ainda faltar memória, baixar para 2.
- **E2E com 1 worker, sempre** (`workers: 1` e `fullyParallel: false` no `playwright.config.js`, desde a E0; conferido a pedido do
  Bruno em 18/11/2026, sem mudança). As três falhas do E2E de 18/11 (ci da E9.1) foram com esse 1 worker: a estação estava a 98%
  de memória (0,3 GB livres). O navegador recusou requisições (`net::ERR_INSUFFICIENT_RESOURCES`) e o `scrypt` do login, sem
  memória, foi tratado como "senha inválida". Antes do `ci`, conferir a memória livre (`Get-CimInstance Win32_OperatingSystem`,
  `FreePhysicalMemory`) e fechar o que não for preciso; com o servidor de dev parado, sobra um pouco mais.
- `npm run test:e2e`: Playwright com o **Edge instalado** (canal `msedge`, padrão). Numa máquina sem o Edge (ex.: um runner Linux de
  CI), use o Chromium do Playwright:

  ```powershell
  npx playwright install chromium
  $env:PULSO_E2E_CHANNEL = 'chromium'; npm run test:e2e
  ```

  O servidor do E2E sobe pelo invólucro `tests/e2e/servidor-e2e.js`, que grava em `logs/e2e/` (fora do Git) como ele terminou.

### Testes instáveis a acompanhar
Toda falha intermitente entra aqui, com a data e a entrega. **Se a mesma falha voltar em outra entrega, investigar a causa**
antes de seguir (não basta rodar de novo).

| Desde | Teste | Falha | Situação |
|---|---|---|---|
| 09/11/2026 (E8.3) | `tests/unit/http-auth.test.js` | Na 1ª rodada do `npm run ci`, o arquivo falhou ao carregar um módulo: `Error: UNKNOWN: unknown error, lstat 'C:\'` (no `realpathSync` do carregador de módulos do Node, no Windows). Sozinho, 12 de 12; a 2ª rodada inteira passou. A E8.3 não toca nesse arquivo | Acompanhar (1 ocorrência). Suspeitas a conferir se voltar: antivírus ou OneDrive segurando o disco durante o teste, ou o Node 24 no Windows |
