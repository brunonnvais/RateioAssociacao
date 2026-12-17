-- NSI-36 (SIGA v39.48, PROJETOS/GEP): base do módulo de projetos (docs/planos/nsi36-projetos-gep.md). Só acrescenta uma
-- tabela: nada é apagado ou recriado (DA-50).

-- CreateTable
CREATE TABLE `projetos` (
    `id` VARCHAR(36) NOT NULL,
    `nome` VARCHAR(120) NOT NULL,
    `descricao` TEXT NULL,
    `situacao` VARCHAR(16) NOT NULL DEFAULT 'ATIVO',
    `motivo_situacao` VARCHAR(500) NULL,
    `versao` INTEGER NOT NULL,
    `criado_em` DATETIME(3) NOT NULL,
    `criado_por` VARCHAR(36) NOT NULL,
    `atualizado_em` DATETIME(3) NOT NULL,
    `atualizado_por` VARCHAR(36) NOT NULL,

    INDEX `projetos_situacao_idx`(`situacao`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
