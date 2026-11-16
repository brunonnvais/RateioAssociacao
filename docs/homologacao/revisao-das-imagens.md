# Pulso — Rotina de revisão das imagens (Node, MySQL, pacotes do Debian)

**Origem:** revisão técnica de 07/11/2026, item 2.6 ("imagem base do Node sem a última correção de segurança"). Na E9
(13/11/2026) a imagem foi atualizada, e a montagem revelou que o pino do openssl tinha saído do espelho do Debian: a imagem
do `main` já não montava. Esta rotina existe para que isso seja visto antes, numa data marcada, e não por acaso.

**Responsável:** a equipe do Pulso (executor: Claude Code), com a aprovação do Bruno como em qualquer entrega. O TI recebe a
imagem pronta no pacote e não monta nada.

## 1. O que está fixado e onde
| Componente | Onde está fixado | Como |
|---|---|---|
| Node 24 (imagem base do Pulso) | `Dockerfile` (linha `FROM`) | versão + digest (`node:24.x.y-bookworm-slim@sha256:…`) |
| openssl e ca-certificates (Debian) | `Dockerfile` (`apt-get install … openssl=… ca-certificates=…`) | versão exata do pacote Debian |
| MySQL 8.4 (homologação) | `scripts/montar-pacote-ti.js` (`MYSQL_DIGEST`) e `deploy/pacote-ti/docker-compose.homolog.yml` (`mysql:8.4.x`) | versão + digest salvo no pacote |
| MySQL 8.4 (desenvolvimento e testes) | `docker-compose.yml` | versão |
| Dependências npm | `package.json` / `package-lock.json` (versão exata, `overrides`) | `npm run audit` no CI, exceções datadas em `security/` |

## 2. Regra de escolha (a mesma das dependências)
- Só entra versão **publicada há pelo menos 2 semanas**. Para imagem Docker, contam **as duas datas**: o lançamento da versão
  e a **construção da imagem** (o Docker Hub reconstrói a mesma tag; o digest novo também precisa de 2 semanas). Precedente:
  MySQL na E7 e Node na E9.
- Dentre as que cumprem a regra, a **mais nova com correção de segurança**. Uma correção mais nova que ainda não tem 2
  semanas fica anotada **com a data em que pode entrar** (seção 5).
- Exceção (correção urgente antes das 2 semanas) só com decisão do Bruno, registrada em `docs/decisoes-em-aberto.md`.

## 3. Quando
- **Todo mês**, no primeiro dia útil (próximas: 01/12/2026, 04/01/2027, 01/02/2027).
- **Fora do mês**, sempre que houver:
  - **release de segurança do Node** (anunciada no blog do nodejs.org, seção "Vulnerabilities"; o índice
    `https://nodejs.org/dist/index.json` marca `"security": true`);
  - **Critical Patch Update da Oracle** (trimestral: janeiro, abril, julho e outubro, na terça-feira mais próxima do dia 17;
    o próximo é **19/01/2027**), que traz as versões novas do MySQL 8.4 LTS;
  - **aviso de segurança do Debian (DSA/DLA)** para o openssl;
  - **a montagem da imagem falhar** por pacote que saiu do espelho: é sinal de atualização de segurança do Debian.
- Nas revisões fora do mês, a regra das 2 semanas continua: a revisão marca a data em que a correção pode entrar.

## 4. Passo a passo
1. **Listar as versões novas** (na máquina de desenvolvimento, PowerShell):

   ```powershell
   # Node 24: versão, data e se é de segurança
   (Invoke-RestMethod https://nodejs.org/dist/index.json) | Where-Object { $_.version -like 'v24.*' } |
     Select-Object -First 6 version, date, security
   # Digest e data de construção da imagem candidata
   docker pull node:24.X.Y-bookworm-slim
   docker image inspect node:24.X.Y-bookworm-slim --format '{{index .RepoDigests 0}} {{.Created}}'
   docker pull mysql:8.4.Z
   docker image inspect mysql:8.4.Z --format '{{index .RepoDigests 0}} {{.Created}}'
   # Pacotes do Debian disponíveis na imagem base candidata
   docker run --rm node:24.X.Y-bookworm-slim sh -c "apt-get update -qq && apt-cache policy openssl ca-certificates"
   ```

   Para o MySQL, ler as notas da versão (dev.mysql.com, "MySQL 8.4 Release Notes"): mudança de comportamento, de padrão ou de
   autenticação pede atenção nos testes de integração e no teste do pacote.
2. **Escolher** pela regra da seção 2 e anotar, para cada componente: versão atual, versão escolhida, as duas datas e o
   digest.
3. **Atualizar os pinos** (seção 1) numa branch curta (`feature/eN-imagens-AAAA-MM`), com o plano no primeiro commit.
4. **Montar a imagem de verificação** a partir da árvore de trabalho e conferir: `node --version`, `openssl version`, usuário
   `node` (sem root) e o motor do Prisma (`debian-openssl-3.0.x`) carregando. Apagar a imagem depois.
5. **Rodar** `npm run ci` e `npm run pacote:testar -- --porta 8643` (instalação do zero, sem tocar na homologação).
6. **Trilha de Validação** e **aprovação do Bruno**, como em qualquer entrega; depois merge, tag, `npm run pacote:ti`.
7. **Atualizar a homologação** pelo passo 9 do roteiro de subida (cópia e restauração antes e depois).
8. **Registrar** a revisão na seção 6, inclusive quando nada mudar ("sem versão nova que cumpra a regra").

## 5. Datas já conhecidas
| A partir de | O quê | Situação |
|---|---|---|
| **17/11/2026** | **MySQL 8.4.13** (versão de 20/10/2026, que já cumpre a regra): a data vem da **construção da imagem** — `mysql:8.4.13`, digest `sha256:a81d043930e51745522bd5c430961cf8286f0a23f0a9a2a6e0108f7ea71b0902`, construída em **03/11/2026** (conferido em 13/11/2026 com `docker image inspect`); 03/11 + 14 dias = 17/11. Conferir as notas da versão e fixar esse digest; se o Docker Hub tiver reconstruído a tag até lá, vale a data do digest novo | a fazer |
| **25/11/2026** | **Node 24.22.3**: o aviso oficial de segurança é de **11/11/2026**, então a data mínima pela regra é 25/11. Só entra se a imagem do Docker Hub também tiver 2 semanas de construção; se a imagem for mais nova, a data anda | a fazer |
| 01/12/2026 | revisão mensal | a fazer |
| 19/01/2027 | Critical Patch Update da Oracle (MySQL 8.4) — revisão fora do mês | a fazer |

Fora das imagens: a máquina de desenvolvimento do Bruno está com o Node 24.19.0, também sem as correções de segurança
recentes. É instalação local; a decisão é do Bruno.

## 6. Registro das revisões
| Data | Componente | De → para | Datas (lançamento / imagem) | Entrega |
|---|---|---|---|---|
| 13/11/2026 | Node | 24.19.0 → 24.22.1 (digest `be8204d4…605c`) | 20/10/2026 / 28/10/2026 | E9 (item 3) |
| 13/11/2026 | openssl (Debian) | 3.0.22-1~deb12u1 → 3.0.22-1~deb12u2 (o deb12u1 saiu do espelho) | 21/10/2026 | E9 (item 3) |
| 13/11/2026 | MySQL | 8.4.11 mantido (8.4.13 só a partir de 17/11/2026: imagem `a81d0439…0902` construída em 03/11/2026) | 20/10/2026 / 03/11/2026 | E9 (item 3) |
