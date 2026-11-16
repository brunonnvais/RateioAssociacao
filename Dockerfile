# Imagem do Pulso para a homologação (pacote do TI; base: PeopleFlow A11). Node 24 fixo por digest, só
# dependências de produção, usuário sem root. O openssl (fixo) é a biblioteca que o Prisma usa e gera o certificado
# autoassinado do proxy. Montada por scripts/montar-pacote-ti.js a partir da tag aprovada; o TI recebe a imagem pronta.
# E9 (revisão técnica de 07/11/2026, 2.6): 24.22.1 = correção de segurança do Node de 20/10/2026; construção da imagem de
# 28/10/2026 (as duas com mais de 2 semanas). A 24.22.3 (segurança, 10/11/2026) só pode entrar a partir de 24/11/2026.
FROM node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c

# Versões fixas: se o espelho do Debian trocar o pacote numa atualização de segurança, a montagem falha e o pino é atualizado
# por nós (o TI recebe a imagem pronta, não constrói). E9 (13/11/2026): openssl 3.0.22-1~deb12u1 saiu do espelho; entrou a
# atualização de segurança do Debian 3.0.22-1~deb12u2 (LTS, 21/10/2026, mais de 2 semanas).
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl=3.0.22-1~deb12u2 ca-certificates=20250419~deb12u2 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# CHECKPOINT_DISABLE: o Prisma não tenta falar com a internet ao migrar (o servidor do TI pode não ter saída)
ENV NODE_ENV=production CHECKPOINT_DISABLE=1

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev --no-audit --no-fund \
  && npx prisma generate --no-hints \
  && npm cache clean --force

COPY src ./src
COPY scripts/db-migrate.js ./scripts/db-migrate.js
# comando inicial dos dois primeiros administradores (nosso, não do TI)
COPY scripts/criar-primeiro-admin.js ./scripts/criar-primeiro-admin.js
COPY scripts/lib/bootstrap-users.js ./scripts/lib/bootstrap-users.js
COPY deploy/pacote-ti/imagem ./pacote

# Pastas que os volumes montam, já com o dono certo (o Docker copia o dono para um volume novo).
# Segredos separados por serviço (revisão da E7, M5): /segredos (todos), /segredos-app e /segredos-copia (só os de cada um).
RUN mkdir -p /segredos /segredos-app /segredos-copia /certificado-gerado \
  && chown node:node /segredos /segredos-app /segredos-copia /certificado-gerado
USER node
EXPOSE 5190 8543
CMD ["node", "pacote/iniciar-app.mjs"]
