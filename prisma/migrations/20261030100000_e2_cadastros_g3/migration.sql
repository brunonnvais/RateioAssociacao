-- E2 — cadastros do G3 (docs/planos/e2-energia-g3.md, seção 3): linhas do espelho da fatura ENEL, categorias de custo e
-- relógios. Só a estrutura: os valores são do mês (E2, entradas). O cálculo usa o PAPEL de cada linha/categoria, nunca o nome.

-- CreateTable
CREATE TABLE `g3_linhas_espelho` (
    `id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `unidade` VARCHAR(8) NOT NULL,
    `papel` VARCHAR(24) NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `version` INTEGER NOT NULL,

    UNIQUE INDEX `g3_linhas_espelho_nome_key`(`nome`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `categorias_custo` (
    `id` VARCHAR(36) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `entra_em_a` BOOLEAN NOT NULL,
    `papel` VARCHAR(24) NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `version` INTEGER NOT NULL,

    UNIQUE INDEX `categorias_custo_rateio_nome_key`(`rateio`, `nome`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `g3_relogios` (
    `id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `unidade` VARCHAR(20) NOT NULL,
    `destino` VARCHAR(16) NOT NULL,
    `cliente_id` VARCHAR(36) NULL,
    `distribuicao` VARCHAR(80) NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `version` INTEGER NOT NULL,

    UNIQUE INDEX `g3_relogios_nome_key`(`nome`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
