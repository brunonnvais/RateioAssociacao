# Changelog do Pulso

Cada versão publicada na homologação (CT105, pulso.gruposerbom.com.br), da mais nova para a mais antiga. A versão é a tag
que o `enviar.ps1` instala e que aparece na faixa da homologação e no `/api/ambiente`.

## checkpoint/nsi36-base-approved — 17/12/2026 (no ar às 09:48)

**NSI-36 (SIGA v39.48): base do módulo PROJETOS (GEP).** Merge da `feature/nsi36-projetos-gep` por ordem do Bruno.

- Novo item **Projetos** no menu, visível só para quem tem "Projetos (GEP) × Ver". **Nenhum perfil recebe a permissão
  sozinho**: o administrador libera na tela de perfis (pedido e aprovação).
- Telas: lista (ativos, arquivados ou todos, busca pelo nome), novo projeto e o projeto (alterar, arquivar e reativar
  com justificativa de 10 a 500 caracteres, histórico). Cada projeto tem nome, descrição e situação; nada é apagado.
- Toda gravação vai para a trilha na mesma transação; quem grava por cima da alteração de outra pessoa é avisado.
- Banco: uma tabela nova (`projetos`); a migração só acrescenta (DA-50, com teste sobre base preenchida).
- **Nada dos rateios mudou** (revisão independente de 17/12).
- O restante do módulo (etapas, prazos, avanço, aprovações, relatórios, anexos, migração do SIGA) aguarda o Pedro
  (`docs/perguntas-pedro.md`, perguntas 12 e 15 a 23).

## 3ac9bde — 15/12/2026

Teste do Pedro de 12/12 e SIGA v39.46 a v39.51 (NSI-28, NSI-231, NSI-34, NSI-35, NSI-37, NSI-38), com os scripts do CT105
corrigidos (A1, M1). Aceite do Bruno em 15/12 (`checkpoint/servidor-lustoza-approved`).

## checkpoint/e9.5-approved — 08/12/2026

Primeira subida no CT105, com a mudança dos dados da 8543.
