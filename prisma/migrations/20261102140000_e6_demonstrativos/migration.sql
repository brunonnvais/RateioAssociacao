-- E6 — documentos emitidos (docs/planos/e6-saidas-conferencia.md, seção 2; DA-34, DA-26): o arquivo guardado com o hash, o
-- número RA-AAAA-NNNNNN (por ano, na emissão aprovada) e a versão (reemissão = nova versão do mesmo número), o mapa interno
-- das letras sorteadas. Só tabela nova (DA-50).

-- CreateTable
CREATE TABLE `demonstrativos` (
    `id` VARCHAR(36) NOT NULL,
    `numero` VARCHAR(20) NULL,
    `ano` INTEGER NULL,
    `sequencia` INTEGER NULL,
    `versao` INTEGER NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `tipo` VARCHAR(20) NOT NULL,
    `cliente_id` VARCHAR(36) NULL,
    `lancamento_id` VARCHAR(36) NULL,
    `calculo_id` VARCHAR(36) NULL,
    `nome_arquivo` VARCHAR(200) NOT NULL,
    `formato` VARCHAR(10) NOT NULL,
    `conteudo` LONGBLOB NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `mapa_letras` TEXT NULL,
    `situacao` VARCHAR(12) NOT NULL,
    `motivo` VARCHAR(500) NULL,
    `pedido_id` VARCHAR(36) NULL,
    `emitido_em` DATETIME(3) NOT NULL,
    `pedido_por` VARCHAR(36) NOT NULL,
    `aprovado_por` VARCHAR(200) NULL,
    `substitui_id` VARCHAR(36) NULL,

    UNIQUE INDEX `demonstrativos_numero_versao_key`(`numero`, `versao`),
    UNIQUE INDEX `demonstrativos_ano_sequencia_versao_key`(`ano`, `sequencia`, `versao`),
    INDEX `demonstrativos_mes_rateio_idx`(`mes`, `rateio`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
