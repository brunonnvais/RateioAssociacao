// Montadores dos documentos do mês por rateio (E6): a partir do cálculo e da foto do fechamento, um modelo por cliente com total
// positivo (o painel já bloqueia o fechamento com total ≤ 0). Os dados que a foto não guarda e que não mudam num mês fechado
// (o texto da categoria para o cliente, a marca "mostrar" dos ajustes) vêm dos serviços. Sem I/O próprio.
import { g1g2Document } from './g1g2-document.js';

/**
 * @param {{ clients: { getClient(id: string): Promise<object|null> },
 *           setups: { G1G2: { setupAt(month: string): Promise<{ categorias: object[] }> } },
 *           competences: { adjustmentsAt(month: string, rateio: string): Promise<object[]> } }} deps
 */
export function createDocumentBuilders({ clients, setups, competences }) {
  const name = async (id) => (await clients.getClient(id))?.shortName ?? '(cliente removido)';
  const positive = (calc) => calc.resultado.linhas.filter((line) => BigInt(line.centavos) > 0n);

  return Object.freeze({
    async G1G2({ month, calc, snapshot }) {
      const setup = await setups.G1G2.setupAt(month);
      const categoryLabels = new Map(setup.categorias.map((c) => [c.id, c.descricaoCliente || c.nome]));
      const adjustments = (await competences.adjustmentsAt(month, 'G1G2')).map(({ id, mostrar }) => ({ id, mostrar }));
      const out = [];
      for (const line of positive(calc)) {
        out.push({
          clienteId: line.clienteId,
          model: g1g2Document({
            month,
            calc,
            snapshot,
            clienteId: line.clienteId,
            clientName: await name(line.clienteId),
            categoryLabels,
            adjustments,
          }),
        });
      }

      return out;
    },
  });
}
