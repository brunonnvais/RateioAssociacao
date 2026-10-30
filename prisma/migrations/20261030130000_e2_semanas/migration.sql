-- E2 — semanas 1 a 5 das câmaras e dos consumos (pedido do Bruno, 29/10/2026). Não entram no cálculo; aparecem no
-- demonstrativo G3 ("Consumo por câmara (kWh)", SIGA 15:467-728) e no Excel interno (SIGA 14:455-495).
-- DA-50: ALTER TABLE com valor padrão, preservando as linhas existentes.

-- AlterTable
ALTER TABLE `g3_camaras`
    ADD COLUMN `sem1` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem2` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem3` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem4` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem5` VARCHAR(40) NOT NULL DEFAULT '0';

-- AlterTable
ALTER TABLE `g3_consumos`
    ADD COLUMN `sem1` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem2` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem3` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem4` VARCHAR(40) NOT NULL DEFAULT '0',
    ADD COLUMN `sem5` VARCHAR(40) NOT NULL DEFAULT '0';
