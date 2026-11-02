-- E4 — rateio por área ABL (docs/planos/e4-abl.md): áreas e modelos do comunicado (cadastro com vigência, DA-49),
-- lançamentos e participantes. Só tabelas novas (DA-50).

-- CreateTable
CREATE TABLE `abl_areas` (
    `id` VARCHAR(36) NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `grupo_id` VARCHAR(36) NOT NULL,
    `area_m2` VARCHAR(40) NULL,
    `pct_fixo` VARCHAR(40) NULL,
    `marcado_por_padrao` BOOLEAN NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,
    `situacao` VARCHAR(16) NOT NULL DEFAULT 'VIGENTE',
    `justificativa` VARCHAR(500) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `cancelada_em` DATETIME(3) NULL,
    `cancelada_por` VARCHAR(36) NULL,
    `motivo_cancelamento` VARCHAR(500) NULL,

    INDEX `abl_areas_item_id_idx`(`item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `abl_modelos` (
    `id` VARCHAR(36) NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(80) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `ativo` BOOLEAN NOT NULL,
    `texto` TEXT NOT NULL,
    `inicio` CHAR(7) NOT NULL,
    `fim` CHAR(7) NULL,
    `situacao` VARCHAR(16) NOT NULL DEFAULT 'VIGENTE',
    `justificativa` VARCHAR(500) NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `cancelada_em` DATETIME(3) NULL,
    `cancelada_por` VARCHAR(36) NULL,
    `motivo_cancelamento` VARCHAR(500) NULL,

    INDEX `abl_modelos_item_id_idx`(`item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `abl_lancamentos` (
    `id` VARCHAR(36) NOT NULL,
    `numero` VARCHAR(20) NOT NULL,
    `ano` INTEGER NOT NULL,
    `sequencia` INTEGER NOT NULL,
    `mes` CHAR(7) NOT NULL,
    `descricao` VARCHAR(200) NOT NULL,
    `data` CHAR(10) NOT NULL,
    `valor_total_centavos` BIGINT NOT NULL,
    `tx_adm` VARCHAR(40) NOT NULL,
    `grupos` TEXT NOT NULL,
    `situacao` VARCHAR(16) NOT NULL DEFAULT 'ATIVO',
    `motivo_exclusao` VARCHAR(500) NULL,
    `excluido_em` DATETIME(3) NULL,
    `excluido_por` VARCHAR(36) NULL,
    `versao` INTEGER NOT NULL,
    `hash` CHAR(64) NOT NULL,
    `resultado` LONGTEXT NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `criado_por` VARCHAR(36) NOT NULL,

    UNIQUE INDEX `abl_lancamentos_numero_key`(`numero`),
    UNIQUE INDEX `abl_lancamentos_ano_sequencia_key`(`ano`, `sequencia`),
    INDEX `abl_lancamentos_mes_idx`(`mes`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `abl_participantes` (
    `id` VARCHAR(36) NOT NULL,
    `lancamento_id` VARCHAR(36) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `cliente_id` VARCHAR(36) NOT NULL,
    `grupo_id` VARCHAR(36) NOT NULL,
    `area` VARCHAR(40) NULL,
    `pct_fixo` VARCHAR(40) NULL,
    `emite_nf` BOOLEAN NOT NULL,
    `pct_imposto` VARCHAR(40) NULL,
    `justificativa_nf` VARCHAR(500) NULL,
    `valor_negociado_centavos` BIGINT NULL,
    `justificativa_excecao` VARCHAR(500) NULL,
    `valor_base_centavos` BIGINT NOT NULL,
    `valor_final_centavos` BIGINT NOT NULL,

    INDEX `abl_participantes_lancamento_id_idx`(`lancamento_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
