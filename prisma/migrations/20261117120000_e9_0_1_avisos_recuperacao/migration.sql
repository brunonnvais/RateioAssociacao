-- E9.0.1 (DA-79): aviso único a cada administrador quando a senha de um deles é recuperada pelo comando do servidor
-- (--recuperar). Só acrescenta uma tabela: nada é apagado ou recriado (DA-50).

-- CreateTable
CREATE TABLE `avisos_recuperacao_senha` (
    `id` VARCHAR(36) NOT NULL,
    `destinatario_id` VARCHAR(36) NOT NULL,
    `recuperado_id` VARCHAR(36) NOT NULL,
    `recuperado_login` VARCHAR(100) NOT NULL,
    `recuperado_em` DATETIME(3) NOT NULL,
    `visto_em` DATETIME(3) NULL,

    INDEX `avisos_recuperacao_senha_destinatario_id_visto_em_idx`(`destinatario_id`, `visto_em`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
