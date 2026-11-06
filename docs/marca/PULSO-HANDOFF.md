# PULSO — Handoff de identidade visual para desenvolvimento

**Sistema de Operações e Facilities · Centro Logístico VSA Anhanguera · Grupo Serbom**
Versão 1.0 · 04/11/2026 · 15:45
Material Desenvolvido por Antonio Tadeu - Nov/2026

---

## 1. O que é esta entrega

Substituição da identidade do antigo **SIGA** pela marca **PULSO**, com o conjunto
mínimo necessário para o time implementar sem decidir estética no meio do código.

**Arquivos deste pacote:**

| Arquivo | O que é |
|---|---|
| `pulso-tokens.css` | Variáveis CSS de cor, tipografia, espaçamento, raio, sombra e foco, mais as classes base de botão, campo, tag, tabela, card, toast e estados |
| `pulso-icons.svg` | Sprite com 46 ícones em `<symbol>`, grade 24×24, traço 1.7 |
| `pulso-logo.svg` | Cinco versões da marca: símbolo, horizontal, negativo, mono e favicon |
| `PULSO-HANDOFF.md` | Este documento |

O canvas de design (manual da marca, grade de ícones, tokens visuais e componentes
renderizados) complementa estes arquivos e serve como referência visual de aceite.

---

## 2. Regras que não são negociáveis

1. **Nenhum valor cru no CSS dos componentes.** Cor, espaçamento, raio e sombra
   vêm sempre de uma variável de `pulso-tokens.css`. Se o valor necessário não
   existe, ele é adicionado ao arquivo de tokens — nunca escrito direto na tela.
2. **Ícone não carrega cor própria.** Todo ícone usa `stroke="currentColor"` e
   `fill="none"`. A cor vem do elemento pai.
3. **Nenhuma biblioteca de ícones externa.** Não misturar Font Awesome, Material
   Icons, Bootstrap Icons ou qualquer outro set ao `pulso-icons.svg`. Ícone que
   falta é desenhado e adicionado ao sprite.
4. **Status nunca é comunicado só por cor.** Toda etiqueta leva ícone + texto.
   Parte da operação lê em celular, em pátio, sob sol forte.
5. **Foco visível em tudo que recebe teclado.** O token `--foco` já está aplicado
   via `:focus-visible` no CSS base. Não remover com `outline: none` solto.
6. **Área de toque mínima de 44 px** em qualquer alvo clicável, inclusive quando o
   ícone visível tem 20 px.
7. **Coluna numérica é tabular e alinhada à direita.** Use a classe `.num` ou
   `font-variant-numeric: tabular-nums`. Vale para m³, kWh, ppm e R$.
8. **O gradiente da marca é exclusivo** do símbolo, do filete superior de página e
   da barra de progresso. Não usar em fundo de card, botão ou cabeçalho de tabela.

---

## 3. Marca

- **Símbolo:** linha de pulso com pico de 3 u acima e vale de 3 u abaixo da
  linha-base. A assimetria entre pico e vale é intencional: não normalizar.
- **Logotipo:** Saira 700, `letter-spacing: 0.22em`. O espaçamento é fixo.
- **Área de proteção:** margem livre em todos os lados igual à altura do símbolo.
  Nada entra nessa área, nem o logo da VSA.
- **Tamanhos mínimos:** símbolo 24 px; versão horizontal 120 px de largura;
  abaixo de 32 px usar `#logo-favicon`, que não tem o ponto terminal.
- **Co-branding:** logo VSA à esquerda, filete vertical de 1 px `#CFD8E0`,
  PULSO à direita. A marca do sistema nunca fica acima nem maior que a da unidade.

**Proibido:** sombra, contorno, bisel ou rotação no símbolo; trocar o gradiente por
cor chapada na versão principal; encaixar o símbolo em círculo ou moldura; aplicar
sobre foto sem tarja sólida.

---

## 4. Inventário de ícones

**Módulos e navegação (14)** — `ic-home` `ic-leituras` `ic-cloro` `ic-hidrometro`
`ic-poco` `ic-energia` `ic-lixo` `ic-ata` `ic-requisicao` `ic-cotacao`
`ic-relatorio` `ic-config` `ic-usuario` `ic-ponto`

**Ações (16)** — `ic-pesquisar` `ic-filtrar` `ic-adicionar` `ic-editar` `ic-copiar`
`ic-salvar` `ic-exportar` `ic-importar` `ic-pdf` `ic-planilha` `ic-imprimir`
`ic-camera` `ic-anexo` `ic-sincronizar` `ic-backup` `ic-calendario`

**Estados e feedback (10)** — `ic-processando` `ic-carregando` `ic-sucesso`
`ic-erro` `ic-alerta` `ic-pendente` `ic-info` `ic-bloqueado` `ic-sem-dados`
`ic-offline`

