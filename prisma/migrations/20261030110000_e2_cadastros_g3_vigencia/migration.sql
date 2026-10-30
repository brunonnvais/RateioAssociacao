-- E2 — DA-49 (Bruno, 29/10/2026): os cadastros do G3 (linhas do espelho, categorias de custo e relógios) têm vigência, com a
-- regra dos parâmetros (DA-47/DA-48). Cada tabela passa a guardar uma linha por VIGÊNCIA do item (item_id). As tabelas da
-- 1ª versão só tinham dados de teste (a E2 não foi entregue): são recriadas. Nome e papel únicos são conferidos mês a mês
-- no serviço (não cabem numa chave única do banco).

DROP TABLE `g3_linhas_espelho`;
DROP TABLE `categorias_custo`;
DROP TABLE `g3_relogios`;

-- CreateTable
CREATE TABLE `g3_linhas_espelho` (
    `id` VARCHAR(36) NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `unidade` VARCHAR(8) NOT NULL,
    `papel` VARCHAR(24) NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,
    `situacao` VARCHAR(16) NOT NULL DEFAULT 'VIGENTE',
    `justificativa` VARCHAR(500) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `cancelada_em` DATETIME(3) NULL,
    `cancelada_por` VARCHAR(36) NULL,
    `motivo_cancelamento` VARCHAR(500) NULL,

    INDEX `g3_linhas_espelho_item_id_idx`(`item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `categorias_custo` (
    `id` VARCHAR(36) NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `entra_em_a` BOOLEAN NOT NULL,
    `papel` VARCHAR(24) NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,
    `situacao` VARCHAR(16) NOT NULL DEFAULT 'VIGENTE',
    `justificativa` VARCHAR(500) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `cancelada_em` DATETIME(3) NULL,
    `cancelada_por` VARCHAR(36) NULL,
    `motivo_cancelamento` VARCHAR(500) NULL,

    INDEX `categorias_custo_item_id_idx`(`item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `g3_relogios` (
    `id` VARCHAR(36) NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `unidade` VARCHAR(20) NOT NULL,
    `destino` VARCHAR(16) NOT NULL,
    `cliente_id` VARCHAR(36) NULL,
    `distribuicao` VARCHAR(80) NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,
    `situacao` VARCHAR(16) NOT NULL DEFAULT 'VIGENTE',
    `justificativa` VARCHAR(500) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `cancelada_em` DATETIME(3) NULL,
    `cancelada_por` VARCHAR(36) NULL,
    `motivo_cancelamento` VARCHAR(500) NULL,

    INDEX `g3_relogios_item_id_idx`(`item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
