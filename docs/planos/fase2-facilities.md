# Fase 2 do Pulso — Facilities do Departamento Condomínio (o resto do SIGA)

**Situação:** **aceito pelo Bruno como direção em 06/11/2026, SEM código ainda** (decisão do Tadeu de 06/11/2026: o Pulso
cobre, além dos 5 rateios, as atividades de Facilities). Decidido até aqui: G1 e G8 (tudo dentro do Pulso, mesmo login e menu),
F4 adiada até a resposta da G6 e migração do histórico por módulo, dentro de cada entrega (seção 15). O resto não é decisão:
onde o código é ambíguo, o ponto virou pergunta (seção 14), sem palpite. A ordem das entregas é ajustada depois da reunião de
06/11 (seção 0.1).
**Data:** 06/11/2026.
**Base de regras:** SIGA v39.30 (`docs/referencia/SIGA_v39.30_codigo-fonte/`, build de 21/10/2026), lido só como especificação
de regra, nunca como arquitetura. Também foram lidos o relatório de auditoria (`Relatorio_Auditoria_SIGA_v39.30.pdf`), o PMBOK de
homologação (v39.27) e `docs/auditoria/siga-41-rastreabilidade.md`.
**Regra de dados deste texto:** nenhum nome de cliente, de pessoa, login, e-mail, telefone, endereço, CNPJ ou valor medido real.
Clientes aparecem como "cliente" e pessoas pelo papel (operador, técnico de campo, gestor, comprador). As constantes de regra
(faixas, limites, prazos) são citadas com a origem.

**Convenção das citações** (a mesma do `docs/plano.md`):
- `03:197` = `src/js/03-cloro.js`, linha 197. Os números de arquivo JS são: 00 armazenamento/pasta, 01 núcleo OPS, 02 fotos,
  03 cloro, 04 sinaleiros, 05 versão, 08 hidrômetro, 09 hidrômetro-painel, 10 ATIVA, 11 ATIVA-consulta, 12 ATIVA-Excel,
  17 home/backup, 19 ATA, 20 inicialização/cronograma.
- `html/03:11` = `src/html/03-cloro.html`, linha 11.
- `ARQ` = `docs/ARQUITETURA.md` do pacote do SIGA; `AUD` = relatório de auditoria; `PMBOK` = documento de homologação.

---

## 0. Resumo executivo

1. Além dos 5 rateios, o SIGA v39.30 tem **4 módulos ativos de Facilities**: Cloro, Hidrômetro/Poços, ATIVA (requisições e
   cotações de compras) e ATA (atas de reunião e pendências). Também tem a **Home** (painel), a **Configuração** (pasta @SIGA,
   backup, importações manuais) e **dois módulos legados ocultos** que ainda rodam na carga: **OPS** (ocorrências/ordens de
   serviço, com importador de conversa do WhatsApp, Kanban, mapa e relatório) e **Cronograma de Implementação** (checklist de
   implantação da Associação). Fora do pacote existe o app de celular **SIGA Campo**, que só conversa com o SIGA pelo nome das
   fotos jogadas na pasta @SIGA do OneDrive.
2. **Cloro e Hidrômetro** são registros operacionais com regras simples (faixa, médias, alertas), mas hoje sem identidade de
   ponto de coleta, sem vigência da faixa, sem trilha e com fotos guardadas no navegador. São os melhores candidatos para abrir
   a fase 2.
3. **SIGA Campo + @SIGA** é o maior risco da fase: qualquer pessoa com escrita na pasta cria leituras "conformes" só dando nome
   a um JPEG, o reprocessamento em outro computador duplica fotos e **desfaz correções**, e o espelho JSON regrava todas as fotos
   em base64 a cada alteração. Substituir isso exige uma decisão do TI sobre o acesso do celular ao servidor (pergunta G6).
4. **ATIVA** depende de planilhas exportadas do sistema de compras (mesma situação da DA-28) e carrega dados pessoais (logins de
   requisitantes e aprovadores, desde 2019). Parte da tela de acompanhamento existe no código e **não é mais exibida** na v39.30
   (NL-09).
5. A leitura encontrou **22 problemas que não estão entre os 41 da auditoria** (seção 11), entre eles a correção de leitura do
   hidrômetro que multiplica valores com casa decimal (NL-01) e dois cálculos diferentes de consumo diário (NL-02).
6. Proposta de ordem (seção 15, a ajustar depois da reunião de 06/11): **F1 base comum de Facilities → F2 Cloro → F3
   Hidrômetro → F5 ATIVA → F6 ATA → F7 Painel inicial e relatórios**, cada uma com a migração do histórico do seu módulo; a
   **F4 Captura em campo** (substitui o SIGA Campo e a caixa @SIGA) fica adiada até a resposta da G6. Mesma disciplina do rateio
   (plano → código → testes → revisão independente → Trilha A–K → aprovação do Bruno).

## 0.1 Perguntas para a reunião de 06/11

Só estas vão para a reunião; as demais da seção 14 ficam para depois. Com as respostas, a ordem das entregas (seção 15) é
ajustada.

1. **Módulos em uso:** dos módulos do SIGA (Cloro, Hidrômetro/Poços, ATIVA, ATA, Home; e os legados ocultos OPS e Cronograma de
   Implementação, seção 1), quais são usados hoje, por quem e com que frequência?
2. **O que é feito fora do SIGA:** que atividades de Facilities do Departamento Condomínio são feitas hoje em planilha, papel,
   e-mail ou WhatsApp, fora do SIGA, e deveriam entrar no Pulso?
3. **G2.** Quem usa cada módulo? Há técnico de campo com usuário próprio? Quais perfis novos (como dado) e quais ações (ver,
   lançar, corrigir, importar, aprovar parâmetro)?
4. **G3.** O histórico do SIGA (leituras, fotos, base de compras, atas) deve ser migrado? A partir de que data? As fotos antigas
   também?
5. **G4.** Correção ou anulação de leitura: basta justificativa + trilha, ou precisa de aprovação de outra pessoa (como os
   parâmetros)?
6. **G7.** Por quanto tempo o SIGA e o Pulso convivem nesses módulos, e quem decide o desligamento das caixas @SIGA?
7. **AT1.** O sistema de compras tem relatório agendado ou API, em vez de Excel manual? Quais são os layouts oficiais das duas
   planilhas (base RQ/CG e RQs pendentes)? (Mesma situação da DA-28.)

---

## 1. Inventário dos módulos fora dos rateios

| Módulo | Situação na v39.30 | Tela | Lógica | Chaves de dados | Usuários (papel) |
|---|---|---|---|---|---|
| Home (painel) | ativo | `html/01` | `17:204-314` | — (lê os outros) | todos |
| Cloro | ativo | `html/03` | `03`, fotos em `02` | `cloro_leituras`, `cloro_range`, `cloro_foto_<id>` | operador, técnico de campo |
| Hidrômetro / Poços | ativo | `html/04` | `08`, `09`, fotos em `02` | `reserv_leituras`, `reserv_tarifa`, `reserv_metas`, `reserv_foto_<id>` | operador, técnico de campo, gestor |
| ATIVA (RQ/CG) | ativo (parte do código sem tela, NL-09) | `html/06` | `10`, `11`, `12`, `dados/consulta-rq-cg-seed.js` | `ativa_pendencias`, `ativa_overrides`, `consulta_rqcg_data` | operador, gestor, comprador (fonte) |
| ATA | ativo | `html/09:1-45` | `19` | `ata_temas` | operador, gestor |
| Configuração / @SIGA / backup | ativo | `html/05` | `00`, `17:1-202` | loja `meta` do IndexedDB; arquivos na pasta | operador |
| Controle de versão | ativo | selo no topo | `05` | — (no código) | — |
| SIGA Campo | projeto separado (GitHub Pages), não auditado | celular | só o leitor de nomes em `02:11-69` e `00:241-253` | fotos em `@SIGA/Cloro` e `@SIGA/Hidrometro` | técnico de campo |
| OPS (ocorrências) | **descontinuado e oculto**, mas executa e grava semente na carga | `html/02` (1.861 linhas) | `01`, `02:207-602` | `ocorrencias` (fora do backup) | operador, equipe de manutenção |
| Cronograma de Implementação | **descontinuado e oculto** | `html/09:46-…` | `20:1-359` | `cronograma_items` (fora do backup) | gestor |

**Acréscimos da v39.45 (16/11/2026, DA-02).** A referência passou a ser a v39.45, congelada pelo Pedro em 15/11/2026. Os
módulos abaixo só estão **registrados**: sem levantamento, sem estimativa e sem lugar na ordem das entregas, que continua
dependendo de aprovação.

| Módulo | Situação | Observação |
|---|---|---|
| Importação da planilha G3 (card e relatório de importação) | na v39.45 | **Candidata a F-extra.** Ligada ao rateio G3 da Fase 1. Se entrar, o achado A02 da auditoria ("não se aplica") passa a valer (`docs/auditoria/siga-41-rastreabilidade.md`, seção "v39.45") |
| GMP | a levantar | — |
| Operação / OPR | a levantar | — |
| Painel BI | a levantar | — |
| TV | a levantar | — |

O menu tem 8 botões (`html/00:17-27`): HOME, CLORO, HIDRÔMETRO, ATIVA, ENERGIA, RATEIOS, ATA, CONFIG. OPS e Cronograma são
escondidos à força em `03:23-26`. A frase de acessibilidade do topo ainda descreve o SIGA como painel de "ordens de serviço,
materiais, avisos e agendamentos" (`html/00:3`), ou seja, o OPS foi o núcleo original.

---

## 2. Base comum: como o SIGA guarda, importa e exporta (vale para todos os módulos)

### 2.1 Armazenamento
- IndexedDB `siga_db`, lojas `kv` (dados) e `meta` (controle) (`00:14-18`). Toda gravação de módulo é `window.storage.set(chave,
  JSON inteiro)`: cada alteração regrava a lista inteira do módulo (ex.: `03:112`, `08:25`, `10:40`, `19:16`).
- Cada alteração marca `ultimaAlteracaoLocal` e agenda o espelho (`00:43`).
- Datas em fuso local (`00:1`, `04:198-199`).

### 2.2 Pasta @SIGA (OneDrive)
- Conexão pela File System Access API; a permissão precisa de **um clique a cada sessão** (`00:75-77`, `html/05:7`).
- **Espelho:** `SIGA-dados.json` na raiz, regravado 3 s depois de cada alteração, com **todas as chaves e todas as fotos**
  (`00:169-189`; as fotos entram por `listarChavesFotos`, `00:172`, `17:29-40`).
