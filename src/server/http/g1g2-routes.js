// API da E3 — Energia G1+G2 (docs/planos/e3-energia-g1g2.md). Nenhuma regra aqui: tudo no núcleo; a rota confere a permissão
// antes de ler o corpo e traduz para o contrato em português.
//   Cadastros   GET /api/g1g2/cadastros · POST /api/g1g2/cadastros/categorias · PUT /api/g1g2/cadastros/categorias/:id
//               POST /api/g1g2/cadastros/categorias/vigencias/:id/cancelamento (tudo pela fila, com vigência)
//   Mês         GET /api/g1g2/meses/:mes/entradas · PUT /api/g1g2/meses/:mes/entradas/:secao (custos|consumos; sem fila)
//   Cálculo     GET /api/g1g2/meses/:mes/calculo · POST /api/g1g2/meses/:mes/calculo (nova versão; sem fila)
import { ValidationError } from '../core/shared/errors.js';
import { formatarNumeroPtBr } from '../../shared/numero-ptbr.js';
import { fromCents, mul, ratio, toFixed } from '../core/money/rational.js';
import { createRouter, readBody, sendJson } from './route-helpers.js';
import { G1G2_COST_ROLES } from '../core/g3/setup-catalog.js';
import { MANUTENCAO_G1G2 } from '../core/g1g2/calculation.js';

const ID = '([A-Za-z0-9-]{1,64})';
const MONTH = '(\\d{4}-(?:0[1-9]|1[0-2]))';
const SECTION = '(custos|consumos)';
const re = (pattern) => new RegExp(`^${pattern}$`);
const FIELDS = ['nome', 'descricaoCliente', 'papel', 'ordem', 'ativo', 'inicio', 'justificativa'];
const ptbr = (value) => (value === null || value === undefined ? '' : formatarNumeroPtBr(value));
const reais = (value) => (value === null || value === undefined ? '' : formatarNumeroPtBr(value, { casas: 2 }));
const exact = (value) => {
  const [n, d] = value.exato.split('/');
  return ratio(BigInt(n), BigInt(d));
};
const brl = (rational) => `R$ ${formatarNumeroPtBr(toFixed(rational, 2), { casas: 2 })}`;
const brlCents = (cents) => brl(fromCents(BigInt(cents)));
const kwhText = (rational) => `${formatarNumeroPtBr(toFixed(rational, 2), { casas: 2 })} kWh`;

/** A versão de um item é o id da última vigência lida (DA-49). */
function readVigenciaVersion(body) {
  if (typeof body.versao !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(body.versao)) {
    throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
  }

  return body.versao;
}

/**
 * @param {{ g1g2Setup: object, g1g2Entries: object, g1g2Calc: object, clients: { getClient(id: string): Promise<object|null> },
 *           authorizer: object }} deps
 */
