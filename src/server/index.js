// Ponto de entrada do servidor (Express — padrão da casa). Liga configuração, Prisma/MySQL e a composição da aplicação.
import { createServer } from 'node:http';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createPrismaClient } from './adapters/prisma/prisma-context.js';
import { composeApp } from './composition.js';

const logger = createLogger({ level: process.env.RA_LOG_LEVEL ?? 'info' });

let config;
try {
  config = loadConfig();
  if (!config.auth.jwtSecret) {
    throw new Error('RA_JWT_SECRET ausente: o login não funciona sem ele (veja .env.example).');
  }
} catch (error) {
  logger.error('Configuração inválida; o servidor não foi iniciado.', { error });
  process.exit(1);
}

const prisma = createPrismaClient(config);
const app = composeApp({ prisma, logger, config });

const server = createServer(app);
server.listen(config.port, config.bindHost, () => {
  logger.info('Rateio da Associação iniciado.', { environment: config.environment, port: config.port });
});

const shutdown = (signal) => {
  logger.info('Encerrando.', { signal });
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
