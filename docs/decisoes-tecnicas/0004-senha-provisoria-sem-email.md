# ADR 0004 — Senha provisória gerada por outro administrador, sem e-mail (DA-39)

**Situação:** aceita (Bruno, 28/10/2026; DA-39), com a proteção A1 da revisão independente.

**Origem:** DA-29 (o sistema não envia e-mail nesta versão).

## Contexto
No PeopleFlow:
- o usuário aprovado recebe a senha provisória por e-mail;
- quem esquece a senha pede um link por e-mail.

Sem e-mail, a senha precisa chegar à pessoa de outro jeito.

## Decisão
- **Usuário recém-aprovado:** nasce sem senha e não consegue entrar.
- **Gerar senha provisória:** a ação é feita por um administrador que não seja a própria pessoa.
  - A senha aparece uma única vez, na tela de quem gerou, para ser entregue à pessoa pessoalmente ou por canal seguro.
  - Vale 24 h, e a troca é obrigatória no primeiro acesso.
  - A senha anterior deixa de valer e a sessão aberta cai.
- **Sem a fila:** é uma ação direta, porque é entrega de credencial a um acesso já aprovado (como o reenvio de acesso do PeopleFlow, U-1).
- **Trilha:** registra quem gerou, quando, para quem e a validade. Nunca a senha.
- **Esqueci a senha:** a pessoa pede ao administrador uma senha provisória nova.

## Proteção acrescentada pela revisão independente (A1)
Sem proteção, o fluxo permitia esta tomada de conta:
1. o administrador A gera a provisória do administrador B;
2. A entra como B e faz a troca obrigatória;
3. A, como B, aprova os próprios pedidos.

Agora o sistema guarda quem gerou a senha (`users.password_issued_by`). Esse usuário **nunca decide pedidos de quem gerou**, mesmo depois de trocar a senha.

## Riscos aceitos (para o Bruno avaliar)
- **Gerar provisória para tirar o acesso de alguém:** quem tem "Usuários × editar" pode fazer isso, e a pessoa fica sem entrar até receber outra senha. A ação fica na trilha.
- **Risco:** quem gera vê a senha provisória.
- **Mitigação:** validade de 24 h, troca obrigatória, registro na trilha e proibição de gerar para si mesmo.
- **Alternativa:** quando houver o serviço de e-mail da TI, voltar ao envio por e-mail como no PeopleFlow.
