# Fluxo de desenvolvimento

Mesmo fluxo do PeopleFlow, adaptado ao Rateio (prompt do projeto, seção 6).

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