- **"Pasta mais nova":** se `SIGA-dados.json` for mais novo que o navegador em mais de 5 s, o SIGA pergunta; OK grava todas as
  chaves do arquivo sem lista permitida (`00:200-227`, tolerância em `00:206`). É o achado C05.
- **Backup do dia:** `Backups/SIGA-backup-AAAA-MM-DD.json`, um por dia, guarda os 30 mais recentes (`00:282-295`, retenção em
  `00:293`). Só roda com a pasta conectada (M13).
- **Destino das exportações pelo nome do arquivo:** `backup` → Backups; `cloro` → Cloro; `hidro|reserv|poço` → Hidrometro;
  `ata` → Atas; `ativa|rq|cotação|consulta` → Ativa; `rateio|energia|demonstrativo|g3|extrato|conferência|nf` → Rateios; resto →
  Relatorios (`00:142-151`). O SIGA intercepta `a.click`, `XLSX.writeFile` e `jsPDF.save` sobrescrevendo protótipos
  (`00:334-380`; achado M15).
- **Registro (log)** de até 40 linhas, só em memória, perdido ao recarregar (`00:68`); mostrado com `innerHTML` (`00:315`; B01).

### 2.3 Caixas de entrada (detalhe na seção 5)
`@SIGA/Cloro` e `@SIGA/Hidrometro`: JSON de leituras e fotos do SIGA Campo, importados **sem prévia** (`00:230-280`;
`04:187`).

### 2.4 Importação manual e números
- Importações manuais pedem um `confirm()` com quantidade e período (`04:186-189`). A da ATA **não** pede (NL-13).
- Campos numéricos passam pelo leitor pt-BR `sigaLerNumero` (`04:9-36`), aplicado a todo `input[type=number]`, inclusive os
  criados depois (`04:64-89`). A ATIVA tem um quarto leitor, `sigaNum` (`12:55`), que apaga todos os pontos (NL-12).

### 2.5 Backup manual e restauração
- Lista fixa `SIGA_BACKUP_KEYS` (`17:7-20`) mais as chaves de foto (`17:29-40`). `ocorrencias` e `cronograma_items` ficaram de
  fora de propósito (`17:18-19`).
- Validação antes de restaurar: app, bloco `dados`, conjunto conhecido, JSON íntegro (`17:131-146`); baixa cópia dos dados atuais
  antes (`17:163-168`).
- A tela promete "2 arquivos: o backup completo (.json) e um Excel legível com o estado atual da ATIVA" (`html/05:16`, `17:124`),
  mas `executarDownloadBackup` só gera o JSON (`17:42-79`); `exportarAtivaExcelBackup` (`17:81-108`) não é chamada (NL-08).

---

## 3. Cloro (cloro residual da água)

### 3.1 O que faz
- **Propósito:** registrar e acompanhar o cloro residual (mg/L) medido com colorímetro (o modelo do aparelho está fixo no título,
  `html/03:4`), com painel diário/mensal/anual, alertas e fotos do visor como evidência.
- **Usuários:** operador de Facilities (lança, confere, exporta) e técnico de campo (mede e fotografa, via SIGA Campo).
- **Entradas:** formulário "Registrar leitura" (data, hora, valor, observação; `html/03:51-61`, `03:690-704`); JSON em lote
  colado em CONFIG ou solto em `@SIGA/Cloro` (`03:728-763`, formato `[{date,time,value,notes}]` em `html/05:34`); fotos do SIGA
  Campo (`02:26-45`); foto anexada à mão em cada linha (`02:94-138`).
- **Saídas:** painel com 4 indicadores, gráfico, 4 cartões (nível do dia, métricas 30 dias, por dia da semana, alertas)
  (`03:255-534`); tabela paginada com filtro "abaixo/acima" e busca (`03:536-595`, `html/00:53-58`); exportação
  `cloro-leituras.json` e `cloro-leituras.csv` (`03:771-781`); cartão na Home (`17:214-226`). **Não há PDF nem relatório
  oficial.**

### 3.2 Regras (com origem)
| # | Regra | Origem | Observação / destino no Pulso |
|---|---|---|---|
| CL-R1 | Faixa padrão 0,20 a 2,00 mg/L | `03:88`; `html/03:30,45-46` | **Constante de negócio** → parâmetro com vigência (pergunta C1: base normativa, por ponto?) |
| CL-R2 | Status: abaixo do mínimo = "warn", acima do máximo = "danger", senão "ok" | `03:197-198` | Calculado com a faixa **atual**, inclusive para leituras antigas (NL-04) |
| CL-R3 | Faixa só é aceita se mín < máx (painel) | `03:249` | A tela antiga `saveCloroRange` não confere mín < máx (`03:712-719`), mas está oculta (`html/03:41`) |
| CL-R4 | Leitura exige data, hora e valor numérico; observação livre | `03:695` | Sem limite de faixa física (valor negativo passa? o leitor pt-BR aceita sinal, `04:16`) → validar no núcleo |
| CL-R5 | Importação: exige `date`, `time`, `value` numérico; repetida = mesma data + hora + valor | `03:747-756` | Chave ignora o ponto de coleta (NL-22) |
| CL-R6 | "Cloro médio agora" = média das leituras dos últimos 7 dias até a referência | `03:283-284`, `03:301` | janela → parâmetro |
| CL-R7 | Referência padrão = dia da última leitura | `03:265-266` | |
| CL-R8 | Média do dia = média simples das leituras do dia; média do mês/ano = média das leituras do período | `03:274-281`, `03:333-338`, `03:371-372` | Mistura todos os pontos (NL-05, pergunta C3) |
| CL-R9 | Conformidade = leituras dentro da faixa ÷ total do período; ≥ 95% normal, ≥ 80% atenção, abaixo disso ruim | `03:279`, `03:320` | limites → parâmetros |
| CL-R10 | Selo do gráfico antigo: 0 fora = ok; até 3 fora = atenção; mais de 3 = perigo | `03:670` | painel oculto (`html/03:64`), mas a regra existe |
| CL-R11 | Alertas dos últimos 30 dias: abaixo do mínimo; acima do máximo; observação com "conferir, borrad, desfoc, sobreposi, suspeit, confirmar" = "Leitura a conferir"; mais de 3 dias entre dias com leitura = "Intervalo sem leitura" | `03:513-524` | Palavras-chave como sinal de qualidade → virar campo explícito "a conferir" (pergunta C5) |
| CL-R12 | Nível do dia: escala até máx × 1,25; compara com a média de 30 dias e com a média do mesmo dia da semana | `03:456-467` | apresentação |
| CL-R13 | Dia da semana com o cloro mais baixo é destacado (30 dias) | `03:494-511` | apresentação |
| CL-R14 | Tabela: 15 linhas por página | `03:92` | apresentação |
| CL-R15 | Foto do SIGA Campo com leitura cria a leitura com observação "<PONTO> · SIGA Campo" | `02:28-34` | o ponto vira texto (NL-05) |
| CL-R16 | Foto sem leitura é anexada à leitura do mesmo dia cuja observação contenha o ponto; prefere a mesma hora, senão a primeira | `02:35-39` | ambíguo com vários lançamentos no dia |
| CL-R17 | Apagar leitura: sem confirmação; "Apagar todos os dados": remove todas as leituras | `03:566`, `03:706-710`, `03:783-789`, `html/03:98-113` | NL-17 |
| CL-R18 | CSV: colunas data, hora, cloro_mg_L, status, observacoes; separador vírgula, sem aspas | `03:775-781` | B05 e NL-16 |
| CL-R19 | Fotos: redimensionadas para 1.100 px de largura, JPEG qualidade 0,68 | `02:80`, `02:86` | parâmetro técnico, não de negócio |

**Divergência com o PMBOK:** o RF01 fala em importar leituras de cloro "(Excel e JSON em lote)" e o CT04 em "Importar planilha
de cloro" (`PMBOK` seções 4 e 8). O código só importa JSON (`03:728`). Pergunta C7.

### 3.3 Dados guardados
- `cloro_leituras`: lista de `{id: "r-<epoch>-<aleatório>", date: "AAAA-MM-DD", time: "HH:MM", value: número, notes: texto,
  fotos: [ids]}` (`03:196`, `03:696`, `02:135`). **Não existe campo de ponto de coleta nem de autor.**
- `cloro_range`: `{min, max}` (`03:115-118`), um par só para tudo, sem histórico.
- `cloro_foto_<id>`: data URL JPEG em base64 (`02:128-130`).
- **Volume** (dos dados de exemplo da semente, `03:122-189`, sem citar valores): cerca de 5 leituras por dia útil, com hora; cada
  foto comprimida fica na casa de 100 a 250 KB em base64 (estimativa pela compressão de `02:80-86`, não medida).
- A semente de exemplo (`03:120-194`) grava leituras reais se a lista estiver vazia: o Pulso não deve repetir isso (M12, A06).

### 3.4 Achados ligados ao módulo e como o Pulso evita
| Achado | Onde no SIGA | Como evitar no Pulso (mecanismo existente) |
|---|---|---|
| **C02** XSS: hora/data do JSON sem escape, também na Home | `03:560-561`; `17:222` | Tela só com `el()`/`textContent` (SIGA-AUD-001); hora validada `HH:MM` no núcleo |
| **A04** JSON sem tipo nem tamanho | `03:733-756` | Corpo até 64 KB, só campos da rota (`readBody`, SIGA-AUD-006); importação em lote como arquivo com esquema, limite de linhas e prévia no servidor |
| **C05** espelho substitui a base | `00:200-227` | Não há arquivo de dados: tudo pela API |
| **A07** sem trilha | `03:696`, `03:706-710`, `03:783` | Trilha append-only na mesma transação; leitura nunca é apagada: é **anulada com justificativa** (proposta) |
| **A08** sem login | — | Login e permissão por rota (`cloro.lancar`, `cloro.corrigir`, `cloro.ver`) |
| **A09/A10** última gravação vence; dado só no navegador | `03:112` | MySQL com versão por registro (409) e cópia diária cifrada |
| **B05** CSV sem neutralizar fórmulas | `03:777-778` | Exportação CSV do Pulso já neutraliza (`tests/unit/csv-formulas.test.js`); e com aspas (NL-16) |
| **M07** constante de negócio no código | `03:88` | Faixa e limites como parâmetros com vigência, pela fila de aprovação |
| **M12** semente sobrescreve | `03:120-194` | Semente só em desenvolvimento, com dados fictícios |

---

## 4. Hidrômetro / Poços

