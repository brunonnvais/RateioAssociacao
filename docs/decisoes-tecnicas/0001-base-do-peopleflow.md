# ADR 0001 — Base técnica copiada do PeopleFlow v21 e adaptada

**Situação:** aceita (E0, 28/10/2026).

**Origem:**
- Prompt do projeto, seção 1: "reaproveite a base técnica... copie e adapte; não referencie o PeopleFlow em tempo de execução".
- Trilha de Validação TI Serbom v1.1, seção 2.1.

## Decisão
Copiar do PeopleFlow v21 (`C:\Projetos\PeopleFlow-v21`, estado de 28/10/2026) e adaptar ao Pulso:
- **Stack:** Node 24, Express 5.2.1, Prisma 6.19.1, MySQL 8.4.11 em Docker (fixado por digest), ES modules. Front em JavaScript puro, com o DOM montado por `el()`.
- **Login próprio:**
  - senha com scrypt;
  - sessão em JWT no cookie `__Host-pulso_session` (HttpOnly, Secure, SameSite=Strict), 30 min deslizantes;
  - limite de tentativas por origem e por login;
  - troca de senha obrigatória na senha provisória e a cada 90 dias.
- **Permissões:** matriz perfil × módulo × ação guardada como dado; autorização conferida no servidor em toda rota.
- **Trilha:** tabela `audit_entries` append-only (trigger), gravada na mesma transação da alteração (`applyChange`).
- **Segurança HTTP:**
  - cabeçalhos: CSP `default-src 'self'`, nosniff, DENY, e HSTS fora do desenvolvimento;
  - sem CORS e com Origin conferido em toda escrita;
  - corpo compactado é recusado (415).
- **Proteções de operação:**
  - trava de banco por ambiente (`db-guard`);
  - logger com mascaramento;
  - varredura de segredos;
  - `npm audit` com exceções datadas.
- **Pacote de homologação:**
  - imagem fixada por digest, sem root, só o HTTPS 8543 exposto;
  - segredos gerados no próprio servidor;
  - cópia de segurança diária cifrada (AES-256), com teste de restauração.

As dependências foram instaladas a partir do lockfile do PeopleFlow, sem nenhuma versão nova. Todas já tinham passado pela regra das 2 semanas e pelo `npm audit` de lá.

## O que saiu
Nada disto existe no Pulso, então não foi copiado:
- colaboradores, centros de custo, eSocial, LGPD/embaralhamento;
- importador de colaboradores, emenda de feriados, cargos e salários;
- e-mail/SMTP e "esqueci a senha" por link;
- ferramentas de teste (`/api/dev/*`);
- matriz de aprovadores, procurações;
- redirecionamento de endereços antigos.

## Infra própria
Regra do Bruno: nunca reaproveitar recurso de outro projeto.

| Recurso | Valor |
|---|---|
| Container | `pulso-mysql` |
| Volume | `pulso-mysql-data` |
| MySQL | 127.0.0.1:3320 |
| App | 5190 |
| E2E | 5191 |
| HTTPS | 8543 |
| Bancos | `pulso_dev`, `pulso_test`, `pulso_test_*`, `pulso_homolog` |

Segredos e chave de backup também são próprios.
