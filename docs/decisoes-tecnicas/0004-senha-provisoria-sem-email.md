# ADR 0004 — Senha provisória gerada por outro administrador, sem e-mail (DA-39)

**Situação:** PROPOSTA adotada na E0, aguardando o Bruno.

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

## Riscos aceitos (para o Bruno avaliar)
- **Risco:** quem gera vê a senha provisória.
- **Mitigação:** validade de 24 h, troca obrigatória, registro na trilha e proibição de gerar para si mesmo.
- **Alternativa:** quando houver o serviço de e-mail da TI, voltar ao envio por e-mail como no PeopleFlow.
