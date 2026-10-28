/* global process, console -- script Node avulso (.mjs) da imagem do pacote do TI */
// Segredos da homologação, gerados NO SERVIDOR, no volume interno "segredos" (nunca no .env, no repositório nem na
// tela, salvo a chave da cópia de segurança quando o TI pede para guardá-la no cofre). Base: pacote do PeopleFlow.
//   preparar                  cria os que faltam (roda sozinho a cada "docker compose up"; nunca troca um que já existe)
//   chave-copia               mostra a chave da cópia de segurança, para o TI guardar no cofre (sem ela, não há restauração)
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = '/segredos';
const SECRETS = Object.freeze({
  mysql_root_password: 32, // root do MySQL (só dentro do container do banco)
  db_password: 32, // conta do app (só SELECT/INSERT/UPDATE/DELETE no ra_homolog)
  migration_db_password: 32, // conta das migrações (DDL no ra_homolog), usada só na subida do app
  backup_db_password: 32, // conta da cópia de segurança (leitura do ra_homolog + o banco temporário da restauração)
  jwt_secret: 48, // assinatura da sessão
  backup_key: 32, // cifra da cópia de segurança
});
const file = (name) => join(DIR, name);
const create = (name, bytes) => writeFileSync(file(name), randomBytes(bytes).toString('base64url'), { mode: 0o444, flag: 'wx' });

const [command] = process.argv.slice(2);
mkdirSync(DIR, { recursive: true });

if (!command || command === 'preparar') {
  let created = 0;
  for (const [name, bytes] of Object.entries(SECRETS)) {
    if (existsSync(file(name))) continue;
    create(name, bytes);
    created += 1;
  }

  console.log(created === 0 ? 'Segredos: já existiam (nada mudou).' : `Segredos: ${created} gerados no servidor.`);
} else if (command === 'chave-copia') {
  console.log('Chave da cópia de segurança (guarde no cofre de senhas da empresa, fora desta máquina):');
  console.log(readFileSync(file('backup_key'), 'utf8'));
} else {
  console.error('Uso: preparar | chave-copia');
  process.exit(1);
}
