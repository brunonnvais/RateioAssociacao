// Banco do E2E: nome fixo de TESTE (pulso_test_e2e) e credenciais do usuário de TESTE do MySQL (nunca as de Development).
export const E2E_DATABASE = 'pulso_test_e2e';

export function e2eDatabase() {
  const required = (name) => {
    if (!process.env[name]) {
      throw new Error(`Variável ${name} ausente: copie .env.example para .env e preencha (ver db/README.md).`);
    }

    return process.env[name];
  };

  return {
    host: process.env.PULSO_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.PULSO_DB_PORT ?? 3320),
    user: required('PULSO_TEST_DB_USER'),
    password: required('PULSO_TEST_DB_PASSWORD'),
    name: E2E_DATABASE,
  };
}
