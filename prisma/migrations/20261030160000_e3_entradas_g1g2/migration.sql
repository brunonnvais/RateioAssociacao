-- E3 — entradas do mês da Energia G1+G2 (docs/planos/e3-energia-g1g2.md, seção 2). Os custos usam custos_mes (rateio G1G2).
-- Só tabelas novas (DA-50).

-- CreateTable
CREATE TABLE `g1g2_meses` (
    `mes` CHAR(7) NOT NULL,
    `version` INTEGER NOT NULL,

    PRIMARY KEY (`mes`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `g1g2_consumos` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `kwh` VARCHAR(40) NOT NULL,

    UNIQUE INDEX `g1g2_consumos_mes_cliente_id_key`(`mes`, `cliente_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