**Interface (8)** — `ic-menu` `ic-fechar` `ic-chevron-dir` `ic-chevron-esq`
`ic-chevron-baixo` `ic-chevron-cima` `ic-ver` `ic-opcoes`

### Tamanhos por contexto

| Contexto | Tamanho | Classe |
|---|---|---|
| Célula de tabela | 16 px | `.ic.ic--sm` |
| Botão | 20 px | `.ic` |
| Menu e cabeçalho | 24 px | `.ic.ic--lg` |
| Estado vazio | 32 px | `.ic.ic--xl` |

Abaixo de 16 px o traço desaparece. Não usar.

### Cor por contexto

| Uso | Token |
|---|---|
| Ação primária | `--pulso-azul-600` |
| Neutro / inativo | `--pulso-texto-fraco` |
| Sucesso | `--pulso-sucesso` |
| Atenção | `--pulso-atencao` |
| Erro | `--pulso-erro` |

### Animação

`ic-processando` gira 360° em 900 ms, linear, infinito — classe `.ic--girando`.
Sob `prefers-reduced-motion`, a duração sobe para 2,4 s (já tratado no CSS).

---

## 5. Exemplos de marcação

```html
<!-- Filete da marca: primeira linha de toda página -->
<div class="pulso-filete"></div>

<!-- Botão primário com ícone decorativo -->
<button type="button" class="btn btn--primario">
  <svg class="ic" aria-hidden="true"><use href="/assets/pulso-icons.svg#ic-exportar"></use></svg>
  Exportar PDF
</button>

<!-- Botão só com ícone: aria-label obrigatório -->
<button type="button" class="btn btn--secundario btn--icone" aria-label="Pesquisar">
  <svg class="ic" aria-hidden="true"><use href="/assets/pulso-icons.svg#ic-pesquisar"></use></svg>
</button>

<!-- Estado de processamento -->
<button type="button" class="btn btn--carregando" aria-busy="true">
  <svg class="ic ic--girando" aria-hidden="true"><use href="/assets/pulso-icons.svg#ic-processando"></use></svg>
  Processando
</button>

<!-- Campo numérico com erro -->
<div class="campo campo--erro">
  <label class="campo__rotulo" for="leitura">Leitura (m³)</label>
  <input class="campo__ctrl campo__ctrl--numero" id="leitura" value="0,00"
         aria-describedby="leitura-erro" aria-invalid="true">
  <p class="campo__msg-erro" id="leitura-erro">
    <svg class="ic ic--sm" aria-hidden="true"><use href="/assets/pulso-icons.svg#ic-alerta"></use></svg>
    Leitura menor que a anterior (1.190,00)
  </p>
</div>

<!-- Etiqueta de status: ícone + texto, sempre -->
<span class="tag tag--pendente">
  <svg class="ic ic--sm" aria-hidden="true"><use href="/assets/pulso-icons.svg#ic-pendente"></use></svg>
  Pendente
</span>
```

---

## 6. Checklist de aceite

Antes de considerar uma tela pronta:

- [ ] Nenhum hex, px de espaçamento ou sombra escrito fora de `pulso-tokens.css`
- [ ] Todos os ícones vêm de `pulso-icons.svg`, nenhum de biblioteca externa
- [ ] Botão só com ícone tem `aria-label`; ícone decorativo tem `aria-hidden="true"`
- [ ] Todo campo tem `<label>` associado por `for` / `id`
- [ ] Mensagem de erro ligada ao campo por `aria-describedby` + `aria-invalid`
- [ ] Navegação completa por teclado, com foco visível em cada parada
- [ ] Nenhum status comunicado apenas por cor
- [ ] Colunas numéricas tabulares e à direita
- [ ] Alvos clicáveis com no mínimo 44 px de área de toque
- [ ] Tela legível e operável em 390 px de largura (celular em campo)
- [ ] Estados de carregando, vazio, erro e offline implementados — não só o sucesso
- [ ] Gradiente usado apenas em símbolo, filete e barra de progresso

---

## 7. Observação de escopo

Esta identidade cobre o sistema de **leituras e registros operacionais**
(cloro, hidrômetro, poços, atas, consultas e app de campo). O módulo de rateios
está migrando para o sistema "Rateio da Associação", no padrão técnico da T.I.

A marca PULSO deve entrar em produção **junto com** a adequação do sistema ao
padrão técnico da T.I. — servidor, banco, autenticação, perfis e trilha de
auditoria. Aplicar identidade nova sobre a arquitetura atual (arquivo HTML único,
dados em IndexedDB do navegador, bibliotecas via CDN) daria aparência institucional
a uma base com achados críticos de segurança em aberto.
