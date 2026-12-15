// Teste do Pedro de 12/12/2026 (NSI-231), itens 11 a 21: telas e textos. Só o que dá para conferir sem navegador (o resto
// está no E2E e9-6-teste-pedro-telas.spec.js): os textos e ids das telas e as opções que o servidor manda para elas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COST_ROLES, G1G2_COST_ROLES, LINE_ROLES } from '../../src/server/core/g3/setup-catalog.js';

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
/** Só o que a pessoa vê: tira os comentários de linha e de bloco (eles podem citar as DA). */
const visibleText = (path) =>
  source(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/ .*$/gm, '');

test('PEDRO-11 "Cancelar vigência" à vista: botão no tamanho normal, com o período, fora do histórico recolhido', () => {
  for (const page of ['src/web/js/pages/g3-setup.js', 'src/web/js/pages/parameters.js']) {
    const text = source(page);
    assert.match(text, /buttonLabel: `Cancelar vigência \(\$\{periodText\(v\.inicio, v\.fim\)\}\)`/, page);
    assert.doesNotMatch(text, /buttonLabel: 'Cancelar vigência',\s*buttonClass: 'pf-button--danger pf-button--small'/, page);
    assert.match(text, /pf-cancel-block/, page);
  }

  // No cadastro (G3, G1+G2, ABL) o botão sai do histórico recolhido para o cartão do item.
  assert.match(source('src/web/js/pages/g3-setup.js'), /\.\.\.cancelBlock\(section, item\),\s*history\(section, item, data\.opcoes\)/);
});

test('PEDRO-12 "Papel no cálculo" sem códigos de decisão (DA-xx) para quem usa a tela; o da manutenção G1/G2 se explica', () => {
  for (const roles of [COST_ROLES, G1G2_COST_ROLES]) {
    for (const role of Object.values(roles)) assert.doesNotMatch(role.label, /DA-\d/, role.label);
  }

  for (const label of Object.values(LINE_ROLES)) assert.doesNotMatch(label, /DA-\d/, label);
  assert.equal(
    G1G2_COST_ROLES.MANUTENCAO_G1G2.label,
    'Manutenção G1/G2: o lançamento recebe o valor total do serviço e aplica o % do G1/G2',
  );
  assert.doesNotMatch(visibleText('src/web/js/pages/g3-setup.js'), /DA-\d/);
});

test('PEDRO-20 o diálogo "Cancelar vigência" dos cadastros usa o id do rateio da tela (pf-g1g2-…, pf-abl-…), não sempre pf-g3-', () => {
  const text = source('src/web/js/pages/g3-setup.js');
  assert.doesNotMatch(text, /pf-g3-cancelar/);
  assert.match(text, /id: `pf-\$\{page\.key\}-cancelar-\$\{v\.id\}`/);
});

test('PEDRO-13 os campos de justificativa e motivo mostram um exemplo do texto esperado (placeholder)', async () => {
  const { EXEMPLOS } = await import('../../src/web/js/components/exemplos.js');
  for (const [key, text] of Object.entries(EXEMPLOS)) assert.match(text, /^Ex\.: \S/, key);
  assert.match(source('src/web/js/components/reason-dialog.js'), /placeholder \? \{ placeholder \} : \{\}/);
  const uses = {
    'src/web/js/pages/g3-setup.js': ['EXEMPLOS.cadastro', 'EXEMPLOS.cancelarVigencia'],
    'src/web/js/pages/parameters.js': ['EXEMPLOS.lote', 'EXEMPLOS.parametro', 'EXEMPLOS.cancelarVigencia'],
    'src/web/js/pages/competences.js': ['EXEMPLOS.ajuste', 'EXEMPLOS.motivo'],
    'src/web/js/pages/abl-month.js': ['EXEMPLOS.alteracaoAbl', 'EXEMPLOS.nfAbl', 'EXEMPLOS.excecaoAbl', 'EXEMPLOS.motivo'],
    'src/web/js/pages/g1g2-month.js': ['EXEMPLOS.manutencaoG1g2'],
  };
  for (const [page, keys] of Object.entries(uses)) for (const key of keys) assert.ok(source(page).includes(key), `${page}: ${key}`);
});

test('PEDRO-14 "Nova área" do ABL sem clientes ou grupos: diz o que falta e a tela leva à Carga do SIGA, Clientes e Grupos', async () => {
  const { faltasParaArea } = await import('../../src/web/js/abl-area-vazia.js');
  assert.deepEqual(faltasParaArea([{ valor: 'c1' }], [{ valor: 'g1' }]), { falta: [], texto: null });
  const nothing = faltasParaArea([], []);
  assert.deepEqual(nothing.falta, ['clientes', 'grupos']);
  assert.match(nothing.texto, /^Ainda não há clientes nem grupos cadastrados para a área\. .*Carga do SIGA/);
  assert.deepEqual(faltasParaArea([{ valor: 'c1' }], undefined).falta, ['grupos']);
  const page = source('src/web/js/pages/g3-setup.js');
  for (const href of ["'/carga-siga'", "'/clientes'", "'/grupos'"]) assert.ok(page.includes(`link(${href}`), href);
  assert.match(page, /section\.type === 'areas' \? faltasParaArea\(clients, data\.opcoes\.grupos\)/);
});

