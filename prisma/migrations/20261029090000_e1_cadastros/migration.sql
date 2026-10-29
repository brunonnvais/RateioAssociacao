-- E1 — cadastros (clientes por ID, grupos, fiscal, códigos, aliases, contatos), parâmetros e distribuições com vigência,
-- competência por rateio e ajustes manuais (docs/planos/e1-cadastros-parametros.md).
-- [DECISÃO TÉCNICA] comparação EXATA de texto (utf8mb4_0900_bin), como na E0; exceção: o nome curto do cliente é único
-- SEM diferenciar maiúsculas (utf8mb4_0900_as_ci), como o nome do perfil.
-- Valores exatos em texto decimal canônico (frações, percentuais, kWh) e centavos em BIGINT: nunca ponto flutuante.

-- CreateTable
CREATE TABLE `grupos` (
    `id` VARCHAR(36) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `active` BOOLEAN NOT NULL,
    `version` INTEGER NOT NULL,

    UNIQUE INDEX `grupos_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `clientes` (
    `id` VARCHAR(36) NOT NULL,
    `short_name` VARCHAR(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci NOT NULL,
    `legal_name` VARCHAR(200) NULL,
    `cnpj` VARCHAR(14) NULL,
    `active` BOOLEAN NOT NULL,
    `version` INTEGER NOT NULL,

    UNIQUE INDEX `clientes_short_name_key`(`short_name`),
    UNIQUE INDEX `clientes_cnpj_key`(`cnpj`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `cliente_grupos` (
    `id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `grupo_id` VARCHAR(36) NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,

    INDEX `cliente_grupos_cliente_id_idx`(`cliente_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `cliente_fiscal` (
    `id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `emite_nf` BOOLEAN NOT NULL,
    `pct_imposto` VARCHAR(40) NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,

    INDEX `cliente_fiscal_cliente_id_idx`(`cliente_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `cliente_codigos` (
    `id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `tipo` VARCHAR(8) NOT NULL,
    `codigo` VARCHAR(40) NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,

    INDEX `cliente_codigos_cliente_id_idx`(`cliente_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `cliente_aliases` (
    `id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `origem` VARCHAR(16) NOT NULL,
    `texto` VARCHAR(120) NOT NULL,

    INDEX `cliente_aliases_cliente_id_idx`(`cliente_id`),
    UNIQUE INDEX `cliente_aliases_origem_texto_key`(`origem`, `texto`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `cliente_contatos` (
    `id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(120) NOT NULL,
    `email` VARCHAR(254) NOT NULL,

    INDEX `cliente_contatos_cliente_id_idx`(`cliente_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `parametro_valores` (
    `id` VARCHAR(36) NOT NULL,
    `chave` VARCHAR(80) NOT NULL,
    `cliente_id` VARCHAR(36) NULL,
    `valor` VARCHAR(120) NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,
    `justificativa` VARCHAR(500) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,

    INDEX `parametro_valores_chave_cliente_id_idx`(`chave`, `cliente_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `distribuicoes` (
    `id` VARCHAR(36) NOT NULL,
    `chave` VARCHAR(80) NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,
    `justificativa` VARCHAR(500) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,

    INDEX `distribuicoes_chave_idx`(`chave`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `distribuicao_itens` (
    `id` VARCHAR(36) NOT NULL,
    `distribuicao_id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `percentual` VARCHAR(40) NOT NULL,
    `extras` JSON NOT NULL,
    `ordem` INTEGER NOT NULL,

    INDEX `distribuicao_itens_distribuicao_id_idx`(`distribuicao_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `competencias` (
    `id` VARCHAR(36) NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,

    UNIQUE INDEX `competencias_mes_key`(`mes`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `competencia_rateios` (
    `id` VARCHAR(36) NOT NULL,
    `competencia_id` VARCHAR(36) NOT NULL,
    `rateio` VARCHAR(16) NOT NULL,
    `estado` VARCHAR(16) NOT NULL,
    `version` INTEGER NOT NULL,

    UNIQUE INDEX `competencia_rateios_competencia_id_rateio_key`(`competencia_id`, `rateio`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `ajustes` (
    `id` VARCHAR(36) NOT NULL,
    `competencia_rateio_id` VARCHAR(36) NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `tipo` VARCHAR(16) NOT NULL,
    `valor_centavos` BIGINT NULL,
    `kwh` VARCHAR(40) NULL,
    `justificativa` VARCHAR(500) NOT NULL,
    `mostrar` BOOLEAN NOT NULL,
    `criado_por` VARCHAR(36) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `excluido_por` VARCHAR(36) NULL,
    `excluido_em` DATETIME(3) NULL,
    `motivo_exclusao` VARCHAR(500) NULL,

    INDEX `ajustes_competencia_rateio_id_idx`(`competencia_rateio_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- AddForeignKey
ALTER TABLE `cliente_grupos` ADD CONSTRAINT `cliente_grupos_cliente_id_fkey` FOREIGN KEY (`cliente_id`) REFERENCES `clientes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cliente_fiscal` ADD CONSTRAINT `cliente_fiscal_cliente_id_fkey` FOREIGN KEY (`cliente_id`) REFERENCES `clientes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cliente_codigos` ADD CONSTRAINT `cliente_codigos_cliente_id_fkey` FOREIGN KEY (`cliente_id`) REFERENCES `clientes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cliente_aliases` ADD CONSTRAINT `cliente_aliases_cliente_id_fkey` FOREIGN KEY (`cliente_id`) REFERENCES `clientes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cliente_contatos` ADD CONSTRAINT `cliente_contatos_cliente_id_fkey` FOREIGN KEY (`cliente_id`) REFERENCES `clientes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `distribuicao_itens` ADD CONSTRAINT `distribuicao_itens_distribuicao_id_fkey` FOREIGN KEY (`distribuicao_id`) REFERENCES `distribuicoes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `competencia_rateios` ADD CONSTRAINT `competencia_rateios_competencia_id_fkey` FOREIGN KEY (`competencia_id`) REFERENCES `competencias`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ajustes` ADD CONSTRAINT `ajustes_competencia_rateio_id_fkey` FOREIGN KEY (`competencia_rateio_id`) REFERENCES `competencia_rateios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

