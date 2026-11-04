# Imagem do Rateio da Associação para a homologação (pacote do TI; base: PeopleFlow A11). Node 24 fixo por digest, só
# dependências de produção, usuário sem root. O openssl (fixo) é a biblioteca que o Prisma usa e gera o certificado
# autoassinado do proxy. Montada por scripts/montar-pacote-ti.js a partir da tag aprovada; o TI recebe a imagem pronta.
FROM node:24.19.0-bookworm-slim@sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df

# Versões fixas: se o espelho do Debian trocar o pacote numa atualização de segurança, a montagem falha e o pino é atualizado
# por nós (o TI recebe a imagem pronta, não constrói).
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl=3.0.22-1~deb12u1 ca-certificates=20250419~deb12u2 \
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