export function createG1G2Routes({ g1g2Setup, g1g2Entries, g1g2Calc, clients, authorizer }) {
  // ---------------------------------------------------------------- cadastros (categorias)
  const fieldsOf = (row) => ({
    nome: row.nome,
    ordem: row.ordem,
    ativo: row.ativo,
    descricaoCliente: row.descricaoCliente ?? null,
    papel: row.papel ?? null,
  });
  const itemBody = (item) => ({
    id: item.id,
    inicio: item.inicio,
    fim: item.fim ?? null,
    versao: item.ultimaVigenciaId,
    ...fieldsOf(item),
    vigencias: item.vigencias.map((v) => ({
      id: v.id,
      inicio: v.inicio,
      fim: v.fim ?? null,
      situacao: v.situacao === 'CANCELADA' ? 'cancelada' : 'vigente',
      justificativa: v.justificativa,
      motivoCancelamento: v.motivoCancelamento ?? null,
      podeCancelar: v.podeCancelar === true,
      ...fieldsOf(v),
    })),
  });

  async function listSetup(_request, response, identity) {
    const { month, categorias, proximoInicio, canEdit } = await g1g2Setup.list(identity);
    sendJson(response, 200, {
      mes: month,
      proximoInicio,
      podeEditar: canEdit,
      categorias: categorias.map(itemBody),
      // Sem "entra em A"; o único papel é o da manutenção G1/G2 (DA-23).
      opcoes: { semPapeis: true, papeisCategoria: Object.entries(G1G2_COST_ROLES).map(([valor, role]) => ({ valor, rotulo: role.label })) },
    });
  }

  async function create(request, response, identity) {
    const body = await readBody(request, response, FIELDS);
    await g1g2Setup.save(identity, 'categorias', body, {}, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  async function update(request, response, identity, id) {
    const body = await readBody(request, response, [...FIELDS, 'versao']);
    const version = readVigenciaVersion(body);
    const input = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'versao'));
    await g1g2Setup.save(identity, 'categorias', input, { id, version }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  async function cancel(request, response, identity, id) {
    const body = await readBody(request, response, ['justificativa']);
    await g1g2Setup.cancelVigencia(identity, 'categorias', { id, justificativa: body.justificativa }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  // ---------------------------------------------------------------- entradas do mês
  async function getEntries(_request, response, identity, month) {
    const data = await g1g2Entries.get(identity, month);
    const costs = new Map(data.custos.map((row) => [row.categoriaId, row]));
    const consumos = [];
    for (const row of data.consumos) {
      consumos.push({
        cliente: row.clienteId,
        clienteNome: (await clients.getClient(row.clienteId))?.shortName ?? '(cliente removido)',
        kwh: ptbr(row.kwh),
      });
    }

    sendJson(response, 200, {
      mes: data.month,
      versao: data.version,
      podeEditar: data.canEdit,
      // DA-23: na manutenção G1/G2, o valor é o total do serviço; o % vem com o lançado ou, em branco, o padrão do mês.
      manutencaoPctPadrao: ptbr(data.manutencaoPctPadrao),
      manutencaoPctMaximo: ptbr(data.manutencaoPctMaximo),
      manutencaoAviso: data.manutencaoAviso ?? null,
      custos: data.setup.categorias.map((c) => ({
        categoria: c.id,
        nome: c.nome,
        valor: reais(costs.get(c.id)?.valor),
        manutencao: c.papel === MANUTENCAO_G1G2,
        pctManutencao: ptbr(costs.get(c.id)?.pctManutencao),
        // Revisão da E7.2 (M1): o lançado não combina com o papel de agora (o cadastro mudou com o mês aberto).
        revisar:
          costs.has(c.id) &&
          (c.papel === MANUTENCAO_G1G2) !== (costs.get(c.id).pctManutencao !== undefined && costs.get(c.id).pctManutencao !== null),
        justificativaManutencao: costs.get(c.id)?.justificativaManutencao ?? '',
      })),
      consumos,
    });
  }

  async function saveEntries(request, response, identity, month, section) {
    const body = await readBody(request, response, ['itens', 'versao']);
    const result = await g1g2Entries.save(identity, month, section, body.itens, body.versao, response.locals.correlationId);
    sendJson(response, 200, result.unchanged ? { semMudanca: true } : { versao: result.version });
  }

  // ---------------------------------------------------------------- cálculo
  function calcBody(calc) {
    if (!calc) return null;
    const r = calc.resultado;
    return {
      versao: calc.versao,
      hash: calc.hash,
      calculadoEm: calc.criadoEm,
      atual: calc.atual,
      resumo: {
        tarifa: formatarNumeroPtBr(toFixed(exact(r.tarifa), 10)),
        totalCustos: brl(exact(r.totalCustos)),
        totalKwh: kwhText(exact(r.totalKwh)),
        totalCobrado: brlCents(r.totalCobradoCentavos),
        diferenca: brl(exact(r.diferenca)),
      },
      linhas: r.linhas.map((line) => ({
        cliente: line.cliente,
        kwh: kwhText(exact(line.kwh)),
        kwhExibido: line.kwhExibicao ? kwhText(exact(line.kwhExibicao)) : null,
        pct: `${formatarNumeroPtBr(toFixed(mul(exact(line.pct), ratio(100n)), 2), { casas: 2 })}%`,
        total: brlCents(line.centavos),
        componentes: line.componentes.map((c) => ({
          rotulo: c.componente === 'consumo' ? 'Consumo (kWh × tarifa)' : 'Ajuste manual',
          valor: brlCents(c.centavos),
        })),
      })),
      avisos: r.avisos.map((a) => ({ nivel: a.nivel, texto: a.texto })),
    };
  }

  async function getCalc(_request, response, identity, month) {
    const data = await g1g2Calc.get(identity, month);
    sendJson(response, 200, {
      podeCalcular: data.podeCalcular,
      calculo: calcBody(data.calculo),
      foto: data.foto && {
        fotografadaEm: data.foto.criadoEm,
        hash: data.foto.hash,
        calculoVersao: data.foto.calculoVersao,
        calculoConfere: data.foto.calculoConfere,
      },
    });
  }

  async function calculate(_request, response, identity, month) {
    sendJson(response, 200, { calculo: calcBody(await g1g2Calc.calculate(identity, month, response.locals.correlationId)) });
  }

  return createRouter(
    [
      ['GET', re('/api/g1g2/cadastros'), ['g1g2-setup', 'view'], listSetup],
      ['POST', re('/api/g1g2/cadastros/categorias'), ['g1g2-setup', 'edit'], create],
      ['PUT', re(`/api/g1g2/cadastros/categorias/${ID}`), ['g1g2-setup', 'edit'], update],
      ['POST', re(`/api/g1g2/cadastros/categorias/vigencias/${ID}/cancelamento`), ['g1g2-setup', 'edit'], cancel],
      ['GET', re(`/api/g1g2/meses/${MONTH}/entradas`), ['g1g2', 'view'], getEntries],
      ['PUT', re(`/api/g1g2/meses/${MONTH}/entradas/${SECTION}`), ['g1g2', 'edit'], saveEntries],
      ['GET', re(`/api/g1g2/meses/${MONTH}/calculo`), ['g1g2', 'view'], getCalc],
      ['POST', re(`/api/g1g2/meses/${MONTH}/calculo`), ['g1g2', 'edit'], calculate],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
