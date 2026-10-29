-- E2 — entradas do mês do G3 (docs/planos/e2-energia-g3.md, seção 4). Números em texto canônico (leitor pt-BR único);
-- itens dos cadastros e clientes por id. Gravadas só com o G3 do mês aberto ou em conferência, com a trilha.

-- CreateTable
CREATE TABLE `g3_meses` (
    `mes` CHAR(7) NOT NULL,
    `base_aj9` VARCHAR(40) NULL,
    `cm_fonte` VARCHAR(16) NULL,
    `vuc_kwh` VARCHAR(40) NULL,
    `manutencao_designada` VARCHAR(40) NULL,
    `version` INTEGER NOT NULL,

    PRIMARY KEY (`mes`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `g3_espelho_enel` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `linha_id` VARCHAR(36) NOT NULL,
    `quantidade` VARCHAR(40) NULL,
    `valor` VARCHAR(40) NOT NULL,

    UNIQUE INDEX `g3_espelho_enel_mes_linha_id_key`(`mes`, `linha_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `custos_mes` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `categoria_id` VARCHAR(36) NOT NULL,
    `valor` VARCHAR(40) NOT NULL,

    UNIQUE INDEX `custos_mes_mes_rateio_categoria_id_key`(`mes`, `rateio`, `categoria_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `leituras_relogio` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `relogio_id` VARCHAR(36) NOT NULL,
    `valor` VARCHAR(40) NOT NULL,

    UNIQUE INDEX `leituras_relogio_mes_relogio_id_key`(`mes`, `relogio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `g3_consumos` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `apoio_kwh` VARCHAR(40) NOT NULL,
    `cm_kwh` VARCHAR(40) NOT NULL,
    `cm_pct` VARCHAR(40) NULL,

    UNIQUE INDEX `g3_consumos_mes_cliente_id_key`(`mes`, `cliente_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `g3_camaras` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `codigo` VARCHAR(40) NOT NULL,
    `kwh` VARCHAR(40) NOT NULL,

    UNIQUE INDEX `g3_camaras_mes_cliente_id_codigo_key`(`mes`, `cliente_id`, `codigo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
