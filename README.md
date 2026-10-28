# Rateio da Associação

Rateios do Centro Logístico VSA Anhanguera (Grupo Serbom): Energia G3, Energia G1+G2, área ABL, gerador G3 e lixo orgânico,
com demonstrativos por cliente. Substitui a parte de rateios do SIGA, no padrão técnico da TI (o mesmo do PeopleFlow).

- Plano aprovado e entregas: `docs/plano.md` · decisões: `docs/decisoes-em-aberto.md`
- Guia para agentes e regras: `CLAUDE.md`

## Requisitos locais
- Node.js 24 e npm
- Docker (MySQL 8.4)
- Microsoft Edge (testes E2E)

## Primeiros passos (PowerShell)
```powershell
Copy-Item .env.example .env       # preencha as senhas no .env (nunca versionar)
npm install
npm run db:up                     # MySQL em 127.0.0.1:3320; aguarde "healthy" em: docker compose ps
npm run db:migrate                # migrations do Prisma no banco de desenvolvimento
npm run db:seed:dev               # perfis oficiais + usuários fictícios (admin, admin2, operador, aprovador, financeiro, diretoria .ficticio)
npm run dev                       # http://127.0.0.1:5190 com recarga automática (senha: RA_DEV_USERS_PASSWORD do .env)
npm run ci                        # lint, formatação, segredos, testes rápidos + oráculo, MySQL, E2E e auditoria
```

## Cópia do repositório (enquanto não há remoto corporativo)
Enquanto a TI não cria o repositório remoto (Trilha K12), o histórico do Git é copiado como arquivo:

```powershell
# no .env: RA_COPIA_REPOSITORIO_DESTINO=<pasta fora do repositório, ex.: OneDrive corporativo ou pasta de rede da TI>
npm run repo:copia                # gera rateio-associacao-AAAAMMDD-HHMM.bundle (todas as branches e tags) e confere o arquivo
git clone <arquivo.bundle> RateioAssociacao   # restaurar numa máquina nova
```

O bundle leva só o que está no Git: alterações sem commit, o `.env` e `docs/referencia/` não entram. Rode depois de cada
merge na `main` (a tag `checkpoint/*` vai junto).
