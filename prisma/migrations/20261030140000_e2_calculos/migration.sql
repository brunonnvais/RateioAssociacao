-- E2 — cálculos gravados com versão e hash (plano 2.5) e a foto do fechamento (DA-49). Só tabelas novas (DA-50).

-- CreateTable
CREATE TABLE `calculos` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `versao` INTEGER NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `entradas` LONGTEXT NOT NULL,
    `resultado` LONGTEXT NOT NULL,
    `total_centavos` BIGINT NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `criado_por` VARCHAR(36) NOT NULL,

    UNIQUE INDEX `calculos_mes_rateio_versao_key`(`mes`, `rateio`, `versao`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `calculo_linhas` (
    `id` VARCHAR(36) NOT NULL,
    `calculo_id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `componente` VARCHAR(80) NOT NULL,
    `valor_exato` TEXT NOT NULL,
    `centavos` BIGINT NOT NULL,

    INDEX `calculo_linhas_calculo_id_idx`(`calculo_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `fotos_fechamento` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `entradas` LONGTEXT NOT NULL,
    `calculo_id` VARCHAR(36) NULL,
    `calculo_versao` INTEGER NULL,
    `calculo_confere` BOOLEAN NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `criado_por` VARCHAR(36) NOT NULL,

    INDEX `fotos_fechamento_mes_rateio_idx`(`mes`, `rateio`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
