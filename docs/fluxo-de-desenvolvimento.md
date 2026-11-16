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

### Testes instáveis a acompanhar
Toda falha intermitente entra aqui, com a data e a entrega. **Se a mesma falha voltar em outra entrega, investigar a causa**
antes de seguir (não basta rodar de novo).

| Desde | Teste | Falha | Situação |
|---|---|---|---|
| 09/11/2026 (E8.3) | `tests/unit/http-auth.test.js` | Na 1ª rodada do `npm run ci`, o arquivo falhou ao carregar um módulo: `Error: UNKNOWN: unknown error, lstat 'C:\'` (no `realpathSync` do carregador de módulos do Node, no Windows). Sozinho, 12 de 12; a 2ª rodada inteira passou. A E8.3 não toca nesse arquivo | Acompanhar (1 ocorrência). Suspeitas a conferir se voltar: antivírus ou OneDrive segurando o disco durante o teste, ou o Node 24 no Windows |
| 16/11/2026 (E9) | `tests/e2e/b5-usuarios.spec.js`, teste 4 (inativar derruba a sessão) | `page.goto: net::ERR_ABORTED at /login` no `signIn` da pessoa inativada. Trace: ao clicar em "Aprovações", `/api/aprovacoes/decidir` e `/api/usuarios/me` voltam 401; o 1º leva a tela a `/login` (`replaceState`), o teste segue e o `goto('/login')` é abortado pelo `location.reload()` do outro 401 (`api.js`, `handleSessionSignal`). O servidor não caiu (registro do invólucro do E2E com encerramento normal). Corrida entre dois tratamentos de 401 no front, não do servidor | Corrigido em 16/11/2026 (E9, aprovado pelo Bruno): tratador único de "sessão acabou" no front, para o login sem recarregar (teste E9-SESSAO-001). **Sai desta lista depois de 5 rodadas verdes seguidas do E2E** |
