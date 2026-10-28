# Estado da arquitetura

**Última entrega aprovada:** E0 (base técnica + oráculo do SIGA), tag `checkpoint/e0-approved` (28/10/2026).

## Definido
- **Padrão TI Serbom** (Trilha seção 2.1; ADR 0001): Node 24, Express 5, Prisma 6, MySQL 8.4 em Docker, front em JavaScript puro.
- **Camadas:**
  - `src/server/core`: regra pura, sem I/O, verificada por teste de arquitetura;
  - `adapters/`: Prisma e memória (e, a partir da E2/E6, PDF e Excel);
  - `http/`: rotas Express.
- **Login próprio** com cookie `__Host-` e sessão revalidada no banco a cada requisição.
- **Perfis como dados:** ADMIN, OPERADOR, APROVADOR, FINANCEIRO, DIRETORIA. Matriz perfil × módulo × ação, conferida no servidor em toda rota.
- **Trilha append-only** por trigger, na mesma transação da alteração.
- **Fila de aprovação** (ADR 0003): quem pede não aprova.
- **Oráculo do SIGA v39.30** (ADR 0002): reproduz o PMBOK CT06/CT07.
- **Pacote de homologação:**
  - imagem por digest, sem root;
  - só HTTPS 8543 exposto;
  - segredos gerados no servidor;
  - cópia de segurança diária AES-256 com teste de restauração.

## Decidido pelo Bruno em 28/10/2026
- **ADR 0004 / DA-39:** senha provisória gerada por outro administrador, sem e-mail (com a proteção A1).
- **DA-40:** exceção do `npm audit` (body-parser) até 05/11, atualizar junto com o PeopleFlow.
- **Repositório remoto:** pedido à TI. Até lá, `npm run repo:copia` (git bundle completo, README).

## Ainda não existe
Ver `docs/plano.md`, seção 6:
- clientes, parâmetros com vigência e competência (E1);
- cálculos (E2–E5);
- PDF, Excel e painel de conferência (E6);
- guia de instalação da TI (E7).
