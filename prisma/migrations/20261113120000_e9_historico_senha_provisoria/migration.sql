-- E9, item 2 (revisão técnica de 07/11/2026, 1.1): o HISTÓRICO de quem gerou cada senha provisória (antes, só o último emissor,
-- em users.password_issued_by, sobrescrito a cada geração). A fila de aprovação usa o histórico para barrar quem viu a senha de
-- outra pessoa de decidir os pedidos dela. Append-only, como a trilha (gatilhos). Só acrescenta uma tabela: nada é apagado ou
-- recriado (DA-50); users.password_issued_by continua.

-- CreateTable
CREATE TABLE `password_issuances` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `issued_by` VARCHAR(36) NOT NULL,
    `issued_at` DATETIME(3) NOT NULL,

    INDEX `password_issuances_user_id_idx`(`user_id`),
    INDEX `password_issuances_issued_by_idx`(`issued_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- O emissor que já está gravado entra no histórico. A hora exata da geração não foi guardada antes: usa-se a melhor aproximação
-- disponível, sempre IGUAL OU DEPOIS da geração real (o que só alonga o bloqueio, nunca o encurta): a validade da provisória
-- menos 24 h (P-95); se a pessoa já trocou, a hora da troca; senão, agora.
INSERT INTO `password_issuances` (`id`, `user_id`, `issued_by`, `issued_at`)
SELECT UUID(), `id`, `password_issued_by`,
       COALESCE(DATE_SUB(`temporary_password_expires_at`, INTERVAL 24 HOUR), `password_changed_at`, NOW(3))
  FROM `users`
 WHERE `password_issued_by` IS NOT NULL;

CREATE TRIGGER `password_issuances_no_update` BEFORE UPDATE ON `password_issuances` FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'password_issuances e append-only: UPDATE nao permitido';

CREATE TRIGGER `password_issuances_no_delete` BEFORE DELETE ON `password_issuances` FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'password_issuances e append-only: DELETE nao permitido';