### 4.1 O que faz
- **Propósito:** acompanhar a leitura acumulada (m³) dos hidrômetros dos poços (4 poços fixos, `08:5-10`, `html/04:34-44`),
  calcular o consumo diário, comparar com meta, estimar o custo por tarifa e prever o consumo do mês.
- **Usuários:** operador (lança e corrige), técnico de campo (fotografa o mostrador), gestor (painel).
- **Entradas:** JSON em lote `[{date, poco, modelo, leitura_m3, notes}]` colado em CONFIG ou solto em `@SIGA/Hidrometro`
  (`09:611-684`, `html/05:48`); fotos do SIGA Campo (`02:46-68`); botão "Corrigir" em cada linha (`09:571-609`); tarifa R$/m³ e
  meta m³/dia na barra do painel (`html/04:19-20`).
- **Saídas:** painel tipo telemetria (seletor de poço, modo consumo/custo, dia/mês/ano, 4 indicadores, gráfico, 4 cartões)
  (`09:144-310`); gráfico antigo com média ± desvio padrão e balão "!" (`09:383-557`); tabela com consumo do dia (`09:686-738`);
  cartão na Home (`17:228-241`). **Não há exportação** do Hidrômetro (só o backup).

### 4.2 Regras (com origem)
| # | Regra | Origem | Observação / destino no Pulso |
|---|---|---|---|
| HD-R1 | Uma leitura por **data + poço** (chave) | `09:569`; `02:49` | a segunda do dia sobrescreve (pergunta H9) |
| HD-R2 | Importação: exige `date` e `poco`; `leitura_m3` vazio = sem leitura; não numérico = erro; mesma data+poço **atualiza** | `09:635-659` | atualiza sem dizer o valor anterior (A07) |
| HD-R3 | **Consumo gravado** (`consumo_dia_m3`) = leitura − leitura válida anterior do mesmo poço, **sem dividir pelos dias**; na importação arredonda a 2 casas, na correção não | `09:662-673` (com arredondamento, `09:667`); `09:593-602` (sem, `09:597`) | NL-02, NL-21 |
| HD-R4 | **Consumo do painel**: diferença entre leituras consecutivas **dividida pelos dias do intervalo** (sexta → segunda divide por 3, marcado "rateado") | `09:86-100` | É a regra que o comentário chama de oficial (`09:59-60`); pergunta H2 |
| HD-R5 | Leituras com "suspeit" na observação ficam fora do cálculo | `09:75`; `08:157` | virar campo explícito (pergunta H3) |
| HD-R6 | Leitura maior que a seguinte (e não é virada) = "fora de sequência", ignorada e avisada | `09:77-84` | pergunta H4 |
| HD-R7 | **Virada do mostrador:** se a diferença é negativa, a leitura anterior > 90% de 10^(dígitos da parte inteira) e a nova < 10% disso, soma 10^dígitos | `09:82`, `09:91-94` | heurística que depende do número de dígitos **do valor**, não do medidor → cadastro do medidor (pergunta H1) |
| HD-R8 | Em "Todos os poços", o dia só conta se **todos** os poços têm consumo calculado | `09:112-114` | |
| HD-R9 | Meta: por poço (m³/dia); em "Todos" é a soma, e só existe se todos os poços têm meta; não se define meta em "Todos" | `09:11-22` | parâmetro com vigência (pergunta H6) |
| HD-R10 | Tarifa: um único valor R$/m³ para todos os poços e todos os meses; custo = m³ × tarifa | `09:5`, `09:40-42`, `09:50-53`, `09:138-142` | parâmetro com vigência (pergunta H5) |
| HD-R11 | Vazão média agora = média dos últimos 7 dias com consumo; em m³/h = média ÷ 24 | `09:164-166`, `09:184-186` | |
| HD-R12 | Consumo do mês até a referência = soma dos dias do mês até a referência | `09:170` | |
| HD-R13 | **Previsão do mês** = consumo do mês até agora + média dos últimos 30 dias × dias que faltam | `09:167-172` | |
| HD-R14 | Eficiência: dia ÷ média de 30 dias; ponteiro até 2× a média; faixas do medidor em 50% e 68% do arco (≈ até 1,0× azul, até 1,36× amarelo, acima vermelho) | `09:235-238`, `09:249` | apresentação, mas é limiar → parâmetro se o negócio usar |
| HD-R15 | Alertas (30 dias): consumo > 1,5 × média de 30 dias; leitura ausente; observação com "confiança baixa, suspeit, conferir, confirmar"; intervalo > 3 dias entre leituras ("consumo rateado") | `09:288-298` | limites → parâmetros (pergunta H7) |
| HD-R16 | Alerta de leitura fora de sequência: até 60 dias antes da referência | `09:299` | |
| HD-R17 | Gráfico antigo: limites = média ± 1 desvio padrão (populacional), limite inferior não negativo; ponto fora vira balão "!" que abre a correção | `09:411-418`, `09:455-466`, `09:559-565` | usa o consumo gravado (HD-R3), não o do painel |
| HD-R18 | Barra "vazão" do tanque = consumo médio do poço ÷ maior consumo médio, mínimo 3% | `08:146-174` | tela oculta (`html/04:32`) |
| HD-R19 | Foto do SIGA Campo: `POÇO n`/`POCO n` vira "Poço n"; outro texto vira o nome do poço tal como veio | `02:46-48` | NL-06 |
| HD-R20 | Foto com leitura diferente da gravada no dia **substitui** a leitura e recalcula a cadeia | `02:50-63` | NL-03 |
| HD-R21 | Home: soma do consumo **gravado** da última data com consumo; selo "Ver observações" se qualquer leitura tiver observação | `17:230-239` | usa HD-R3, não HD-R4 (NL-02) |

### 4.3 Dados guardados
- `reserv_leituras`: lista de `{date, poco: "Poço n", modelo: texto livre, leitura_m3: número|null, consumo_dia_m3: número|null,
  notes, fotos: [ids]}` (`09:648-655`, `02:135`). Sem autor, sem hora (a hora da foto só vai para a observação de leitura nova,
  `02:53`).
- `reserv_tarifa`: número (`09:140`). `reserv_metas`: `{ "Poço n": m³/dia }` (`09:20`). Sem vigência.
- `reserv_foto_<id>`: data URL JPEG.
- **Volume** (pela semente, `08:31-128`): 4 poços, uma leitura por poço por dia útil, dois modelos de medidor, alguns medidores
  com uma casa decimal.

### 4.4 Achados e como evitar
| Achado | Onde | Como evitar no Pulso |
|---|---|---|
| **C01** XSS pelo JSON da caixa (poço, modelo, data) — reproduzido pela auditoria | `00:262-266`; `09:636-655`; saída em `08:165,177,178,201,223`, `09:129,389,462,707` | `el()`; poço por **ID de cadastro** (lista fechada); data `AAAA-MM-DD`; leitura numérica no núcleo |
| **A04** sem tipo nem tamanho | `09:611-659` | `readBody` + esquema + limite |
| **A07** correção sem antes/depois nem autor | `09:581-609` | trilha append-only; correção com justificativa obrigatória (modelo dos ajustes do rateio, M10) |
| **C05, A09, A10, A08** | como no Cloro | idem |
| **M07** tarifa e metas sem vigência; 4 poços e cores fixos | `09:138-142`, `09:16-22`, `08:5-10` | parâmetros com vigência; cadastro de poços/medidores |
| **M09** leitores diferentes | `09:585` (`parseInt` sem não-dígitos) | leitor único `src/shared/numero-ptbr.js` |

---

## 5. SIGA Campo e a pasta @SIGA: como as fotos e leituras andam hoje

### 5.1 O fluxo, passo a passo
1. **No celular:** o técnico de campo abre o app SIGA Campo (projeto separado, publicado no GitHub Pages; `README.md:51`; não
   veio no pacote e não foi auditado, `AUD` "Não verificável"). O app gera um JPEG com nome no padrão
   `SIGA_<CLORO|HIDROMETRO>_<PONTO>_<AAAA-MM-DD>_<HH-MM-SS>[_L<leitura>].jpg` (`02:11-15`; `ARQ` seção 3). Não se sabe, pelo
   código disponível, se o valor `_L` é digitado pelo técnico ou lido do visor por algum reconhecimento (pergunta SC2).