test('PEDRO-15 o aviso "quem pede não aprova" muda com a autoaprovação da homologação ligada (/api/ambiente)', async () => {
  const { RULE, SELF_APPROVAL_RULE, ruleText } = await import('../../src/web/js/components/approval-rule.js');
  assert.equal(ruleText(null), RULE);
  assert.equal(ruleText({ ambiente: 'homologacao' }), RULE);
  assert.equal(ruleText({ ambiente: 'homologacao', autoaprovacao: true }), SELF_APPROVAL_RULE);
  assert.match(SELF_APPROVAL_RULE, /autoaprovação está ligada/);
  assert.match(source('src/web/js/app.js'), /environmentReady \?\?= rememberEnvironment\(loadEnvironment\(\)\)/);
  // Nenhuma tela escreve mais a regra fixa: todas usam approvalRule().
  for (const page of [
    'src/web/js/components/d10.js',
    'src/web/js/pages/abl-month.js',
    'src/web/js/pages/clients.js',
    'src/web/js/pages/g3-setup.js',
    'src/web/js/pages/parameters.js',
    'src/web/js/pages/users.js',
  ]) {
    const text = visibleText(page);
    assert.doesNotMatch(text, /quem (pede|cria) não aprova/, page);
    assert.match(text, /approvalRule\(\)/, page);
  }
});

test('PEDRO-16 grupos pelo nome cadastrado (não SETORGERAL, G3FRIA) e em ordem no lançamento do ABL', async () => {
  const { groupLabel } = await import('../../src/web/js/group-label.js');
  assert.equal(groupLabel({ codigo: 'SETORGERAL', nome: 'Setor Geral' }), 'Setor Geral');
  assert.equal(groupLabel({ codigo: 'G3FRIA', nome: '  ' }), 'G3FRIA');
  assert.equal(groupLabel({ codigo: 'G1' }), 'G1');
  const page = visibleText('src/web/js/pages/abl-month.js');
  assert.doesNotMatch(page, /\[g\.codigo\]|g\.codigo\)\.join|\$\{g\.codigo\} —|\(\$\{p\.grupoCodigo\}/);
  const routes = source('src/server/http/abl-routes.js');
  assert.match(routes, /grupos: sortByName\(data\.grupos\.map/);
  assert.match(routes, /numeric: true/);
});

test('PEDRO-17 "Abrir mês" mostra que está carregando: desabilitado, aria-busy e "Abrindo o mês…"; depois volta', async () => {
  const { setBusy } = await import('../../src/web/js/components/busy.js');
  const attributes = new Map();
  const button = {
    disabled: false,
    textContent: 'Abrir mês',
    dataset: {},
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  };
  setBusy(button, true, 'Abrindo o mês…');
  assert.deepEqual([button.disabled, button.textContent, attributes.get('aria-busy')], [true, 'Abrindo o mês…', 'true']);
  setBusy(button, false);
  assert.deepEqual([button.disabled, button.textContent, attributes.has('aria-busy')], [false, 'Abrir mês', false]);
  assert.match(source('src/web/js/pages/competences.js'), /setBusy\(save, true, 'Abrindo o mês…'\)/);
});

test('PEDRO-18 marcar NF sugere o imposto padrão do parâmetro abl.imposto_padrao só no campo vazio (sem constante na tela)', async () => {
  const { impostoSugerido } = await import('../../src/web/js/imposto-sugerido.js');
  assert.equal(impostoSugerido({ checked: true, current: '', padrao: '14,25' }), '14,25');
  assert.equal(impostoSugerido({ checked: true, current: '12', padrao: '14,25' }), '12', 'não apaga o digitado');
  assert.equal(impostoSugerido({ checked: true, current: '', padrao: '' }), '', 'sem parâmetro vigente, não inventa');
  assert.equal(impostoSugerido({ checked: false, current: '', padrao: '14,25' }), '');
  const { DEFINITION_BY_KEY } = await import('../../src/server/core/parameters/definitions.js');
  const definition = DEFINITION_BY_KEY.get('abl.imposto_padrao');
  assert.deepEqual([definition.rateio, definition.tipo, definition.min, definition.max], ['ABL', 'percentual', '0', '99.99']);
  assert.doesNotMatch(visibleText('src/web/js/pages/abl-month.js'), /14[,.]25/);
  assert.match(source('src/server/http/abl-routes.js'), /impostoPadrao: ptbr\(data\.impostoPadrao\)/);
});

test('PEDRO-18 (servidor) os candidatos do lançamento trazem o imposto padrão do mês (parâmetro com vigência; sem vigência, null)', async () => {
  const { createE1World } = await import('../helpers/e1-world.js');
  const { loadAblFixture } = await import('../helpers/abl-fixture.js');
  const env = await createE1World();
  const { groups } = await loadAblFixture(env);
  const operador = env.as('operador');
  assert.equal((await env.abl.prepare(operador, '2026-09', [groups.get('G3')])).impostoPadrao, null);
  await env.passThrough(() =>
    env.parameters.proposeValue(
      operador,
      { chave: 'abl.imposto_padrao', valor: '14,25', inicio: '2026-09', justificativa: 'Imposto do SIGA' },
      'c',
    ),
  );
  assert.equal((await env.abl.prepare(operador, '2026-09', [groups.get('G3')])).impostoPadrao, '14.25');
});
