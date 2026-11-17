# Cronograma: da homologação local à produção

**Decisão:** Bruno, 17/11/2026, no mesmo modelo do PeopleFlow. **Não há entrega de pacote à TI em 18/11/2026**: ela foi
cancelada nesta data.

## O caminho
1. **Homologação local, na estação do Bruno**, em `https://10.100.2.52:8543` (roteiro de subida, seção 12).
   - Cada entrega aprovada atualiza esse ambiente pelo passo 9, com cópia e restauração testadas antes.
   - Hoje está na `checkpoint/e9.0.2-approved`, instalada em 17/11/2026.
2. **Testes e aprovação do Pedro.** O Pedro é quem testa tudo, pela rede, a partir da máquina dele.
   - O que testar: `docs/homologacao/roteiro-teste-dados-reais.md`.
   - Como chegar ao sistema: o checklist de acesso pela rede, na seção 0.2 do mesmo roteiro.
3. **Pedido de servidor à TI**, só **depois da aprovação do Pedro**, com os requisitos da seção 13 do roteiro de subida:
   - servidor dedicado;
   - 16 GB de RAM no total, com pelo menos 8 GB livres para o Pulso;
   - certificado da empresa.
4. **O Henrique (TI) publica o pacote aprovado** no servidor, pelos passos 1 a 8 do roteiro de subida.
   - O pacote é o da última tag aprovada, montado e testado pelo `npm run pacote:testar`.
   - A produção sobe num banco **novo**; o primeiro mês real é jan/2027 (DA-65, a confirmar se é a competência 01/2027).

## Pendências antes da produção
- **Aprovador único (risco anotado pelo Bruno em 17/11/2026):** na homologação, só o Jhony tem o perfil APROVADOR. Se ele
  estiver ausente, nenhum fechamento de mês, emissão de demonstrativo, cadastro ou mudança de parâmetro é aprovado. Antes da
  produção, definir pelo menos um segundo aprovador (fora de quem lança, DA-41) ou aceitar o risco formalmente.

## O que mudou em relação ao plano anterior
- Saiu: "pacote do TI de 18/11", a entrega da `checkpoint-e9-approved`, depois da `checkpoint-e9.0.2-approved`, com o texto
  de e-mail.
- A seção 13 do roteiro de subida passa a se chamar "Requisitos para o pedido de servidor (após a aprovação do Pedro)".
- O servidor da homologação deixa de estar "em compras" (pré-requisito N2). A homologação fica na estação até a aprovação do
  Pedro.
