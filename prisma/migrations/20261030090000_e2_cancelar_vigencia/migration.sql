-- E2 — DA-48 (Bruno, 29/10/2026): vigência de parâmetro ainda não usada por mês fechado pode ser CANCELADA pela fila.
-- Nada é apagado: a linha fica com a situação "CANCELADA", quem e quando (a trilha guarda o pedido e a aprovação).

-- AlterTable
ALTER TABLE `parametro_valores`
    ADD COLUMN `situacao` VARCHAR(16) NOT NULL DEFAULT 'VIGENTE',
    ADD COLUMN `cancelada_em` DATETIME(3) NULL,
    ADD COLUMN `cancelada_por` VARCHAR(36) NULL,
    ADD COLUMN `motivo_cancelamento` VARCHAR(500) NULL;

-- AlterTable
ALTER TABLE `distribuicoes`
    ADD COLUMN `situacao` VARCHAR(16) NOT NULL DEFAULT 'VIGENTE',
    ADD COLUMN `cancelada_em` DATETIME(3) NULL,
    ADD COLUMN `cancelada_por` VARCHAR(36) NULL,
    ADD COLUMN `motivo_cancelamento` VARCHAR(500) NULL;
