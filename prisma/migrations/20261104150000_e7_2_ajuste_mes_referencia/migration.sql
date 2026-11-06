-- E7.2 (DA-69, decisão do Tadeu): mês fechado é definitivo; o erro achado depois vira ajuste no mês seguinte, com a referência
-- ao mês original. Só acrescenta uma coluna que aceita vazio: os ajustes que já existem ficam com null (ajuste comum) e nada é
-- apagado ou recriado (DA-50).

-- AlterTable
ALTER TABLE `ajustes` ADD COLUMN `mes_referencia` VARCHAR(7) NULL;
