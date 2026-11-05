// SOMENTE DEVELOPMENT: o modelo do comunicado do ABL sugerido (texto do e-mail "COMUNICADO VS ANHANGUERA" enviado pelo Pedro em
// 05/11/2026), sem nenhum nome de cliente nem valor: só os campos, e a assinatura sem o nome do grupo (que também é cliente).
// Em homologação, o modelo é cadastrado pela tela (fila), com este texto como ponto de partida (guia do operador). Idempotente:
// só grava se ainda não houver nenhum modelo.
import { SEED_ACTOR } from '../../src/server/core/access/seed.js';

export const COMUNICADO_SUGERIDO = Object.freeze({
  nome: 'Comunicado VS Anhanguera (sugerido)',
  texto: [
    'Assunto: COMUNICADO VS ANHANGUERA | {{descricao}}',
    '',
    'Olá, bom dia,',
    '',
    'Informamos que foi realizado(a) {{descricao}}, contemplando todas as etapas técnicas necessárias para garantir o pleno ' +
      'funcionamento das instalações.',
    '',
    'Conforme diretrizes operacionais e responsabilidades atribuídas ao condômino, a manutenção preventiva e corretiva das ' +
      'instalações internas, bem como a utilização correta das redes, são essenciais para evitar recorrências e preservar a ' +
      'infraestrutura comum do empreendimento.',
    '',
    'Para sua ciência e providências, seguem os dados correspondentes à sua participação no serviço realizado. Solicitamos, ' +
      'por gentileza, a programação do pagamento conforme os prazos habituais.',
    '',
    'Cliente: {{cliente}}',
    'Área (ABL m²): {{area}}',
    'Participação: {{participacao}}%',
    'Valor: R$ {{valor}}',
    'Referente a: {{numOps}} — {{data}}',
    '',
    'Permanecemos à disposição para quaisquer esclarecimentos adicionais.',
    '',
    'Atenciosamente,',
    'VS Anhanguera',
    'Gestão Administrativa Condomínio',
  ].join('\n'),
});

const nextMonth = (month) => {
  const [year, m] = month.split('-').map(Number);
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
};

/**
 * @param {{ store: { listVigencias(kind: string): Promise<object[]>, insertVigencia(kind: string, row: object): Promise<void> },
 *           audit?: { record(entry: object): Promise<object> } | null, newId: () => string, clock?: () => Date,
 *           closedAblMonths?: () => Promise<string[]>, transaction?: (work: () => Promise<any>) => Promise<any>,
 *           log?: (line: string) => void }} deps
 *   A vigência começa em 01/2026 ou, se houver ABL fechado, no mês depois do último fechado (DA-47: nunca num mês fechado).
 *   O modelo e a trilha vão na mesma transação, com os campos que o cadastro grava (nome, ordem, situação, texto).
 */
export async function seedComunicadoSugerido({
  store,
  audit = null,
  newId,
  clock = () => new Date(),
  closedAblMonths = async () => [],
  transaction = (work) => work(),
  log = () => {},
}) {
  if ((await store.listVigencias('modelo')).length > 0) {
    log('Modelo do comunicado do ABL: já existe (não mexi).');
    return false;
  }

  const lastClosed = (await closedAblMonths()).sort().at(-1);
  const inicio = lastClosed ? nextMonth(lastClosed) : '2026-01';
  const itemId = newId();
  const justificativa = 'Semente de desenvolvimento: modelo sugerido (e-mail do Pedro, 05/11/2026)';
  await transaction(async () => {
    await store.insertVigencia('modelo', {
      id: newId(),
      itemId,
      nome: COMUNICADO_SUGERIDO.nome,
      ordem: 1,
      ativo: true,
      texto: COMUNICADO_SUGERIDO.texto,
      inicio,
      fim: null,
      situacao: 'VIGENTE',
      justificativa,
      criadoEm: clock().toISOString(),
    });
    await audit?.record({
      actorUserId: SEED_ACTOR.userId,
      operation: 'create',
      entityType: 'abl-modelo',
      entityId: itemId,
      before: null,
      after: {
        Nome: COMUNICADO_SUGERIDO.nome,
        Ordem: '1',
        Situação: 'Ativo',
        Texto: COMUNICADO_SUGERIDO.texto,
        Vigência: `a partir de ${inicio}`,
        Justificativa: justificativa,
      },
      correlationId: `semente-${newId()}`,
      context: { actorLogin: SEED_ACTOR.login, origin: 'seed' },
    });
  });
  log(`Modelo do comunicado do ABL criado: ${COMUNICADO_SUGERIDO.nome} (a partir de ${inicio}).`);
  return true;
}
