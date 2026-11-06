// Limpeza do que os testes E2E deixam no banco de TESTE pulso_test_e2e (nunca Development): os pedidos da fila (um pedido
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

/**
 * DA-69: o sistema não reabre um mês fechado. O teste da competência (e1-cadastros) fecha o ABL de um mês; os outros arquivos
 * cadastram clientes com vigência que cobre esse mês e contam com ele aberto (DA-47). No fim do arquivo, o estado volta a
 * ABERTO direto no banco de TESTE (nunca pelo sistema, que não tem essa porta), para os arquivos não dependerem da ordem.
 * Limite: a versão do rateio, a foto e o cálculo do fechamento ficam como estavam; um arquivo que feche esse mês de novo os encontra lá.
 */
export async function restoreE2EOpenRateio(month, rateio) {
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
    await connection.query(
      "UPDATE `competencia_rateios` r JOIN `competencias` c ON c.`id` = r.`competencia_id` SET r.`estado` = 'ABERTO' WHERE c.`mes` = ? AND r.`rateio` = ?",
      [month, rateio],
    );
  } finally {
    await connection.end();
  }
}
