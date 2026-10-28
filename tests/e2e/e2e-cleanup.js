// Limpeza do que os testes E2E deixam no banco de TESTE ra_test_e2e (nunca Development): os pedidos da fila (um pedido
// pendente trava o registro para o próximo arquivo). Usada no fim dos specs que gravam, para os arquivos não dependerem da
// ordem. A trilha de auditoria é append-only e não é apagada.
import mysql from 'mysql2/promise';
import { assertDatabaseMatchesEnvironment } from '../../src/server/db-guard.js';
import { E2E_DATABASE, e2eDatabase } from './e2e-database.js';

export async function deleteE2EApprovals() {
  assertDatabaseMatchesEnvironment('test', E2E_DATABASE);
  const database = e2eDatabase();
  const connection = await mysql.createConnection({
    host: database.host,
    port: database.port,
    user: database.user,
    password: database.password,
    database: database.name,
  });
  try {
    await connection.query("DELETE FROM `approval_requests` WHERE `status` = 'pending'");
  } finally {
    await connection.end();
  }
}
