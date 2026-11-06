/* global process, console -- script Node avulso (.mjs) da imagem do pacote do TI */
// Segredos da homologação, gerados NO SERVIDOR, no volume interno "segredos" (nunca no .env, no repositório nem na
// tela, salvo a chave da cópia de segurança quando o TI pede para guardá-la no cofre). Base: pacote do PeopleFlow.
//   preparar                  cria os que faltam (roda sozinho a cada "docker compose up"; nunca troca um que já existe) e
//                             copia para cada serviço SÓ o que ele usa (revisão da E7, M5): o app não vê a senha da conta
//                             das migrações (DDL) nem a do root; a cópia de segurança não vê a sessão nem o root
//   chave-copia               mostra a chave da cópia de segurança, para o TI guardar no cofre (sem ela, não há restauração)
import { randomBytes } from 'node:crypto';
import { copyFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = '/segredos';
const SECRETS = Object.freeze({
  mysql_root_password: 32, // root do MySQL (só dentro do container do banco)
  db_password: 32, // conta do app (só SELECT/INSERT/UPDATE/DELETE no pulso_homolog)
  migration_db_password: 32, // conta das migrações (DDL no pulso_homolog), usada só pelo serviço "migracao"
  backup_db_password: 32, // conta da cópia de segurança (leitura do pulso_homolog + o banco temporário da restauração)
  jwt_secret: 48, // assinatura da sessão
  backup_key: 32, // cifra da cópia de segurança
});
/** Volume de cada serviço → os segredos que ele recebe (montado em /segredos dentro do serviço). */
const SUBSETS = Object.freeze({
  '/segredos-app': ['db_password', 'jwt_secret'], // app e primeiro-acesso
  '/segredos-copia': ['backup_db_password', 'backup_key'], // cópia de segurança, restauração e a chave para o cofre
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

  // A cada subida, cada serviço recebe a cópia dos seus (inclusive numa instalação antiga, que só tinha o volume único).
  for (const [dir, names] of Object.entries(SUBSETS)) {
    if (!existsSync(dir)) continue;
    for (const name of names) {
      const target = join(dir, name);
      if (existsSync(target)) chmodSync(target, 0o644);
      copyFileSync(file(name), target);
      chmodSync(target, 0o444);
    }
  }

  console.log(created === 0 ? 'Segredos: já existiam (nada mudou).' : `Segredos: ${created} gerados no servidor.`);
} else if (command === 'chave-copia') {
  console.log('Chave da cópia de segurança (guarde no cofre de senhas da empresa, fora desta máquina):');
  console.log(readFileSync(file('backup_key'), 'utf8'));
} else {
  console.error('Uso: preparar | chave-copia');
  process.exit(1);
}
