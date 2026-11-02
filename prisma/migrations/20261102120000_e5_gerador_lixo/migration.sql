-- E5 — entradas do mês do gerador e do lixo (docs/planos/e5-gerador-lixo.md). Só tabelas novas (DA-50).

-- CreateTable
CREATE TABLE `gerador_meses` (
    `mes` CHAR(7) NOT NULL,
    `observacao` TEXT NULL,
    `version` INTEGER NOT NULL,

    PRIMARY KEY (`mes`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `gerador_ocorrencias` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `queda` CHAR(16) NOT NULL,
    `retorno` CHAR(16) NOT NULL,
    `obs` VARCHAR(200) NULL,

    INDEX `gerador_ocorrencias_mes_idx`(`mes`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `lixo_meses` (
    `mes` CHAR(7) NOT NULL,
    `lixo_g12` VARCHAR(40) NULL,
    `lixo_g3` VARCHAR(40) NULL,
    `cadri` VARCHAR(40) NULL,
    `observacao` TEXT NULL,
    `version` INTEGER NOT NULL,

    PRIMARY KEY (`mes`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
