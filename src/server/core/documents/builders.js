// Montadores dos documentos do mês por rateio (E6): a partir do cálculo e da foto do fechamento, um modelo por cliente com total
// positivo (o painel já bloqueia o fechamento com total ≤ 0; no lixo, o cliente com total zero fica sem documento, DA-18c). Os
// dados que a foto não guarda e que não mudam num mês fechado (texto da categoria para o cliente, a marca "mostrar" dos ajustes,
// os parâmetros só de apresentação) vêm dos serviços. Cada documento tem uma chave (o cliente; no ABL, lançamento_cliente),
// usada na prévia. Sem I/O próprio; o sorteio das letras chega pronto (shuffle).
import { StateConflictError } from '../shared/errors.js';
import { DEFINITION_BY_KEY } from '../parameters/definitions.js';
import { g1g2Document } from './g1g2-document.js';
import { g3Document, RELOGIOS_NO_PDF } from './g3-document.js';
import { geradorDocument } from './gerador-document.js';
import { lixoDocument } from './lixo-document.js';
import { ablDocument } from './abl-document.js';

const EMISSOR_KEYS = Object.freeze({
  razaoSocial: 'emissor.razao_social',
  cnpj: 'emissor.cnpj', // QA da E6 (parte 2); opcional: o orçamento só mostra se estiver preenchido (DA-61, 05/11/2026)
  endereco: 'emissor.endereco',
  contato: 'emissor.contato',
});
const OPTIONAL_EMISSOR = new Set(['cnpj']);

/**
 * @param {{ clients: { getClient(id: string): Promise<object|null> },
 *           setups: { G1G2: { setupAt(month: string): Promise<{ categorias: object[] }> } },
 *           competences: { adjustmentsAt(month: string, rateio: string): Promise<object[]> },
 *           parameters: { valueAt(key: string, month: string): Promise<string|null> },
 *           abl: { documentData(month: string): Promise<object[]> } }} deps
 */
export function createDocumentBuilders({ clients, setups, competences, parameters, abl }) {
  const name = async (id) => (await clients.getClient(id))?.shortName ?? '(cliente removido)';
  const positive = (calc) => calc.resultado.linhas.filter((line) => BigInt(line.centavos) > 0n);
  const adjustmentsOf = async (month, rateio) =>
    (await competences.adjustmentsAt(month, rateio)).map(({ id, mostrar, mesReferencia }) => ({
      id,
      mostrar,
      mesReferencia: mesReferencia ?? null,
    }));

  /** Um documento por cliente com total positivo; build devolve o modelo ou { model, letras }. */
  async function perClient(calc, build) {
    const out = [];
    for (const line of positive(calc)) {
      const built = await build(line.clienteId, await name(line.clienteId));
      const { model, letras } = built.model ? built : { model: built, letras: undefined };
      // centavos: o valor do documento (a reemissão confere que não muda, DA-69).
      out.push({ key: line.clienteId, clienteId: line.clienteId, centavos: String(line.centavos), model, letras });
    }

    return out;
  }

  return Object.freeze({
    async G3({ month, calc, snapshot }) {
      const adjustments = await adjustmentsOf(month, 'G3');
      const relogiosNoPdf = (await parameters.valueAt('g3.relogios_outros_clientes_no_pdf', month)) ?? RELOGIOS_NO_PDF.AGRUPADOS; // DA-03
      return perClient(calc, (clienteId, clientName) =>
        g3Document({ month, calc, snapshot, clienteId, clientName, adjustments, relogiosNoPdf }),
      );
    },

    async G1G2({ month, calc, snapshot }) {
      const setup = await setups.G1G2.setupAt(month);
      const categoryLabels = new Map(setup.categorias.map((c) => [c.id, c.descricaoCliente || c.nome]));
      const adjustments = await adjustmentsOf(month, 'G1G2');
      return perClient(calc, (clienteId, clientName) =>
        g1g2Document({ month, calc, snapshot, clienteId, clientName, categoryLabels, adjustments }),
      );
    },

    async GERADOR({ month, calc, snapshot, shuffle }) {
      const adjustments = await adjustmentsOf(month, 'GERADOR');
      return perClient(calc, (clienteId, clientName) =>
        geradorDocument({ month, calc, snapshot, clienteId, clientName, adjustments, shuffle }),
      );
    },

    async LIXO({ month, calc, snapshot, shuffle }) {
      const adjustments = await adjustmentsOf(month, 'LIXO');
      return perClient(calc, (clienteId, clientName) =>
        lixoDocument({ month, calc, snapshot, clienteId, clientName, adjustments, shuffle }),
      );
    },

    async ABL({ month }) {
      const emissor = {};
      const missing = [];
      for (const [field, key] of Object.entries(EMISSOR_KEYS)) {
        emissor[field] = await parameters.valueAt(key, month);
        if (!emissor[field] && !OPTIONAL_EMISSOR.has(field)) missing.push(DEFINITION_BY_KEY.get(key).label);
      }

      if (missing.length > 0) {
        throw new StateConflictError(
          'missing-parameter',
          `Falta o parâmetro vigente no mês: ${missing.join('; ')}. Preencha em Parâmetros.`,
        );
      }

      const out = [];
      for (const lancamento of await abl.documentData(month)) {
        for (const participante of lancamento.participantes.filter((p) => BigInt(p.valorFinalCentavos) > 0n)) {
          out.push({
            key: `${lancamento.id}_${participante.clienteId}`,
            clienteId: participante.clienteId,
            lancamentoId: lancamento.id,
            centavos: String(participante.valorFinalCentavos),
            model: ablDocument({ month, lancamento, participante, clientName: await name(participante.clienteId), emissor }),
          });
        }
      }

      return out;
    },
  });
}
