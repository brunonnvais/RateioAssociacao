-- E7.2 (DA-23, Tadeu 04/11/2026): a manutenção do G1/G2 é lançada com o valor total do serviço e o % do G1/G2 (15% por padrão,
-- até 25%, justificativa quando diferente). Só acrescenta duas colunas que aceitam vazio: os custos já lançados ficam com null
-- (categoria comum) e nada é apagado ou recriado (DA-50).

-- AlterTable
ALTER TABLE `custos_mes` ADD COLUMN `pct_manutencao` VARCHAR(40) NULL,
    ADD COLUMN `justificativa_manutencao` VARCHAR(500) NULL;
