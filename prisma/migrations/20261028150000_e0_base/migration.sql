-- E0 — base técnica do Rateio da Associação (base: PeopleFlow v21, migrations m0_core a users_access consolidadas).
-- Usuários, perfis e a matriz perfil × módulo × ação; trilha append-only; fila de aprovação.
-- [DECISÃO TÉCNICA] Comparação EXATA de texto (utf8mb4_0900_bin, NO PAD): maiúsculas, acentos e espaço no fim contam.
-- Exceções (as_ci, sem diferenciar maiúsculas): o nome do perfil e a chave de pendência da fila.

-- CreateTable
CREATE TABLE `users` (
    `id` VARCHAR(36) NOT NULL,
    `active` BOOLEAN NOT NULL,
    `login` VARCHAR(100) NULL,
    `password_hash` VARCHAR(255) NULL,
    `session_version` INTEGER NOT NULL DEFAULT 0,
    `must_change_password` BOOLEAN NOT NULL DEFAULT false,
    `password_changed_at` DATETIME(3) NULL,
    `temporary_password_expires_at` DATETIME(3) NULL,
    `password_history` JSON NULL,

    UNIQUE INDEX `users_login_key`(`login`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `profiles` (
    `id` VARCHAR(36) NOT NULL,
    `system_key` VARCHAR(64) NULL,
    `code` VARCHAR(30) NOT NULL,
    `name` VARCHAR(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci NOT NULL,
    `active` BOOLEAN NOT NULL,
    `version` INTEGER NOT NULL,

    UNIQUE INDEX `profiles_system_key_key`(`system_key`),
    UNIQUE INDEX `profiles_code_key`(`code`),
    UNIQUE INDEX `profiles_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `user_profiles` (
    `user_id` VARCHAR(36) NOT NULL,
    `profile_id` VARCHAR(36) NOT NULL,

    INDEX `user_profiles_profile_id_idx`(`profile_id`),
    PRIMARY KEY (`user_id`, `profile_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `profile_grants` (
    `profile_id` VARCHAR(36) NOT NULL,
    `module` VARCHAR(64) NOT NULL,
    `action` VARCHAR(16) NOT NULL,

    PRIMARY KEY (`profile_id`, `module`, `action`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `audit_entries` (
    `seq` BIGINT NOT NULL AUTO_INCREMENT,
    `id` VARCHAR(36) NOT NULL,
    `occurred_at` DATETIME(3) NOT NULL,
    `actor_user_id` VARCHAR(36) NOT NULL,
    `operation` VARCHAR(16) NOT NULL,
    `entity_type` VARCHAR(64) NOT NULL,
    `entity_id` VARCHAR(128) NOT NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `sensitive_fields` JSON NOT NULL,
    `correlation_id` VARCHAR(64) NOT NULL,
    `context` JSON NOT NULL,

    UNIQUE INDEX `audit_entries_id_key`(`id`),
    INDEX `audit_entries_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    INDEX `audit_entries_correlation_id_idx`(`correlation_id`),
    PRIMARY KEY (`seq`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- CreateTable
CREATE TABLE `approval_requests` (
    `id` VARCHAR(36) NOT NULL,
    `module` VARCHAR(64) NOT NULL,
    `entity_type` VARCHAR(64) NOT NULL,
    `entity_id` VARCHAR(128) NULL,
    `operation` VARCHAR(16) NOT NULL,
    `lock_key` VARCHAR(300) NOT NULL,
    `pending_lock` VARCHAR(300) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci NULL,
    `label` VARCHAR(300) NOT NULL,
    `status` VARCHAR(16) NOT NULL,
    `requested_by` VARCHAR(36) NOT NULL,
    `requested_by_login` VARCHAR(100) NULL,
    `requested_at` DATETIME(3) NOT NULL,
    `decided_at` DATETIME(3) NULL,
    `reason` VARCHAR(500) NULL,
    `correlation_id` VARCHAR(64) NOT NULL,
    `version` INTEGER NOT NULL,
    `payload` JSON NOT NULL,

    UNIQUE INDEX `approval_requests_pending_lock_key`(`pending_lock`),
    INDEX `approval_requests_status_idx`(`status`),
    INDEX `approval_requests_requested_by_idx`(`requested_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;

-- AddForeignKey
ALTER TABLE `user_profiles` ADD CONSTRAINT `user_profiles_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_profiles` ADD CONSTRAINT `user_profiles_profile_id_fkey` FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `profile_grants` ADD CONSTRAINT `profile_grants_profile_id_fkey` FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Escrito à mão (o Prisma não gera triggers). [DECISÃO TÉCNICA DE SEGURANÇA]
-- Trilha de auditoria append-only também no banco: UPDATE e DELETE recusados, inclusive por SQL direto.
CREATE TRIGGER `audit_entries_no_update` BEFORE UPDATE ON `audit_entries` FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_entries e append-only: UPDATE nao permitido';

CREATE TRIGGER `audit_entries_no_delete` BEFORE DELETE ON `audit_entries` FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_entries e append-only: DELETE nao permitido';

-- A identidade técnica (system_key) dos perfis oficiais é imutável depois de gravada.
CREATE TRIGGER `profiles_system_key_immutable` BEFORE UPDATE ON `profiles` FOR EACH ROW
BEGIN
  IF NOT (OLD.`system_key` <=> NEW.`system_key`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'profiles.system_key e imutavel';
  END IF;
END;
