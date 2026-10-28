// F38/F-07 — Envio de uma exportação CSV já autorizada pelo núcleo (lista de colaboradores, lista de perfis…).
// Gera em partes respeitando a contrapressão; se falhar depois do cabeçalho, encerra a conexão (o arquivo não pode
// parecer completo). P-54 (provisória): log técnico com quem, qual lista e quantas linhas; nunca os filtros.

/**
 * @param {import('express').Response} response
 * @param {{ fileName: string, total: number, chunks: () => AsyncGenerator<string> }} exported
 * @param {{ logger: object, identity: { userId: string }, list: string }} context
 */
export async function sendCsv(response, exported, { logger, identity, list }) {
  response.status(200);
  response.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${exported.fileName}"`,
  });
  try {
    for await (const chunk of exported.chunks()) {
      if (!response.write(chunk)) {
        await new Promise((resolve) => response.once('drain', resolve));
      }
    }
  } catch (error) {
    logger.error('Exportação CSV interrompida.', { correlationId: response.locals.correlationId, error });
    response.destroy();
    return;
  }

  response.end();
  logger.info('Exportação CSV.', {
    userId: identity.userId,
    lista: list,
    linhas: exported.total,
    correlationId: response.locals.correlationId,
  });
}
