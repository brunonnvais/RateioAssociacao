-- NSI-36 (SIGA v39.68, PROJETOS/GEP): regras do módulo (docs/planos/nsi36-projetos-gep.md, seção 6). Só acrescenta: colunas
-- novas (nulas ou com padrão) em `projetos` e duas tabelas novas. Nenhuma linha existente muda e nada é apagado (DA-50).

-- AlterTable
ALTER TABLE `projetos` ADD COLUMN `area` VARCHAR(120) NULL,
    ADD COLUMN `codigo` VARCHAR(20) NULL,
    ADD COLUMN `inicio_previsto` DATE NULL,
    ADD COLUMN `orcamento_previsto_centavos` BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN `orcamento_real_centavos` BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN `patrocinador` VARCHAR(120) NULL,
    ADD COLUMN `prioridade` VARCHAR(8) NOT NULL DEFAULT 'MEDIA',
    ADD COLUMN `proxima_entrega` VARCHAR(300) NULL,
    ADD COLUMN `responsavel` VARCHAR(120) NULL,
    ADD COLUMN `status_manual` VARCHAR(16) NULL,
    ADD COLUMN `status_motivo` VARCHAR(500) NULL,
    ADD COLUMN `termino_previsto` DATE NULL,
    ADD COLUMN `termino_real` DATE NULL;

-- CreateTable
CREATE TABLE `projeto_etapas` (
    `projeto_id` VARCHAR(36) NOT NULL,
    `ordem` TINYINT NOT NULL,
    `responsavel` VARCHAR(120) NULL,
    `inicio` DATE NULL,
    `fim` DATE NULL,
    `pct` TINYINT NOT NULL DEFAULT 0,
    `observacao` TEXT NULL,
    `concluida_em` DATE NULL,

    PRIMARY KEY (`projeto_id`, `ordem`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `projeto_diario` (
    `id` VARCHAR(36) NOT NULL,
    `projeto_id` VARCHAR(36) NOT NULL,
    `data` DATE NOT NULL,
    `tipo` VARCHAR(12) NOT NULL,
    `texto` TEXT NOT NULL,
    `resolvido_em` DATE NULL,
    `anulado_em` DATETIME(3) NULL,
    `anulado_por` VARCHAR(36) NULL,
    `motivo_anulacao` VARCHAR(500) NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `criado_por` VARCHAR(36) NOT NULL,

    INDEX `projeto_diario_projeto_id_data_idx`(`projeto_id`, `data`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateIndex
CREATE UNIQUE INDEX `projetos_codigo_key` ON `projetos`(`codigo`);

-- AddForeignKey
ALTER TABLE `projeto_etapas` ADD CONSTRAINT `projeto_etapas_projeto_id_fkey` FOREIGN KEY (`projeto_id`) REFERENCES `projetos`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `projeto_diario` ADD CONSTRAINT `projeto_diario_projeto_id_fkey` FOREIGN KEY (`projeto_id`) REFERENCES `projetos`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