2. **Do celular para a pasta:** o técnico "compartilha as fotos para @SIGA/Cloro ou /Hidrometro" pelo OneDrive (`ARQ` seção 1,
   diagrama). A conta usada, a pasta compartilhada e quem tem escrita nela não estão documentados (`AUD`: "Permissões reais de
   escrita na pasta @SIGA no OneDrive" não verificáveis; perguntas SC3, CF1).
3. **OneDrive sincroniza** a pasta no computador do operador. Cópias de conflito "(1)" são tratadas como o mesmo arquivo
   (`00:244`, `02:17`).
4. **SIGA no navegador do operador:** a caixa de entrada só é lida quando a pasta é conectada, reconectada (um clique por sessão)
   ou no botão "Sincronizar agora" (`00:70-81`, `00:101-129`). **Não há leitura periódica** (NL-18): se o operador não abrir o
   SIGA, as leituras não entram.
5. **Leitura do nome** (`02:16-22`): o módulo vem do nome, não da pasta; o ponto é o trecho entre o módulo e a data, com hífens
   trocados por espaço e em maiúsculas; a hora guarda só HH:MM (os segundos do nome são descartados); a leitura aceita só ponto
   decimal (`_L1.2`); vírgula invalida o nome inteiro.
6. **Gravação:**
   - **Cloro com leitura:** procura leitura com a mesma data, hora (minuto) e valor; se não acha, cria uma com observação
     "<PONTO> · SIGA Campo" (`02:28-34`). Anexa a foto (`02:40-42`).
   - **Cloro sem leitura:** procura no mesmo dia uma leitura cuja observação contenha o ponto; se não acha, avisa no registro e
     tenta de novo na próxima sincronização (`02:35-39`).
   - **Hidrômetro:** converte o ponto em "Poço n"; se não há leitura do dia, ou se o valor é diferente, chama a importação oficial
     pela tela (escreve o JSON no `textarea` de CONFIG e lê o resultado do texto da tela, `02:56-60`) e recalcula a cadeia; anexa a
     foto (`02:46-68`).
   - A foto é comprimida (1.100 px, JPEG 0,68) e gravada como texto base64 numa chave própria (`02:72-92`, `02:125-138`). A
     recompressão descarta os metadados da cópia interna (`AUD`, pontos positivos).
7. **Controle do "já importado":** o mapa `pastaImportados` na loja `meta` do navegador: foto pela chave `foto:<nome sem
   "(1)">`; JSON por `<módulo>/<nome>` + data de modificação (`00:235-278`). Esse mapa **não vai para o backup nem para o
   espelho** (a lista do pacote é `SIGA_BACKUP_KEYS` + fotos, `00:169-176`).
8. **Depois:** o original continua na pasta para sempre (não é movido nem apagado). A cópia comprimida entra no IndexedDB, no
   `SIGA-dados.json` (regravado a cada alteração) e em cada um dos 30 backups diários (`00:169-189`, `00:282-290`).
9. **Quem lê as fotos:** só o SIGA no navegador do operador (visualizador `02:140-205`) e quem abrir a pasta @SIGA ou os backups.
   Nenhum outro sistema lê. Os relatórios que o SIGA exporta também caem na pasta (`00:142-166`); se alguém (Financeiro, gestor)
   pega arquivos lá, isso é uma dependência a substituir (pergunta CF2).

### 5.2 Riscos do fluxo atual
| # | Risco | Origem | Gravidade (proposta) |
|---|---|---|---|
| SC-1 | **Autenticidade:** qualquer pessoa com escrita na pasta cria uma leitura de cloro "dentro da faixa" só dando nome a um JPEG qualquer; não há autor, nem vínculo da foto com o aparelho, o ponto ou o horário real | `02:16-34`; `00:242-252` | Crítico para um registro de qualidade da água |
| SC-2 | **Injeção de script** pelos JSON da caixa (C01, C02) e pelo nome do arquivo no log (B01) | `00:262-271`, `00:315` | Crítico (já na auditoria) |
| SC-3 | **Reprocessamento em outro computador** (ou com o navegador limpo): como `pastaImportados` fica só no navegador, tudo é lido de novo; no Cloro a foto é anexada **outra vez** à mesma leitura; no Hidrômetro, se a leitura foi corrigida, a foto com o valor antigo **desfaz a correção** | `00:235`, `00:245`; `02:29-41`; `02:51` | Alto (NL-03) |
| SC-4 | **JSON reimportado** quando a data de modificação muda (ex.: o OneDrive baixa de novo): no Hidrômetro a importação **atualiza** e apaga correções | `00:257`; `09:642-646` | Alto (NL-03) |
| SC-5 | **Colisão:** duas medições de cloro no mesmo minuto com o mesmo valor em pontos diferentes viram uma leitura só, e a segunda foto vai para o ponto errado | `02:21`, `02:29` | Médio (NL-22) |
| SC-6 | **Poço inventado:** um nome de ponto fora do padrão "POÇO n" cria um poço novo na lista | `02:47-48`; `08:130-132` | Médio (NL-06) |
| SC-7 | **Segunda leitura do dia** no mesmo poço substitui a primeira sem aviso nem prévia (a importação automática não pergunta) | `02:50-63`; `04:187` | Médio |
| SC-8 | **Latência:** sem leitura periódica, nada entra enquanto o operador não abre o SIGA e clica em reconectar | `00:75-77`, `00:122-129` | Médio (NL-18) |
| SC-9 | **Tamanho:** o espelho e cada backup diário carregam todas as fotos em base64; o espelho é regravado 3 s após **qualquer** alteração, de qualquer módulo | `00:169-189`; `00:282-290` | Médio (NL-07); piora com o tempo |
| SC-10 | **Dados pessoais e localização:** os originais ficam na pasta com os metadados do celular (podem ter GPS, aparelho, horário); a foto pode pegar pessoas ou placas; não há prazo de guarda | `ARQ` seção 3 (originais não são movidos); `AUD` (só a cópia interna perde metadados) | Médio (C, LGPD; DA-66) |
| SC-11 | **Cadeia de fornecimento do app:** o app está no GitHub Pages, fora do controle do TI; pode mudar sem homologação, e o repositório pode ser público | `README.md:51`; `AUD` | Médio (B05/B06, a confirmar) |
| SC-12 | **Avisos repetidos:** o aviso de foto sem leitura é controlado só em memória e reaparece a cada sessão | `00:246`, `00:259` | Baixo (NL-19) |
| SC-13 | **Hora do celular:** data e hora vêm do nome, isto é, do relógio do aparelho; um relógio errado registra leitura no dia errado | `02:17-21` | Baixo |

### 5.3 O que o Pulso precisaria para substituir (proposta, depende das perguntas G6 e SC1–SC7)
- **Captura pelo próprio Pulso** (página web para celular, mesma origem, mesmo login, sem app de loja): o técnico de campo entra
  com usuário próprio (perfil, ex.: `TECNICO_CAMPO`, como dado), escolhe o ponto **por ID** (lista do cadastro; opcionalmente por
  código impresso no ponto, pergunta SC6), digita o valor e tira a foto. O servidor grava autor, hora do servidor e hora do
  aparelho, e o valor passa pelo leitor único pt-BR.
- **Foto como anexo do servidor:** tipo conferido pelo conteúdo (JPEG/PNG), tamanho máximo, recompressão ou remoção de metadados no
  servidor, hash SHA-256 gravado com a leitura, nunca apagado (anulação com justificativa). **Onde guardar** é decisão técnica: no
  MySQL (entra na cópia diária atual, que é só `mysqldump`, `deploy/pacote-ti/backup/copia-seguranca.sh:39-41`) ou num volume
  próprio (precisa entrar na cópia cifrada e no teste de restauração). Vira ADR na F1.
- **Correção** de leitura com justificativa e trilha (antes/depois), sem reimportação que desfaça nada (não existe mais caixa de
  entrada).
- **Offline:** se o ponto não tem sinal, uma fila local no celular com envio posterior cria o risco SC-13 de novo; precisa de
  decisão (pergunta SC5).
- **Transição:** enquanto o SIGA Campo existir, uma importação única e conferida dos arquivos da pasta (com prévia, esquema e
  hash) para o histórico; depois, as caixas @SIGA são desligadas (na F4, quando a G7 disser quando).

---

## 6. ATIVA (requisições RQ e cotações CG do sistema de compras)

### 6.1 O que faz
- **Propósito:** acompanhar as requisições de compra da área (RQ) e suas cotações/pedidos (CG) exportados do sistema de compras,
  com prazo de atraso, listas por status, consulta da base histórica e envio de resumo por WhatsApp.
- **Usuários:** operador (importa, consulta, envia resumo), gestor (cobra atrasos); a fonte é o sistema de compras (comprador).
- **Entradas (CONFIG, `html/05:58-80`):**
  - Excel "base de Requisições e CGs" com abas RQ e CG (formato do modelo de planilha do sistema de compras), em modo mesclar ou
    "substituir a base inteira" (`12:89-158`);
  - Excel de "RQs pendentes" (Código/Hora/Data/Usuário/Tipo/Descrição/Unidade/Quantidade/Status/Cotação), que atualiza as
    pendências **e** a base de consulta (`12:160-223`);
  - descrição editada e histórico de acompanhamento por item (`10:155-172`, `10:249-265`) — **sem tela na v39.30** (NL-09).
- **Saídas:** tela de consulta com 5 filtros (código, descrição, status, cotação, usuário), até 300 resultados, SLA em dias e
  detalhe da CG (fornecedor, tipo, local, atividade, empresa, valor, saldo a pagar, 1º e 2º aprovador) (`12:246-359`,
  `html/06:2-14`, `html/06:139-142`); resumo e listas "Cotado" e "Em Cotação" (`10:361-390`); texto para WhatsApp
  (`10:298-353`); cartão e destaque na Home (`17:243-257`, `17:309`).

### 6.2 Regras (com origem)
| # | Regra | Origem | Observação / destino no Pulso |
|---|---|---|---|
| AT-R1 | Uma pendência por **CG**; sem CG, por `RQ:<número>` | `10:55`; `12:170-175` | |
| AT-R2 | Na importação, as linhas do mesmo grupo viram uma pendência: status, data, descrição e usuário da **primeira linha**; `itens` = nº de linhas | `12:189-196` | ambíguo quando as linhas têm status diferentes (pergunta AT2) |
| AT-R3 | Pendência importada **substitui** a anterior; descrição editada e histórico ficam numa chave separada e sobrevivem | `12:194-195`; `10:9`, `10:59-66` | |
| AT-R4 | Pendência que sai do arquivo **nunca é removida** | `12:189-196` | NL-10, pergunta AT5 |
| AT-R5 | **Atrasado** = status diferente de "8-Contratado" e de "3-Req. Reprovada" e **mais de 5 dias corridos** desde a data da RQ; "8-Contratado" = concluído; reprovada fica fora dos sinais | `10:80-91` (`10:87`); texto em `10:366` | prazo → parâmetro com vigência; dias corridos? (pergunta AT2) |
| AT-R6 | Dias em aberto = hoje − data da RQ, em dias inteiros | `10:68-73`; `12:232-238` | no Pulso, "hoje" entra como dado no núcleo (regra sem relógio) |
| AT-R7 | Consulta: SLA destacado quando não contratado e > 5 dias | `12:320`, `12:331` | mesmo parâmetro do AT-R5 |
| AT-R8 | Status conhecidos no código e na semente: 1-Requisitado, 2-Req. Aprovada, 3-Req. Reprovada, 4-Em Cotação, 5-Cotado, 8-Contratado | `10:51`, `10:85-86`, `10:300` | 6 e 7 não aparecem (pergunta AT3) → tabela de status como dado |
| AT-R9 | Um login fixo no código é **excluído** das pendências, "permanentemente" | `10:3-6`, `10:59-61` | a base de consulta não filtra (M05); regra → parâmetro (pergunta AT4) |
| AT-R10 | Ordem: data mais nova primeiro; no mesmo dia, número maior primeiro | `10:356-360`; `12:72-75` | |
| AT-R11 | Mescla da base de consulta: RQ por **código + descrição normalizada**; CG por código | `12:131-135` | NL-11 |
| AT-R12 | Código de CG válido: 2 ou 3 letras + 3 ou mais dígitos; linhas fora disso são descartadas | `12:82`, `12:110` | o código de RQ **não** é validado (C03) |
| AT-R13 | Cabeçalho procurado nas 25 primeiras linhas, por apelidos normalizados (sem acento, só letras e dígitos) | `12:11`, `12:33-53`, `12:57-67` | layout como dado de configuração (pergunta AT1) |
| AT-R14 | Datas: aceita Date, número de série do Excel entre 20.000 e 80.000, `AAAA-MM-DD` e `dd/mm/aa(aa)` | `12:13-30` | |
| AT-R15 | Abas achadas por nome ("rqs"/"rq"/"requis…", "cgs"/"cg"/"cotac…"/"pedido"); com uma aba só, ela é a de RQ | `12:95-97` | |
| AT-R16 | Consulta mostra no máximo 300 resultados; avisa quando a CG procurada é maior que a maior da base | `12:290-305` | apresentação |
| AT-R17 | Busca por CG também acha CG sem RQ ligada | `12:275-285` | |
| AT-R18 | WhatsApp: listas "Cotado — aguardando aprovação" e "Em Cotação — aguardando fornecedor", com dias em aberto e a última atualização | `10:298-353` | texto para copiar (DA-29: sem e-mail) |
| AT-R19 | Home: número de atrasadas; vermelho se mais de 10; destaca a mais antiga | `17:244-257`, `17:309` | limite → parâmetro |
| AT-R20 | Histórico de acompanhamento: data (texto dd/mm/aaaa), texto obrigatório, autor em texto livre; a "última" é a de maior data | `10:140-172` | autor deve ser o usuário logado (NL-20) |

### 6.3 Dados guardados
- `ativa_pendencias`: `[{rq, cg|null, status, data, desc, usuario (login do requisitante), itens}]` (`10:51`, `12:192-193`); a
  semente tem cerca de 70 pendências reais (`10:51`).
- `ativa_overrides`: `{ <CG ou RQ:n>: {desc, historico: [{data, texto, autor}]} }` (`10:9`, `10:24-36`).
- `consulta_rqcg_data`: `{rqs: [[código, data, usuário, descrição, quantidade, status, cotação]], cgs: [[código, fornecedor, data,
  tipo, local, atividade, empresa, valor, saldo, observação, aprov1, aprov2]], meta}` (`11:7-9`, `11:29-34`).
- **Volume:** a semente embutida (`dados/consulta-rq-cg-seed.js`, 1,7 MB numa linha) tem 9.581 linhas de RQ e 2.220 CGs, de 2019
  a meados de 2026, com dezenas de logins distintos de requisitantes e aprovadores (contagem feita nesta leitura; a auditoria
  cita 72 logins e 650 fornecedores, A06).

### 6.4 Achados e como evitar
| Achado | Onde | Como evitar no Pulso |
|---|---|---|
| **C03** código RQ/CG e quantidade sem escape | `12:192`; `10:225,279,290,372,383`; `12:55`, `12:327` | `el()`; RQ `^RQ\d+$`, CG pelo padrão do cadastro; quantidade numérica ou nula |
| **C04** `escapeHtml` em atributo | `12:326`; `10:280` | atributos por `setAttribute` (SIGA-AUD-001/002) |
| **C06** `onclick` com texto interpolado | `12:322` (o `replace` não faz nada); `10:202-203,232-233,282,292` | `addEventListener` com o objeto (SIGA-AUD-002) |
| **A02** SheetJS 0.18.5 lendo planilha externa | `12:94`, `12:165` | hoje "não se aplica" no Pulso; com a ATIVA **passa a se aplicar**: leitura de planilha só no servidor, SheetJS CE da linha já auditada, limite de tamanho e de linhas, `npm audit` no CI, teste com arquivo malicioso |
| **A06** dados pessoais embutidos | `dados/consulta-rq-cg-seed.js`; `10:51`; `10:6` | nada real no Git; a base entra pela tela na homologação; fixtures com códigos fictícios |
| **M02** chave dinâmica sem filtrar `__proto__` | `10:165`, `10:260` | só campos da rota; `Map`/tabela |
| **M05** exclusão "permanente" não aplicada à consulta | `10:3-6` × `11`/`12` | filtro no servidor, por parâmetro, aplicado na importação e na consulta; e regra de guarda (DA-66) |
| **M09** leitores de número | `12:55` | leitor único (NL-12) |
| **B02** `window.open` sem `noopener` | `10:325`, `10:352` | sem janela nova (SIGA-AUD-004); texto pronto para copiar |
| **A07** descrição e histórico sem autor | `10:160-172`, `10:257-265` | trilha + autor = usuário logado |

---

## 7. ATA (atas de reunião e pendências)

### 7.1 O que faz
- **Propósito:** registrar temas de reunião (nome, data e horário, participantes), os itens deliberados (nº, detalhamento,
  responsável, prazo, status manual) e o histórico de retorno de cada item, para cobrar pendências.
- **Usuários:** operador e gestor.
- **Entradas:** "+ Novo tema", "+ Novo item", "+ atualização" (`19:311-383`); importação do Excel da ata, aba "Table 1"
  (`19:503-613`, `html/05:81-88`).
- **Saídas:** lista de temas com sinais (temas, itens, sem retorno, retorno recente) e filtros por responsável, situação e busca
  (`19:241-501`); Excel `SIGA-ATA-cronograma-<data>.xlsx` com as abas "Cronograma ATA" e "Resumo por tema" (`19:170-239`).
  **Não gera a ata em si** (documento), só acompanha.

### 7.2 Regras (com origem)
| # | Regra | Origem | Observação |
|---|---|---|---|
| AA-R1 | Situação do item: "retorno recente" se a última atualização tem até **14 dias**; senão, ou sem histórico, "sem retorno" | `19:113`, `19:133-139` | parâmetro |
| AA-R2 | Última atualização = a de maior data reconhecível; senão a última da lista | `19:115-123` | |
| AA-R3 | Datas aceitas: `AAAA-MM-DD`, `dd/mm/aa(aa)`, e `dd/mm` **no ano corrente** | `19:91-105` (`19:101-102`) | NL-13 |
| AA-R4 | Status manual: vazio, Hoje, Pendente, Em andamento, Feito, Concluido (independente da situação) | `19:412`, `19:480-487` | lista como dado (pergunta AA2) |
| AA-R5 | Nº do item novo = maior nº + 1 | `19:344` | |
| AA-R6 | Tema exige nome; item exige detalhamento; atualização exige texto | `19:313`, `19:340`, `19:378` | |
| AA-R7 | Importação: aba "Table 1" (ou a primeira); título sem o prefixo de "ata de reunião / minuta de ações"; "Data e horário" e "Participantes" nas 6 primeiras linhas; cabeçalho é a linha com "detalhamento"; cada coluna extra do cabeçalho vira uma data de histórico | `19:514-566` | layout (pergunta AA4) |
| AA-R8 | Mescla: tema pelo nome (sem maiúsculas); item pelo **mesmo nº ou mesmo texto**; histórico sem repetir (data + texto); responsável e texto são sobrescritos | `19:575-600` | NL-13 |
| AA-R9 | Resumo do item no Excel: rótulo em maiúsculas antes de " - "/" — " (4 a 45 caracteres), senão até ~70 caracteres na última palavra | `19:156-168` | |
| AA-R10 | Excel: "sem retorno" primeiro, depois por tema | `19:205-210` | |
| AA-R11 | Remover tema (com todos os itens) ou item: `confirm()` e exclusão definitiva | `19:322-358` | proposta: arquivar com justificativa |

### 7.3 Dados guardados
- `ata_temas`: `[{id: "tema_<epoch>", nome, dataReuniao (texto livre), participantes (texto livre), itens: [{id, num, texto,
  responsavel (texto), prazo (texto livre: "Imediato", "Até segunda-feira"...), statusManual, historico: [{data (texto), texto,
  autor (texto)}]}]}]` (`19:316`, `19:345`, `19:379`).
- A semente (`19:20-89`) traz 3 atas reais, com nomes de pessoas e assuntos comerciais (A06).

### 7.4 Achados e como evitar
| Achado | Onde | Como evitar |
|---|---|---|
| **C04** `escapeHtml` em atributo `value` | `19:253`, `19:430` | `setAttribute` |
| **C06** ids em `onclick` | `19:429-468` (ids gerados, menor risco) | `addEventListener` |
| **A02** SheetJS lendo Excel externo | `19:513` | idem ATIVA |
| **A06** atas com nomes no código | `19:20-89` | nada real no Git |
| **A07** sem trilha; autor em texto livre | `19:370-383` | trilha + usuário logado (NL-20) |
| **B08** `alert`/`confirm` | `19:313,325,340,354,378` | diálogos próprios com motivo |
| **C (LGPD)** participantes e responsáveis são dados pessoais; assuntos podem ser confidenciais | `19:316` | perfil e, se preciso, permissão por tema (pergunta AA1); guarda pela DA-66 |

---

## 8. Home (painel inicial)

- **O que faz:** saudação, data, 5 cartões (Cloro, Hidrômetro, ATIVA, Energia, Rateios), dica do dia e destaques
  (`17:204-314`, `html/01:1-78`).
- **Regras:**
  - Cloro: valor e status da última leitura (`17:214-226`);
  - Hidrômetro: soma do consumo **gravado** da última data (`17:228-241`; NL-02); selo "Ver observações" se qualquer leitura tiver
    observação (`17:237-238`);
  - ATIVA: nº de atrasadas, vermelho acima de 10, a mais antiga (`17:244-257`);
  - destaques: cloro fora da faixa, poços com observação, RQ mais atrasada (`17:305-313`);
  - dica do dia: rotação de 8 textos pelo dia do ano (`17:291-302`). Duas dicas citam funções sem tela na v39.30: "motivo" de RQ
    atrasada e descrição editável de contratadas (`17:294`, `17:297`; NL-09).
- **Achados:** C02 e C03 também passam pela Home (`17:222`, `17:250`, `17:280-288`, `17:311-312` com `innerHTML`).
- **No Pulso:** painel por perfil, só com módulos que o usuário pode ver (o menu já segue `/api/usuarios/me`).

---

## 9. Legados ocultos que ainda executam

### 9.1 OPS — ocorrências / ordens de serviço
- **O que fazia:** registro de serviços, materiais, avisos e agendamentos (`01:8-13`), com id `OS-NNNN` (`01:196`), status
  aberto → em andamento → concluído (`01:14-15`, `01:242-250`), 5 fases do "ciclo de vida" mapeadas ao status (`01:18-46`),
  classificação (Elétrica, Hidráulica, Estrutural, Limpeza, Jardinagem, Segurança, Logística, Administrativo, Outros;
  `html/02:16-26`) e tipo de ação (8 tipos, `01:227`). Tinha Kanban (`02:317-344`), painel executivo com alfinetes no mapa do
  empreendimento por janela de 24 h/48 h/7/30 dias (`01:475-578`), relatório em texto para WhatsApp (`01:599-650`) e um
  **importador de conversa exportada do WhatsApp** que quebra mensagens, separa atividades numeradas e classifica por
  palavras-chave (`02:346-541`).
- **Regras com origem:** urgência pelos dias desde a origem: ≥ 5 crítico, ≥ 3 atenção (`02:263-269`); classificação e ação por
  expressões regulares (`02:281-304`); categoria da mensagem por palavras (`02:395-413`); "concluído" se o texto tem
  "realizado/concluído/…" (`02:409`); mídia adjacente do mesmo remetente (`02:368-377`); responsável a partir do remetente
  tirando prefixo de empresa (`02:500-504`); local no mapa por palavras-chave, inclusive nomes de clientes (`01:427-439`);
  "concluídos hoje" conta pela **data de criação** (`01:415`, `01:614`; NL-14).
- **Constantes de negócio no código:** área em m² por grupo e por cliente, "guardada para uso futuro" (`01:441-447`) — duplica o
  cadastro de áreas do ABL; coordenadas do mapa (`01:425-439`).
- **Dados:** chave `ocorrencias` = `{entries, counter}` (`01:85-109`), **fora do backup e do espelho** (`17:18-19`; NL-15).
- **Ainda executa na carga:** `loadData`, `seedIfEmpty` (semente com nomes reais de pessoas e locais, `02:543-588`),
  `cleanupExisting`, `backfillAcao` e `persist` (`20:363-371`) — achado **B07**. Também A06 (semente), C04 (`01:595`), B08.
- **Na fase 2:** só se o negócio quiser de volta (pergunta OP1). Se voltar, é um módulo próprio (manutenção/ordens de serviço) e
  o importador de WhatsApp precisa de decisão de LGPD (remetentes, telefones) — pergunta OP2.

### 9.2 Cronograma de Implementação
- **O que fazia:** compromissos ligados a uma "Checklist Mestre" de implantação da Associação com 50 atividades em 12 categorias
  (comunicação, contábil/fiscal, contratos, financeiro, jurídico, RH, rateio e cobrança, segurança, seguros, TI, ativos), cada uma
  com criticidade e responsável **nomeado no código** (`20:5`).
- **Regras:** situação: concluído; sem prazo; atrasado se o prazo passou; atenção até 3 dias; senão no prazo (`20:44-52`);
  origem (E-mail, Reunião, WhatsApp, Telefone, Outro) e status (Não iniciado, Em andamento, Aguardando terceiro, Bloqueado,
  Concluído) (`html/09:69-73,110-124`); rascunho a partir de e-mail colado (lê "De/From" e "Assunto/Subject") (`20:234-260`);
  ordem: concluídos por último, sem prazo depois, prazo crescente (`20:276-286`); Excel (`20:326-359`).
- **Dados:** `cronograma_items` (fora do backup, `17:18-19`). Sem semente (`20:21-25`).
- **Achados:** A06 (nomes na checklist), C04 (`20:80`).
- **Na fase 2:** provavelmente fora (é um projeto de implantação, não uma rotina). Pergunta OP1.

---

## 10. Configuração, backup e controle de versão

- **Configuração** (`html/05`): pasta @SIGA, backup e as 5 importações manuais (Cloro JSON, Hidrômetro JSON, ATIVA base, ATIVA
  RQs, ATA Excel). No Pulso não há pasta: cada importação fica na tela do próprio módulo, com permissão própria, prévia no servidor
  e trilha.
- **Backup:** substituído pela cópia diária cifrada do TI e pelo teste de restauração (M13, A10). Atenção: se as fotos ficarem
  fora do banco, a cópia atual (só `mysqldump`) não as cobre (seção 5.3).
- **Controle de versão** (`05:1-174`): versão, data e histórico dentro do código. No Pulso já é a tag aprovada e o `VERSAO.txt`
  do pacote (M01).

---

## 11. Problemas encontrados nesta leitura que não estão entre os 41 da auditoria

(IDs `NL-xx`, "nova leitura", para não confundir com o roteiro N1–N13 do rateio.)

| ID | Problema | Origem | Efeito |
|---|---|---|---|
| NL-01 | A correção da leitura do hidrômetro tira tudo que não é dígito antes de `parseInt`; como o campo devolve o número com ponto decimal (`04:59`), uma leitura com uma casa decimal fica **10 vezes maior** | `09:585`; `04:57-60` | consumo errado em toda a cadeia do poço |
| NL-02 | Dois cálculos de consumo diário: o gravado (diferença simples, sem dividir pelos dias) e o do painel (dividido pelos dias, com virada e filtros). A tabela, o gráfico antigo e a Home usam o gravado | `09:593-602`, `09:662-673` × `09:72-102`; `17:231-235`; `09:392` | após um fim de semana, a tabela mostra 3 dias como 1 |
| NL-03 | Reprocessamento da caixa de entrada (outro computador, navegador limpo ou arquivo com data de modificação nova) duplica fotos de cloro e desfaz correções do hidrômetro | `00:235`, `00:245`, `00:257`; `02:29-41`, `02:51`; `09:642-646` | correção perdida sem aviso |
| NL-04 | A faixa do cloro não tem vigência: mudar a faixa muda o status de todas as leituras antigas, inclusive as já reportadas | `03:197`, `03:246-253` | histórico de conformidade reescrito |
| NL-05 | O ponto de coleta do cloro só existe na observação (texto livre); médias, conformidade e alertas misturam todos os pontos | `02:31`; `html/03:58`; `03:263-289` | não dá para saber qual ponto está fora |
| NL-06 | Nome de ponto fora do padrão na foto do hidrômetro cria um poço novo | `02:47-48`; `08:130-132` | poço fantasma no painel |
| NL-07 | O espelho `SIGA-dados.json` e cada backup diário levam todas as fotos em base64; o espelho é regravado após qualquer alteração | `00:169-189`, `00:282-290` | arquivo cresce sem limite; sincronização lenta |
| NL-08 | O backup promete 2 arquivos (JSON + Excel da ATIVA), mas só gera o JSON | `html/05:16`; `17:124`; `17:42-79`; `17:81-108` | o operador acha que tem uma cópia legível que não tem |
| NL-09 | ATIVA: atrasadas com histórico de acompanhamento, contratadas com descrição editável, sinais e gráfico por usuário existem no código, mas nenhum elemento de tela os recebe e `renderAtivaAll` não os chama | `10:93-296`; `10:361-390`; `html/06` | o histórico gravado não é visível; a Home e o guia ainda prometem a função (`17:294`, `html/01:70`) |
| NL-10 | ATIVA: pendência que sai do arquivo nunca sai do SIGA, com o último status | `12:189-196` | atrasos "eternos" na contagem |
| NL-11 | ATIVA: a base de consulta mescla RQ por código + descrição; se a descrição muda no sistema de compras, a linha duplica | `12:131-133`, `12:199-205` | resultados repetidos |
| NL-12 | ATIVA: `sigaNum` apaga todos os pontos antes de trocar a vírgula: "1.5" vira 15; é um quarto leitor de números, além dos três do M09 | `12:55` | quantidade/valor errados quando vêm como texto |
| NL-13 | ATA: `dd/mm` vira data do ano corrente (erro na virada do ano); a importação do Excel não tem prévia, diferente das outras; a mescla por "mesmo nº **ou** mesmo texto" pode fundir itens diferentes | `19:101-102`; `19:503-613`; `19:587` | histórico no item errado |
| NL-14 | OPS: "concluídos hoje" conta pela data de criação, não de conclusão | `01:415`, `01:614` | relatório diário errado |
| NL-15 | `ocorrencias` e `cronograma_items` estão fora do backup e do espelho | `17:18-19`; `00:171` | dados perdidos ao trocar de computador |
| NL-16 | CSV do cloro sem aspas: observação com vírgula ou quebra de linha desloca as colunas | `03:776-778` | arquivo ilegível (além do B05) |
| NL-17 | Cloro: apagar leitura sem confirmação; "apagar todos os dados" sem cópia nem trilha | `03:566`, `03:706-710`, `03:783-789` | perda de registro de qualidade da água |
| NL-18 | A caixa de entrada só é lida ao abrir/reconectar/sincronizar à mão; não há leitura periódica | `00:122-129` | leituras paradas na pasta |
| NL-19 | O aviso de foto sem leitura reaparece a cada sessão (controle só em memória) | `00:246`, `00:259` | ruído no registro |
| NL-20 | "Autor" das atualizações (ATIVA, ATA) é texto livre | `10:163`, `19:377` | autoria não confiável |
| NL-21 | Consumo arredondado a 2 casas na importação e não arredondado na correção | `09:667` × `09:597` | o mesmo dado dá números diferentes |
| NL-22 | Cloro: foto com mesma data, minuto e valor de outra leitura (de outro ponto) é anexada à leitura errada | `02:21`, `02:29` | evidência no ponto errado |

---

## 12. Os 41 achados da auditoria por módulo da fase 2

| Módulo | Achados que tocam o módulo | Situação no Pulso hoje (rastreabilidade) e o que a fase 2 precisa manter |
|---|---|---|
| Caixas @SIGA / SIGA Campo | C01, C02, C05, A04, A09, A10, B01, M13, M15 | evitados por desenho (não há pasta nem caixa); a fase 2 **não pode** recriar uma caixa por pasta; a captura vem pela API (SIGA-AUD-001/006) |
| Cloro | C02, A04, A07, A08, B05, M07, M12 | manter SIGA-AUD-001, CSV-TC, trilha (F37), parâmetros com vigência (E1) |
| Hidrômetro | C01, A04, A07, M07, M09 | idem + leitor único (PTBR-TC) |
| ATIVA | C03, C04, C06, A02, A06, M02, M05, M09, B02 | **A02 deixa de ser "não se aplica"**: reabrir na rastreabilidade quando houver leitura de planilha externa; M05 depende da DA-66 |
| ATA | C04, C06, A02, A06, A07, B08 | idem ATIVA para A02 |
| Home | C02, C03 | `el()` |
| OPS / Cronograma | B07, A06, C04, M15, B08 | não migrar código legado; se o negócio quiser o OPS, é módulo novo |
| Todos | A08, A11, A12, M03, M11, B06 | A11 vira aceite contra o oráculo também para as regras de Facilities (consumo diário, conformidade, atraso); A12 continua em aberto (DA-67) |

O teste `tests/unit/siga-auditoria.test.js` (SIGA-AUD-001 a 007) vale para as telas novas sem mudança; a rastreabilidade
(`docs/auditoria/siga-41-rastreabilidade.md`) precisa de uma coluna ou seção "fase 2" ao fim de cada entrega.

---

## 13. Esboço de modelo de dados e catálogo de parâmetros (proposta para o plano)

Convenções iguais às do rateio: `id` numérico, `criado_em`/`criado_por`, vigência por competência ou data, nada apagado
(anulação com justificativa), trilha append-only, cliente por ID.

| Tabela | Campos principais | Por quê |
|---|---|---|
| `locais` | código, nome, tipo (ponto de cloro, poço, área), grupo (G1/G2/G3), cliente_id (opcional), ativo | resolve NL-05, NL-06; o ponto deixa de ser texto |
| `medidores` | local_id, modelo, nº de dígitos do mostrador, casas decimais, vigência (troca de medidor) | resolve a virada heurística (HD-R7) |
| `leituras_cloro` | local_id, data, hora, valor mg/L (decimal exato), autor, origem (tela, campo, importação), situação (válida, a conferir, anulada), justificativa | CL-R* |
| `leituras_hidrometro` | medidor_id, data, leitura m³ (decimal exato), autor, origem, situação, justificativa | HD-R* |
| `anexos` | entidade, entidade_id, tipo, tamanho, sha256, armazenamento, autor, criado_em | fotos com hash (SC-1, SC-10) |
| `ativa_requisicoes`, `ativa_cotacoes`, `ativa_acompanhamentos`, `ativa_importacoes` | linhas importadas com o arquivo de origem (hash), status, datas; acompanhamento com autor | AT-R* |
| `ata_temas`, `ata_itens`, `ata_atualizacoes` | itens com responsável (usuário ou texto, pergunta AA3), prazo (data ou texto), status | AA-R* |

Parâmetros com vigência (chaves de exemplo; valores do SIGA entre parênteses, todos **a confirmar**):
- `cloro.faixa_min` (0,20) e `cloro.faixa_max` (2,00), talvez por local (`03:88`);
- `cloro.janela_media_dias` (7), `cloro.janela_alertas_dias` (30), `cloro.intervalo_sem_leitura_dias` (3),
  `cloro.conformidade_normal_pct` (95), `cloro.conformidade_atencao_pct` (80) (`03:283`, `03:515`, `03:523`, `03:320`);
- `hidro.tarifa_m3` (sem valor padrão), `hidro.meta_dia[medidor]`, `hidro.fator_alerta_media` (1,5),
  `hidro.intervalo_sem_leitura_dias` (3), `hidro.janela_fora_sequencia_dias` (60) (`09:138`, `09:16`, `09:289`, `09:296`,
  `09:299`);
- `ativa.prazo_atraso_dias` (5), `ativa.status_concluido` (8-Contratado), `ativa.status_reprovado` (3-Req. Reprovada),
  `ativa.usuarios_excluidos` (um login), `ativa.limite_alerta_painel` (10) (`10:85-87`, `10:6`, `17:251`);
- `ata.dias_retorno_recente` (14) (`19:113`).

Mudança de parâmetro vai pela fila (quem pede não aprova), como no rateio. **Ponto a decidir:** leitura e correção de leitura não
são parâmetro; a proposta é justificativa + trilha (como os ajustes do rateio), sem fila, para não travar a operação diária
(pergunta G4).

---

## 14. Perguntas ao negócio (numeradas, por módulo)

### Gerais (G)
- **G1.** Quais módulos entram na fase 2: Cloro, Hidrômetro, ATIVA, ATA? O OPS (ocorrências) e o Cronograma de Implementação,
  descontinuados no SIGA (`03:23-26`), voltam ou ficam de fora?
  **Respondida pelo Tadeu (06/11/2026): tudo dentro do Pulso, mesmo login e menu.** Quais módulos estão de fato em uso (e,
  com isso, a OP1) vai para a reunião de 06/11 (seção 0.1).
- **G2.** Quem usa cada módulo? Há técnico de campo com usuário próprio? Quais perfis novos (como dado) e quais ações (ver,
  lançar, corrigir, importar, aprovar parâmetro)?
- **G3.** O histórico do SIGA (leituras, fotos, base de compras, atas) deve ser migrado? A partir de que data? As fotos antigas
  também?
- **G4.** Correção ou anulação de leitura: basta justificativa + trilha, ou precisa de aprovação de outra pessoa (como os
  parâmetros)?
- **G5.** LGPD (liga à DA-66): por quanto tempo guardar fotos, atas (nomes de participantes) e a base de compras (logins de
  requisitantes e aprovadores, desde 2019)?
- **G6.** (para o TI) O servidor do Pulso será acessível pelo celular no campo (Wi-Fi corporativo, VPN, internet)? Sem isso a
  captura em campo não substitui o SIGA Campo.
- **G7.** Por quanto tempo o SIGA e o Pulso convivem nesses módulos, e quem decide o desligamento das caixas @SIGA?
- **G8.** Esses módulos ficam no Pulso (mesmo login, mesmo menu) ou num sistema separado?
  **Respondida pelo Tadeu (06/11/2026): no Pulso, mesmo login e mesmo menu.**

### Cloro (C)
- **C1.** Qual a base da faixa 0,20–2,00 mg/L (`03:88`): norma, contrato, laudo? É a mesma para todos os pontos? Quem pode mudar,
  e a mudança vale só daqui para frente?
- **C2.** Qual a lista oficial de pontos de coleta, com código, e a frequência esperada por ponto (todo dia, dias úteis, por
  turno)?
- **C3.** Médias e conformidade devem ser por ponto, gerais, ou ambas? (Hoje são gerais, `03:263-289`.)
- **C4.** Medição sem valor legível (foto ruim): registrar como "sem leitura" com motivo, ou não registrar?
- **C5.** Os limites dos alertas (3 dias sem leitura, 95% e 80% de conformidade, mais de 3 fora da faixa; `03:523`, `03:320`,
  `03:670`) estão certos? O "a conferir" pode virar um campo marcado pelo operador em vez de palavras na observação (`03:520`)?
- **C6.** Quando a leitura sai da faixa, há ação obrigatória (nova medição, aviso a alguém, registro da correção)?
- **C7.** O PMBOK fala em importar cloro por Excel (RF01, CT04), mas o código só importa JSON. Existe essa planilha? Qual o layout?
- **C8.** Pode existir "apagar leitura" ou "apagar tudo" (`03:706`, `03:783`)? Proposta: só anular, com justificativa.
- **C9.** Há relatório oficial exigido (por exemplo, para vigilância sanitária ou para o cliente)? Formato e periodicidade?
- **C10.** O colorímetro é um só? A calibração precisa ser registrada?

### Hidrômetro (H)
- **H1.** Lista de poços e medidores: nº de dígitos do mostrador, casas decimais e o que fazer na troca de medidor.
- **H2.** Qual é o consumo diário oficial: dividido pelos dias do intervalo (`09:86-100`) ou a diferença simples (`09:597`)?
- **H3.** Leitura "suspeita" hoje é detectada pela palavra "suspeit" na observação e sai do cálculo (`09:75`). Pode virar uma
  marca explícita?
- **H4.** Leitura menor que a anterior (sem virada): bloquear na entrada, ou aceitar e ignorar no cálculo como hoje (`09:77-84`)?
- **H5.** De onde vem a tarifa R$/m³ (`09:138`)? Muda com o tempo? O custo é só informativo ou vai virar cobrança (um rateio de
  água)?
- **H6.** Quem define as metas diárias por poço (`09:16-22`) e a partir de quando valem?
- **H7.** Os alertas (1,5 × a média de 30 dias, 3 dias sem leitura, 60 dias para fora de sequência; `09:289`, `09:296`,
  `09:299`) estão certos?
- **H8.** Só os 4 poços, ou há outros medidores de água a acompanhar (concessionária, por cliente)?
- **H9.** Pode haver mais de uma leitura por poço no mesmo dia? Hoje a última substitui (`09:569`).
- **H10.** Há algum limite legal ou de outorga de captação a acompanhar no painel?

### SIGA Campo (SC)
- **SC1.** Onde está o código do SIGA Campo, quem mantém e se o repositório é público.
- **SC2.** O valor no nome da foto (`_L…`) é digitado pelo técnico ou lido do visor pelo app?
- **SC3.** Como a foto chega à pasta @SIGA (compartilhar para o OneDrive de quem?) e quantos técnicos usam.
- **SC4.** O celular é corporativo?
- **SC5.** Existe ponto sem sinal de celular/Wi-Fi? A captura precisa funcionar sem rede?
- **SC6.** É preciso provar presença no ponto (código impresso no ponto, localização)?
- **SC7.** Os originais da pasta @SIGA podem ser apagados depois da migração? Por quanto tempo guardar?

### ATIVA (AT)
- **AT1.** O sistema de compras tem relatório agendado ou API, em vez de Excel manual? Quais são os layouts oficiais das duas
  planilhas (base RQ/CG e RQs pendentes)? (Mesma situação da DA-28.)
- **AT2.** Atraso = mais de 5 dias corridos desde a data da RQ, para qualquer status que não seja contratado ou reprovado
  (`10:87`)? Deveria ser por status (ex.: tempo em cotação) ou em dias úteis? Se as linhas de uma CG têm status diferentes, qual
  vale (`12:190-193`)?
- **AT3.** O que são os status 6 e 7 (não aparecem)? "8-Contratado" encerra?
- **AT4.** Por que um login é excluído "permanentemente" (`10:3-6`)? A regra é por pessoa, por área ou por tipo de requisição? Vale
  também para a consulta?
- **AT5.** RQ que sai do arquivo exportado: some, fica como "encerrada", ou fica como está (`12:189-196`)?
- **AT6.** O acompanhamento (motivo do atraso, descrição editada), que está no código e sem tela na v39.30 (NL-09), deve voltar?
- **AT7.** Manter o texto pronto para WhatsApp (copiar e colar)?
- **AT8.** Quem pode ver valores, saldo e aprovadores das CGs?
- **AT9.** Migrar a base histórica desde 2019, ou só o período em aberto?
- **AT10.** O vermelho na Home acima de 10 atrasadas (`17:251`) está certo?

### ATA (AA)
- **AA1.** Quem cria e edita atas? Há atas confidenciais que exigem permissão por tema?
- **AA2.** Lista oficial de status (hoje tem "Feito" e "Concluido", `19:412`) e o prazo de 14 dias para "retorno recente"
  (`19:113`).
- **AA3.** Responsável: texto livre ou usuário do sistema? Prazo: data ou texto ("Imediato")?
- **AA4.** O Excel "Table 1" (`19:514`) é o modelo oficial? A mescla por nº ou texto (`19:587`) pode continuar?
- **AA5.** Excluir tema/item pode existir, ou só arquivar?
- **AA6.** O sistema precisa **gerar** a ata (PDF) ou só acompanhar as pendências?

### OPS e Cronograma (OP)
- **OP1.** Confirmar que não entram. Se entrarem, os dados `ocorrencias` e `cronograma_items` estão só no navegador do operador
  (fora do backup, `17:18-19`) e precisam ser exportados antes do desligamento.
- **OP2.** Se o OPS voltar: o importador de conversa do WhatsApp (`02:346-541`) continua? (Traz nomes e horários de remetentes.)

### Home e configuração (HM, CF)
- **HM1.** Quais indicadores o gestor quer na tela inicial, e por perfil?
- **CF1.** (para o TI) Quem tem escrita na pasta @SIGA hoje?
- **CF2.** Alguém além do SIGA usa os arquivos que ele grava na pasta (Rateios, Atas, Ativa, Relatorios; `00:142-151`)?

---

## 15. Proposta de entregas da fase 2

Mesma disciplina do rateio, em cada entrega: branch `feature/fN-...` → plano da entrega no 1º commit (`docs/planos/fN-....md`) →
código + testes (unitários, integração no MySQL `pulso_test_*`, E2E, aceite contra o oráculo do SIGA quando houver regra de cálculo)
→ `npm run ci` verde → revisão independente (outro agente) → Trilha A–K em `docs/auditoria/fN.md` → atualização da
rastreabilidade dos 41 → **aprovação explícita do Bruno** → merge → tag `checkpoint/fN-approved`. Toda migration preserva dados
(DA-50) e tem teste sobre base preenchida. Nenhuma entrega começa sem aprovação da anterior.

**Escolhido pelo Bruno (06/11/2026):** (1) a **migração do histórico é por módulo**: cada entrega F2–F6 traz a importação
conferida do backup JSON do SIGA do seu módulo (lista permitida de chaves, esquema, contagens e somas conferidas, relatório de
rejeições, fotos antigas como anexos com hash), com roteiro e pacote de homologação, em vez de uma F8 grande no fim; (2) a **F4
fica adiada até a resposta da G6**: o Cloro e o Hidrômetro rodam com lançamento na tela pelo operador, e o SIGA Campo continua
no SIGA até a decisão. A ordem abaixo é ajustada depois da reunião de 06/11 (seção 0.1).

| Entrega | Conteúdo | Depende de | Por que nesta posição |
|---|---|---|---|
| **F1 — Base comum de Facilities** | cadastro de locais (pontos de cloro, poços) e medidores com vigência; anexos (ADR: banco × volume, hash, tipo, tamanho, metadados, cópia e restauração); perfis e ações novos como dado; parâmetros de Facilities no catálogo; modelo de "anular com justificativa"; extensão do oráculo (`scripts/oraculo/`) para `03`, `09`, `10`, `19` | G1, G2, G4, G5; ADR de anexos | tudo depois usa ponto por ID, anexo e parâmetro; é o equivalente da E1 |
| **F2 — Cloro** | lançamento na tela, painel (CL-R6 a R13), alertas, tabela, CSV, faixa com vigência, correção/anulação com trilha; migração do histórico do Cloro | F1; C1–C9; G3 | menor módulo, valor regulatório, valida a base sem depender do campo |
| **F3 — Hidrômetro / Poços** | leituras, uma regra de consumo diário (H2), virada pelo cadastro do medidor, metas e tarifa com vigência, painel e alertas; aceite contra `hdDailyPoco` (`09:72-102`) como oráculo; migração do histórico do Hidrômetro | F1; H1–H9; G3 | mesmo padrão do Cloro, com mais cálculo; corrige NL-01/02/21 |
| **F4 — Captura em campo (ADIADA até a G6)** | página para celular (técnico de campo) para Cloro e Hidrômetro, com foto como anexo; importação única e conferida dos arquivos da pasta @SIGA; fim das caixas por pasta | F2, F3; **G6 (rede)**, SC1–SC7, G7 | maior risco (rede, celular, offline); só faz sentido com os módulos de destino prontos; entra na ordem quando a G6 for respondida |
| **F5 — ATIVA** | importação das planilhas do sistema de compras no servidor (esquema, limite, prévia, hash do arquivo), pendências e prazo de atraso, acompanhamento com autor, consulta, texto para WhatsApp; migração da base histórica (AT9) | F1; AT1–AT10; G3; reabre A02 | independente do campo, mas depende de layout externo (como a DA-28) e de LGPD |
| **F6 — ATA** | temas, itens, atualizações com autor, filtros, Excel de acompanhamento, importação do modelo "Table 1" com prévia; migração do histórico das atas | F1; AA1–AA6; G3 | baixo risco e baixo acoplamento; pode subir para depois da F2 se o gestor priorizar |
| **F7 — Painel inicial e relatórios** | Home por perfil (cartões dos módulos visíveis), destaques, relatórios consolidados | F2–F6; HM1 | só faz sentido com os módulos prontos |
| ~~F8 — Migração do histórico e desligamento~~ | **retirada (Bruno, 06/11/2026):** a migração vai por módulo, dentro de cada F2–F6; o desligamento de cada módulo no SIGA segue a G7 | — | — |

**Alternativa ainda aberta (decidir depois da reunião de 06/11):**
- **ATA antes do Hidrômetro** (F6 → posição 3): entrega valor rápido ao gestor e não depende de nenhuma decisão técnica difícil.

**Já decididas (Bruno, 06/11/2026):** migração por módulo (no lugar da F8) e F4 adiada até a G6 (ver acima).

**Riscos da fase (para o plano):** rede do celular (G6); layouts do sistema de compras (AT1); dados pessoais em fotos, atas e na
base de compras (G5, DA-66); armazenamento e cópia das fotos (ADR da F1); segundo mantenedor (DA-67) com um sistema maior.

---

## 16. Resumo dos módulos e do que foi lido

**Módulos encontrados fora dos 5 rateios:** Home (painel), Cloro, Hidrômetro/Poços, ATIVA (pendências + consulta RQ/CG),
ATA, Configuração (pasta @SIGA, backup, importações manuais), Controle de versão, SIGA Campo (externo, só pelo nome das fotos),
e dois legados ocultos que ainda executam: OPS (ocorrências, Kanban, mapa, relatório, importador de WhatsApp) e Cronograma de
Implementação.

**Arquivos lidos (linhas):**

| Arquivo | Linhas | Tamanho | Leitura |
|---|---|---|---|
| `src/js/00-armazenamento-pasta-siga.js` | 380 | 20,5 KB | inteiro |
| `src/js/01-nucleo-ops.js` | 672 | 27,1 KB | inteiro |
| `src/js/02-fotos.js` | 603 | 32,9 KB | inteiro |
| `src/js/03-cloro.js` | 797 | 44,0 KB | inteiro |
| `src/js/04-sinaleiros-conferencia.js` | 199 | 13,7 KB | linhas 1-110 e 150-199 |
| `src/js/05-controle-versao.js` | 174 | 20,5 KB | linhas 1-60 |
| `src/js/08-hidrometro.js` | 254 | 12,4 KB | inteiro |
| `src/js/09-hidrometro-dashboard.js` | 739 | 42,2 KB | inteiro |
| `src/js/10-ativa.js` | 392 | 28,1 KB | inteiro |
| `src/js/11-ativa-consulta.js` | 37 | 1,6 KB | inteiro |
| `src/js/12-ativa-leitura-excel.js` | 364 | 22,3 KB | inteiro |
| `src/js/17-home-backup.js` | 316 | 16,7 KB | inteiro |
| `src/js/19-ata.js` | 614 | 31,6 KB | inteiro |
| `src/js/20-inicializacao.js` | 413 | 26,5 KB | inteiro |
| `src/js/dados/consulta-rq-cg-seed.js` | 1 | 1,7 MB | só contagens (linhas, colunas, período), sem exibir dados |
| `src/html/00, 01, 03, 04, 05` | 61 + 78 + 115 + 68 + 90 | — | inteiros |
| `src/html/06-ativa.html`, `09-ata.html`, `02-ops-legado.html`, `10-documentos-pdf.html` | 160, 166, 1.861, 53 | — | estrutura (ids, campos, opções) |
| `README.md`, `docs/ARQUITETURA.md`, `docs/MODULOS.md` | 73, 94, 190 | — | inteiros |
| `CHANGELOG.md` | 208 | 17,6 KB | busca dos módulos de Facilities |
| `testes/checagem.js` | 132 | 10,2 KB | parte das fotos do SIGA Campo |
| `Relatorio_Auditoria_SIGA_v39.30.pdf` | 11 páginas (519 linhas de texto) | 655 KB | inteiro |
| `SIGA — Documentação para Homologação (PMBOK).pdf` | 13 páginas (499 linhas de texto) | 623 KB | escopo, requisitos e casos de teste |
| `docs/plano.md`, `docs/auditoria/siga-41-rastreabilidade.md`, `docs/estado-da-arquitetura.md` | 357, 96, 57 | — | plano (parte), os outros inteiros |

Não foram lidos os arquivos dos 5 rateios (`06`, `07`, `13`–`16`, `18`, `html/07`, `html/08`), fora do escopo da fase 2, nem
o `siga.css`.

## 17. Demandas do Cadence que ficam para a Fase 2 (registradas em 15/12/2026)

Pedido do Bruno em 15/12/2026: as três demandas abaixo vieram das versões do SIGA posteriores à v39.45 (e de pedidos do
Departamento Condomínio) e **não entram na Fase 1 (rateios)**. Ficam registradas aqui para a ordem das entregas da Fase 2,
**sem código** até a aprovação (seção 15). Nenhum HTML dessas versões existe na máquina (só v39.30 e v39.45): o escopo
vem da descrição do card e precisa ser confirmado com o Pedro antes do plano da entrega.

| Card | Versão do SIGA | O quê | Situação |
|---|---|---|---|
| NSI-36 | v39.48 | PROJETOS (GEP): o módulo de gestão de projetos do SIGA | Fase 2; pedir o HTML/backup da v39.48 e a descrição do módulo. Base (nome, descrição, arquivar/reativar, trilha) na `main` desde 17/12/2026 (`checkpoint/nsi36-base-approved`); o resto aguarda o Pedro (`docs/planos/nsi36-projetos-gep.md`) |
| NSI-32 | — | Modo celular do SIGA (uso no celular pela equipe de campo) | Fase 2; o Pulso já é responsivo (QA de celular das E2–E4), mas o "modo celular" do SIGA é outro fluxo (campo); ver SC1–SC7 |
| NSI-33 | — | GMP (como descrito no card) | Fase 2; o escopo precisa ser descrito pelo Pedro (não há código do SIGA para ler) |

Perguntas abertas: as três estão em `docs/perguntas-pedro.md` (pedir os arquivos e o escopo).
