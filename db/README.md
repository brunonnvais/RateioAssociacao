# Banco de dados (MySQL + Prisma)

- **MySQL está definido** (v2.1, P1/D30). Versão local: 8.4 em Docker (`docker-compose.yml`, porta 3310, fuso UTC).
- **Acesso a dados e migrations: Prisma** (padrão da casa; versão 6.19.1, a mesma do ImobGest). A casa usa SQL Server; o PeopleFlow usa MySQL (DV-R13).
- Schema: `prisma/schema.prisma`. Migrations: `prisma/migrations/` (SQL gerado pelo Prisma e revisado; triggers escritos à mão).
- A URL de conexão **nunca** fica no Git nem no `.env` como `DATABASE_URL`: é montada da configuração validada (`RA_ENV` + `RA_DB_*`), que aplica a trava de banco (teste nunca usa Development).
- `init/01-databases.sh`: cria `peopleflow_dev` e `peopleflow_test` com usuários separados (o usuário de teste não enxerga o banco de desenvolvimento e cria bancos descartáveis `pf_test_*`).

## Proteções no próprio banco (triggers da migration)
- `audit_entries`: **append-only** — UPDATE e DELETE recusados, inclusive por SQL direto (F37).
- `profiles.system_key`: **imutável** depois de gravada (F35, identidade técnica dos perfis oficiais).
- Texto comparado **exatamente** (`utf8mb4_0900_bin`): maiúsculas, acentos e espaço no fim contam nas chaves, como nos repositórios em memória.

**Limite dos triggers:** eles barram UPDATE e DELETE, mas **não** `TRUNCATE`, `DROP TABLE`, `DROP TRIGGER` nem `ALTER`. Quem tem esses direitos consegue apagar a trilha. Por isso a proteção completa exige **usuários separados**:
- **migrations:** usuário com direito de DDL (e de criar trigger), usado só pelo `db:migrate`;
- **aplicação:** só `SELECT`/`INSERT`/`UPDATE`/`DELETE` nas tabelas de negócio, só `SELECT`/`INSERT` em `audit_entries`, sem `DROP`, `ALTER`, `TRIGGER` (TRUNCATE exige `DROP`).

Hoje o ambiente local usa um único usuário com `ALL` por banco (desenvolvimento e teste). Usuários e direitos de homologação/produção: **[PENDENTE — PADRÃO DA CASA]**.

**Requisito de implantação:** com o binlog ligado, criar trigger exige `SUPER` ou `log_bin_trust_function_creators=1`. No ambiente local o `docker-compose.yml` liga a opção. Em homologação/produção, quem administra o banco aplica as migrations com o usuário de migrations, ou liga a opção.

**Colunas JSON:** o MySQL não preserva a ordem das chaves nem números além da precisão de ponto flutuante. Valores monetários de precisão alta devem ser gravados como texto decimal; a apresentação da auditoria não deve depender da ordem das chaves.

## Comandos (PowerShell)
```powershell
Copy-Item .env.example .env      # preencha as senhas no .env (nunca versionado)
npm run db:up
docker compose ps                # aguarde "healthy"
npm run db:migrate               # prisma migrate deploy no banco do RA_ENV configurado
npm run db:migrate -- status     # situação das migrations
npm run db:generate              # prisma generate (cliente)
```
Nova migration (desenvolvimento): editar `prisma/schema.prisma`, gerar o SQL com
`npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`
(com `DATABASE_URL` do banco de desenvolvimento só no terminal), revisar e salvar em `prisma/migrations/<data>_<nome>/migration.sql`.

Para recriar do zero (apaga os dados locais): `docker compose down -v; npm run db:up; npm run db:migrate`.
